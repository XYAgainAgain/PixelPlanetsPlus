import {
    CustomBlending, DoubleSide, HalfFloatType, LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, NearestFilter, OneFactor, PlaneGeometry, RenderTarget, Vector2,
    Vector3, type BufferGeometry,
} from 'three/webgpu'
import { Discard, Fn, If, depth, dot, float, floor, ivec2, log2, positionGeometry, screenCoordinate, smoothstep, sqrt, texture, uniform, varying, vec3, vec4 } from 'three/tsl'
import { flowAt, type FlowOptions } from '../../shared/pulsar/entry.js'
import {
    arcGeometry, bent, buildFlares, createBend, fieldArcs, hourglass, hourglassGeometry, lengthOf, throatOf,
} from '../../shared/pulsar/hourglass.js'
import type { NF, NV2, NV3, NV4 } from '../common'
import { EYE, RANK, pixelAt, poseVectors, steps, type PulsarUniforms } from './body'
import { MOST_KINKED, MOST_LINES, buildArcs, kinked } from './field'
import { exposureOf } from './motion'
import { flares, type PulsarKnobs, type PulsarSpec } from './spec'
import { createStrokes } from './strokes'

// Art pixels across the field: below BOLD the beams turn whiter, below FINE they lose their finest grain
const BOLD = 300
const FINE = 450
// An open line's steady light, next to its pulses
const REST = 0.4

/* The parts that move on the hourglass's clock: flared beams, arcs that whip around the field, and open lines */
export const createFlow = (u: PulsarUniforms) => {
    const frame = { x: uniform(new Vector3(1, 0, 0)), y: uniform(new Vector3(0, 1, 0)), z: uniform(new Vector3(0, 0, 1)) }
    const eye = uniform(new Vector3(0, 0, EYE))
    const [throat, length, bold, detail] = [uniform(0.01), uniform(1), uniform(0), uniform(1)]
    const motion = {
        flow: uniform(0), period: uniform(16, 'uint'), spin: uniform(0), salt: u.salt, detail, sweep: uniform(new Vector2(0, 1)), way: uniform(1), trail: uniform(1), wake: uniform(1), blur: uniform(0),
        rate: uniform(1), width: uniform(12), glow: uniform(0.5), pole: uniform(1), pulse: uniform(1), bold,
    }
    const shape = { star: u.star, ring: u.ring, tube: u.tube, throat, length }
    const bend = createBend()
    const toView = (at: NV3): NV3 => frame.x.mul(at.x).add(frame.y.mul(at.y)).add(frame.z.mul(at.z)) as unknown as NV3

    // Light in red for the beams and in green for the arcs, one texel per art pixel
    const target = new RenderTarget(1, 1, {
        type: HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
    })
    target.texture.colorSpace = LinearSRGBColorSpace
    const sheet = (geometry: BufferGeometry, place: NV3, light: () => NF, slot: 0 | 1): Mesh => {
        const seen = Fn(() => toView(place.toVar() as unknown as NV3))().toVar() as unknown as NV3
        const spotOf = (at: NV3): NV2 => at.xy.div(float(1.0).sub(at.z.div(EYE))) as unknown as NV2
        const at = varying(seen) as unknown as NV3
        const material = new MeshBasicNodeMaterial({
            transparent: true, side: DoubleSide, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor,
        })
        material.forceSinglePass = true
        material.positionNode = vec3(spotOf(seen), 0.0)
        material.fragmentNode = Fn(() => {
            const spot = spotOf(at).toVar()
            const cover = u.star.mul(u.star).sub(dot(spot, spot)).toVar()
            If(cover.greaterThan(0.0).and(at.z.lessThan(sqrt(cover.max(0.0)))), () => { Discard() })
            const value = light().toVar()
            return slot === 0 ? vec4(value, 0.0, 0.0, 1.0) : vec4(0.0, value, 0.0, 1.0)
        })()
        const mesh = new Mesh(geometry, material)
        mesh.frustumCulled = false
        mesh.visible = false
        return mesh
    }
    const glass = hourglass(shape, bend)
    const band = fieldArcs(shape)
    const shells = sheet(hourglassGeometry(), glass.place as unknown as NV3, () => glass.light(eye, motion) as unknown as NF, 0)
    const bands = sheet(arcGeometry([1]), band.place as unknown as NV3, () => band.light(eye, motion) as unknown as NF, 1)

    const [core, , , , beam, beamMiddle, beamDeep, field, fieldMiddle, fieldDeep, spark] = u.colors
    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = Fn(() => {
        const light = texture(target.texture).load(ivec2(floor(screenCoordinate))).toVar()
        If(light.x.add(light.y).lessThan(0.02), () => { Discard() })
        const { rank, put, color, place } = pixelAt(u, positionGeometry.xy.mul(u.frame) as unknown as NV2)
        // The sheets add up, so equal steps are equal ratios of light
        const beams = steps(log2(light.x.mul(0.7).add(1.0)).mul(1.25) as unknown as NF, rank).toVar()
        put(beams, 1, beamDeep!, RANK.beamDeep)
        put(beams, 2, beamMiddle!, RANK.beamMiddle)
        put(beams, 3, beam!, RANK.beam)
        put(beams, 4, core!, RANK.core)
        const arcs = steps(log2(light.y.mul(3.6).add(1.0)).mul(1.1) as unknown as NF, rank).toVar()
        put(arcs, 1, fieldDeep!, RANK.fieldDeep)
        put(arcs, 2, fieldMiddle!, RANK.fieldMiddle)
        put(arcs, 3, field!, RANK.field)
        If(place.lessThan(0.05), () => { Discard() })
        depth.assign(float(1.0).sub(place)).toStack()
        return vec4(color.xyz, 1.0)
    })()
    const lit = new Mesh(new PlaneGeometry(1, 1), material)
    lit.frustumCulled = false
    lit.visible = false

    // The open lines and their lightning ride the wobble in a frame that drifts slowly, upright on the spin axis
    const drift = { x: poseVectors(1, 0, 0), y: poseVectors(0, 1, 0), z: poseVectors(0, 0, 1) }
    const host = {
        ...u, samples: uniform(1, 'int'), magneticX: drift.x, magneticY: drift.y, magneticZ: drift.z, strokeColors: [core!, field!, fieldMiddle!, fieldDeep!, spark!],
    }
    const ride = (end: NV4): NV4 => {
        const at = end.toVar()
        return vec4(toView(bent(at.xyz, shape, bend) as unknown as NV3), at.w) as unknown as NV4
    }
    const thin = (value: NF, at: NF): NF => value.sub(smoothstep(0.55, 1.0, at).mul(2.2)) as unknown as NF
    const lines = createStrokes(host, MOST_LINES, false, undefined, { ride, shade: thin })
    const bolts = createStrokes(host, MOST_KINKED, true, undefined, { ride })
    lines.meshes.forEach((mesh) => { mesh.renderOrder = 1 })
    bolts.meshes.forEach((mesh) => { mesh.renderOrder = 2 })

    let built = ''
    return {
        target,
        lit,
        baked: [shells, bands],
        meshes: [lit, ...lines.meshes, ...bolts.meshes, shells, bands],
        /* Which meshes draw, so that the live view builds their shaders before the first frame needs them */
        wear: (spec: PulsarKnobs): void => {
            lit.visible = flares(spec) || spec.sweeps > 0
            const open = spec.style === 'streamers'
            if (!open) for (const mesh of [...lines.meshes, ...bolts.meshes]) mesh.visible = false
            else lines.meshes[0]!.visible = bolts.meshes[0]!.visible = true
        },
        /* Returns the meshes that the picture needs */
        write: (spec: PulsarSpec, seed: number, seconds: number, turn: number, rate: number, options: FlowOptions, sparks: { readonly run: number, readonly tail: number }): Mesh[] => {
            const now = flowAt({ ...spec, seed }, seconds, turn + spec.pivot / 360, rate, options)
            const [x, y, z] = exposureOf({ ...spec, lean: 0, pivot: 0, roll: spec.roll - now.sway * 180 / Math.PI }, 0, 0).poses[0]!.star
            frame.x.value.set(...x)
            frame.y.value.set(...y)
            frame.z.value.set(...z)
            eye.value.set(x[2], y[2], z[2]).multiplyScalar(EYE)
            const shown = u.pixels.value / u.texelArt.value
            const across = 2 * spec.size * shown
            throat.value = Math.max(throatOf(spec), 0.9 / shown)
            length.value = lengthOf(spec)
            bold.value = Math.min(1, Math.max(0, (BOLD - across) / BOLD * 0.7))
            detail.value = (0.3 + 0.7 * Math.min(1, across / FINE)) * spec.grain * 2
            for (const key of ['flow', 'period', 'way', 'trail', 'wake', 'blur', 'rate'] as const) motion[key].value = now[key]
            motion.sweep.value.set(...now.sweep)
            motion.spin.value = now.drift
            motion.width.value = spec.beamWidth
            motion.glow.value = spec.glow
            motion.pole.value = now.wave.pole
            motion.pulse.value = now.wave.pulse
            bend.write(now.wave)
            band.write(now.bursts, now)

            const open = spec.style === 'streamers'
            if (open) {
                const [ahead, aside] = [Math.cos(now.drift), Math.sin(now.drift)]
                for (const i of [0, 1]) {
                    drift.x.values[i]!.set(ahead, 0, aside)
                    drift.z.values[i]!.set(-aside, 0, ahead)
                }
                const key = [seed, spec.field, spec.size, spec.thickness, spec.star, spec.spin < 0].join()
                if (key !== built) {
                    buildFlares({ ...spec, seed }, { ...lines, add: (points, rest, light, start, width) => { lines.add(points, rest * REST, light, start, width) } })
                    built = key
                }
                lines.run.value = sparks.run
                lines.tail.value = sparks.tail
                buildArcs({ ...spec, seed: now.bolts.seed }, now.bolts.phase, u.pulse.value, kinked(bolts, shown))
            }
            lines.show(1, u.frame.value, open)
            bolts.show(1, u.frame.value, open)
            lit.scale.setScalar(u.frame.value)
            return [...(flares(spec) ? [shells] : []), ...(now.bursts.some(({ light }) => light > 0) ? [bands] : [])]
        },
    }
}
export type Flow = ReturnType<typeof createFlow>
