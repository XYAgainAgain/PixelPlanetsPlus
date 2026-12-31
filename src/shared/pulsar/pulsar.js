import {
    AddEquation, AdditiveBlending, Color, CustomBlending, DoubleSide, Group, MaxEquation, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor,
    PlaneGeometry, SRGBColorSpace, SphereGeometry, Vector2, Vector3, Vector4,
} from 'three/webgpu'
import {
    Fn, Loop, acos, asin, cos, cross, dot, exp, float, int, length, max, mix, normalize, positionGeometry, sRGBTransferEOTF, sin, smoothstep, sqrt, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { ballValue } from './ball.js'
import { nearDim } from './beams.js'
import { groupAngles, pulsarMoment } from './entry.js'
import { MOST_KINKED, MOST_LINES, buildArcs, buildField, kinked, rounded } from './field.js'
import { haloGlow, haloValue } from './flare.js'
import { arcGeometry, bent, buildFlares, createBend, fieldArcs, hourglass, hourglassGeometry, lengthOf, throatOf } from './hourglass.js'
import { pulsarRamp } from './ramp.js'
import { rayThrough } from './ray.js'
import { boltLight, ribbon, softSpark } from './ribbon.js'
import { LIVE_EXPOSURE } from './motion.js'
import { createStrokes } from './strokes.js'

const BALL_SAMPLES = 6
// Seconds: a longer frame is a stall, and a longer step is a jump of the clock
const LONGEST = 1 / 15
const JUMP = 0.5
// Body widths
const NEAREST = 1e-5
// Star radii
const HAZE = 14
// Pixels across, below which it turns whiter
const BOLD = 300
// Shares of the field's size, for what was tuned where the field is 3.06 wide
const TUNED = 1 / 3.06

const frame = () => ({ x: uniform(new Vector3()), y: uniform(new Vector3()), z: uniform(new Vector3()) })
const setFrame = (nodes, axes) => ['x', 'y', 'z'].forEach((key, i) => { nodes[key].value.set(...axes[i]) })

// A transparent DoubleSide mesh draws back faces first, and as built, the upper beam's near walls are back faces
const farWallsFirst = (geometry) => {
    const { array } = geometry.index
    const side = geometry.getAttribute('position')
    for (let i = 0; i < array.length; i += 3) if (side.getZ(array[i]) > 0) [array[i + 1], array[i + 2]] = [array[i + 2], array[i + 1]]
    return geometry
}

export const createPulsar = (entry, { dimming = 1, fade = [60, 110], order = 0 } = {}) => {
    const u = {
        salt: uniform(0, 'uint'), period: uniform(16, 'uint'), churn: uniform(new Vector4()), flow: uniform(0), pulse: uniform(0), reach: uniform(1), ring: uniform(1), tube: uniform(1), length: uniform(1), width: uniform(12), glow: uniform(0.5), grain: uniform(1),
        ball: uniform(0),
        throat: uniform(0.1), pole: uniform(1), beat: uniform(1), caps: uniform(new Vector4()), spin: uniform(0), bold: uniform(0),
        field: frame(), sweep: uniform(new Vector2(0, 1)), face: uniform(new Vector2(0, 1)), lean: uniform(new Vector2(1, 0)),
        // Radians: what the star turns in one frame, and in a second
        way: uniform(1), trail: uniform(1), blur: uniform(0), rate: uniform(1),
        eye: uniform(new Vector3(0, 0, 9)), right: uniform(new Vector3(1, 0, 0)), up: uniform(new Vector3(0, 1, 0)),
        // The near version's share, and body widths per pixel
        near: uniform(1), pixel: uniform(0),
        // 1 for lines whose ends hang free
        loose: uniform(0),
    }
    const [core, star, shade, halo, beam, beamMiddle, beamDeep, field, fieldMiddle, fieldDeep, spark] = entry.colors.map((hex) => {
        const { r, g, b } = new Color(hex).getRGB({}, SRGBColorSpace)
        return vec3(r, g, b)
    })
    const toEye = normalize(u.eye)
    const bend = createBend()
    const glowing = (more) => Object.assign(new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false }), more)
    const lit = ({ color, alpha }, share) => vec4(sRGBTransferEOTF(color), alpha.mul(share))
    const beamColors = [beamDeep, beamMiddle, beam, core]

    const surface = new MeshBasicNodeMaterial()
    const onBall = varying(positionGeometry)
    surface.fragmentNode = Fn(() => {
        const n = normalize(onBall).toVar()
        const facing = max(dot(n, normalize(u.eye.sub(n.mul(u.ball)))), 0.0).toVar()
        const edge = sqrt(max(float(1.0).sub(facing.mul(facing)), 0.0)).toVar()
        const value = float(0.0).toVar()
        Loop({ start: int(0), end: int(BALL_SAMPLES), type: 'int', condition: '<', name: 'pose' }, ({ pose }) => {
            const back = float(pose).add(0.5).div(BALL_SAMPLES).mul(u.blur).mul(u.trail).negate().toVar()
            const to = vec2(u.face.x.mul(cos(back)).sub(u.face.y.mul(sin(back))), u.face.x.mul(sin(back)).add(u.face.y.mul(cos(back)))).toVar()
            const direction = vec3(n.x.mul(to.y).sub(n.z.mul(to.x)), n.y, dot(n.xz, to)).toVar()
            value.addAssign(ballValue(direction, u.salt, { polar: dot(direction.yz, u.lean), edge, pulse: u.pulse }, u.churn).div(BALL_SAMPLES))
        })
        // The poles glow where a throat is wide enough to show them
        const cap = n.y.greaterThan(0.0).select(u.caps.xy, u.caps.zw).toVar()
        const lamp = float(1.0).sub(smoothstep(cap.x.sub(0.12), cap.x.add(0.06), length(n.xz))).mul(cap.y)
        return vec4(sRGBTransferEOTF(pulsarRamp(value.add(lamp.mul(u.pole).mul(3.0)).add(1.0), [shade, star, core]).color), 1.0)
    })()
    const ball = new Mesh(new SphereGeometry(1, 96, 48), surface)

    // Veils what is behind it a little, so that a beam keeps its body in front of bright clutter
    const veiled = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }
    const veil = ({ color, alpha }, body) => {
        const light = sRGBTransferEOTF(color).toVar()
        // A dim wall that veils as much as a bright one turns a white wall behind it grey
        return vec4(light.mul(alpha), alpha.mul(body).mul(sqrt(max(max(light.x, light.y), light.z))).mul(0.25))
    }

    const shape = { star: u.ball, ring: u.ring, tube: u.tube, throat: u.throat, length: u.length }
    const glass = hourglass(shape, bend)
    const motion = {
        flow: u.flow, period: u.period, spin: u.spin, salt: u.salt, detail: u.near.mul(0.7).add(0.3).mul(u.grain), sweep: u.sweep, way: u.way, trail: u.trail, blur: u.blur, rate: u.rate,
        width: u.width, glow: u.glow, pole: u.pole, pulse: u.beat, bold: u.bold,
    }
    const shells = new Mesh(farWallsFirst(hourglassGeometry()), glowing({ side: DoubleSide, positionNode: glass.place, ...veiled }))
    shells.material.fragmentNode = Fn(() => {
        const value = glass.light(u.eye, motion).mul(nearDim(glass.distance(u.eye).div(u.reach.mul(TUNED)), dimming)).toVar()
        return veil(pulsarRamp(value, beamColors), glass.body)
    })()
    const band = fieldArcs(shape)
    const bands = new Mesh(arcGeometry(), glowing({ side: DoubleSide, positionNode: band.place }))
    bands.material.forceSinglePass = true
    bands.material.fragmentNode = Fn(() => {
        const value = band.light(u.eye, motion).toVar()
        return vec4(sRGBTransferEOTF(pulsarRamp(value.mul(1.6), [fieldDeep, fieldMiddle, field]).color), smoothstep(0.0, 1.6, value).mul(0.4))
    })()

    const strokes = (most, moving, paint) => createStrokes({ most, moving, samples: int(1), axesAt: () => u.field, field: u.reach }, (parts) => {
        const ride = (end) => () => {
            const at = end().toVar()
            return vec4(bent(at.xyz, shape, bend), at.w)
        }
        const line = ribbon({ ...parts, startOf: ride(parts.startOf), endOf: ride(parts.endOf) })
        const material = glowing({ vertexNode: line.clip, blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor })
        material.fragmentNode = Fn(() => vec4(paint({ ...parts, look: varying(parts.look) }, line).mul(u.near), 1.0))()
        return material
    })
    const lines = strokes(MOST_LINES, false, ({ look, run, tail }, { point, place, profile }) => {
        const ends = place.mul(place.oneMinus()).mul(12.0).clamp(0.0, 1.0)
        const outside = smoothstep(0.5, 0.95, length(point.xz).div(u.reach)).mul(0.9).oneMinus()
        const depthCue = dot(point, toEye).div(u.reach).mul(0.5).add(0.5).clamp(0.0, 1.0).mul(0.65).add(0.5).mul(mix(1.0, ends, u.loose)).mul(outside).mul(look.x).toVar()
        const pulse = softSpark(place, look, run, tail).toVar()
        const { core: thin, glow } = profile(pulse)
        const hot = sRGBTransferEOTF(mix(field, core, pulse.mul(pulse)))
        return sRGBTransferEOTF(fieldMiddle).mul(thin.mul(0.35).add(glow.mul(0.12))).add(hot.mul(thin.add(glow.mul(0.9))).mul(pulse)).mul(depthCue)
    })
    const arcs = strokes(MOST_KINKED, true, ({ look }, { place, profile }) => {
        const light = boltLight(place, look).mul(look.x.min(1.6)).toVar()
        const { core: thin, glow } = profile(light.clamp(0.0, 1.0))
        return sRGBTransferEOTF(mix(spark, core, light.clamp(0.0, 1.0))).mul(thin.mul(light)).add(sRGBTransferEOTF(field).mul(glow.mul(light).mul(1.1)))
    })

    // Off-center, perspective stretches a round glow away from the middle of the view, so its card reaches to the glow's far end
    const aside = acos(dot(toEye, cross(u.right, u.up)).clamp(-1.0, 1.0))
    const facing = (size) => {
        const end = aside.add(asin(size.mul(0.5).div(length(u.eye)).min(1.0)))
        return u.right.mul(positionGeometry.x).add(u.up.mul(positionGeometry.y)).mul(size.div(cos(end).max(0.1)))
    }
    const card = (size, paint) => {
        const placed = facing(size)
        const material = glowing({ positionNode: placed })
        const point = varying(placed)
        material.fragmentNode = Fn(() => paint(rayThrough(point, u.eye)))()
        return new Mesh(new PlaneGeometry(1, 1), material)
    }
    const haze = card(u.ball.mul(HAZE), (ray) => {
        const value = haloValue(haloGlow(max(length(ray.from), u.ball), u.ball, u.pulse), u.pulse).toVar()
        return lit(pulsarRamp(value, [halo, shade, star]), smoothstep(0.2, 3.6, value))
    })

    /* Stands in for the lines and the ball, once they are too small to draw without shimmering */
    const far = card(u.reach.mul(2.0), (ray) => {
        const away = length(ray.from).toVar()
        const size = u.ball.max(u.pixel.mul(0.8)).toVar()
        const spot = away.div(size)
        const inside = float(1.0).sub(away.mul(away).div(u.reach.mul(u.reach))).max(0.0)
        return vec4(
            sRGBTransferEOTF(star).mul(exp(spot.mul(spot).mul(-1.2))).mul(u.ball.div(size)).add(sRGBTransferEOTF(fieldMiddle).mul(inside.mul(inside).mul(0.14))),
            float(1.0).sub(u.near),
        )
    })

    const all = [haze, ...lines.meshes, ...arcs.meshes, far, bands, shells]
    const group = new Group().add(ball, ...all)
    const angles = groupAngles(entry)
    group.rotation.set(...angles, 'ZXY')
    ball.frustumCulled = false
    all.forEach((mesh, i) => { mesh.frustumCulled = false; mesh.renderOrder = order + i })

    const eye = new Vector3()
    const center = new Vector3()
    let built = ''
    let before = null
    let lasts = LIVE_EXPOSURE
    let back = false
    return {
        group,
        update: (seconds, camera, height, { calm = false, open } = {}) => {
            // A pause or a jump keeps the last blur
            const step = before === null ? 0 : seconds - before
            before = seconds
            if (Math.abs(step) < JUMP) {
                if (step !== 0) back = step < 0
                lasts = Math.min(LONGEST, open || Math.abs(step) || lasts)
            }
            const look = () => {
                group.updateWorldMatrix(true, false)
                group.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld))
                // From the very middle, any direction does
                if (eye.length() < NEAREST) eye.set(0, 0, NEAREST)
                return eye.length()
            }
            const from = look()
            const now = pulsarMoment(entry, seconds, [eye.x / from, eye.y / from, eye.z / from], { calm, open: lasts, back })
            const { spec } = now
            // The eye's place in the star's frame follows the sway
            group.rotation.set(angles[0], angles[1], angles[2] + now.sway, 'ZXY')
            const away = look()
            const scale = center.setFromMatrixColumn(group.matrixWorld, 0).length()
            u.eye.value.copy(eye)
            u.right.value.setFromMatrixColumn(camera.matrixWorld, 0).add(center.setFromMatrixPosition(group.matrixWorld))
            group.worldToLocal(u.right.value).multiplyScalar(scale)
            u.up.value.setFromMatrixColumn(camera.matrixWorld, 1).add(center)
            group.worldToLocal(u.up.value).multiplyScalar(scale)

            u.salt.value = now.salt
            u.churn.value.set(...now.churn)
            u.flow.value = now.flow
            u.pulse.value = now.pulse
            u.reach.value = now.ring + now.tube
            u.loose.value = spec.style === 'lines' ? 0 : 1
            u.ball.value = spec.star
            const [ahead, aside] = [Math.cos(now.drift), Math.sin(now.drift)]
            setFrame(u.field, [[ahead, 0, aside], [0, 1, 0], [-aside, 0, ahead]])
            u.spin.value = now.drift
            u.period.value = now.period
            u.ring.value = now.ring
            u.tube.value = now.tube
            u.length.value = lengthOf(spec)
            u.width.value = spec.beamWidth
            u.glow.value = spec.glow
            u.grain.value = spec.grain * 2
            u.sweep.value.set(...now.sweep)
            // Its few samples would show a pattern that turns, once they reach all the way around
            if (now.blur < 2 * Math.PI - 1e-6) u.face.value.set(...now.sweep)
            else u.face.value.set(0, 1)
            u.lean.value.set(Math.cos(spec.lean * Math.PI / 180), Math.sin(spec.lean * Math.PI / 180))
            for (const key of ['way', 'trail', 'blur', 'rate']) u[key].value = now[key]
            band.write(now.bursts, now)
            bands.visible = now.bursts.some(({ light }) => light > 0)
            ball.scale.setScalar(spec.star)

            // Pixels per body width at the star, and at the field's near side
            const perWidth = height / 2 * camera.projectionMatrix.elements[5]
            const across = 2 * spec.size * perWidth / away
            u.pixel.value = away / perWidth
            const share = Math.min(1, Math.max(0, (across - fade[0]) / (fade[1] - fade[0])))
            u.near.value = share
            u.bold.value = Math.min(1, Math.max(0, (BOLD - across) / BOLD * 1.4))
            ball.visible = share > 0
            far.visible = share < 1
            u.throat.value = Math.max(throatOf(spec), u.pixel.value * 0.9)
            const { wave } = now
            bend.write(wave)
            u.pole.value = wave.pole
            u.beat.value = wave.pulse
            const [up, down] = [wave.upper, wave.lower].map(([[width]]) => Math.min(0.92, Math.abs(throatOf(spec) / spec.star + width)))
            u.caps.value.set(up, Math.min(1, up * 1.4), down, Math.min(1, down * 1.4))

            const key = [spec.seed, spec.style, spec.field, spec.size, spec.thickness, spec.star, spec.twist].join()
            if (key !== built) {
                if (['plasma', 'coil', 'streamers'].includes(spec.style)) buildFlares(spec, lines)
                else buildField(spec, lines, (points, sparks, start, width) => { lines.add(rounded(points), 1, sparks, start, width * spec.size) })
            }
            built = key
            const thinned = { ...arcs, add: (points, rest, sparks, start, width) => { arcs.add(points, rest, sparks, start, width * spec.size * TUNED) } }
            buildArcs({ ...spec, seed: now.bolts.seed }, now.bolts.phase, now.pulse, kinked(thinned, perWidth / Math.max(spec.size / 30, away - spec.size)))
            for (const each of [lines, arcs]) {
                each.run.value = now.run
                each.tail.value = now.tail
                each.show(1, share > 0)
            }
            return { across, share }
        },
        dispose: () => {
            lines.dispose()
            arcs.dispose()
            for (const mesh of [ball, haze, far, bands, shells]) { mesh.geometry.dispose(); mesh.material.dispose() }
        },
    }
}
