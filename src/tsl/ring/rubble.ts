import {
    Object3D, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh,
    MeshBasicNodeMaterial, Vector3, type BufferGeometry, type Node,
} from 'three/webgpu'
import {
    Fn, attribute, cameraProjectionMatrix, cos, cross, dFdx, dFdy, depth, dot, float, floor, int, length, max, mix, modelViewMatrix, normalize, select,
    positionGeometry, screenCoordinate, sin, smoothstep, step, texture3D, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import type { NF, NV2, NV3 } from '../common'
import { createBallLevels, bakeRockNoise, CELLS_PER_RADIUS, NOISE_CELLS, NOISE_SIDE, SLOPE_RANGE } from './ball'
import { createLighting } from '../lighting'
import { createPalette, paletteAt, peerCoverage, starlight, writePalette, PALETTE_STEPS, type SceneUniforms } from './common'
import { createRockShadow } from './rockShadow'
import { layOutRocks, wrapRockPhase } from './rocks'
import { LEAST_ROCK, LEAST_SHARD, ROCK_BASE, ROCK_PUSH, tiltOf, type Host, type RingSpec } from './spec'

const NAMES = ['rockFrom', 'rockTo', 'rockFacing', 'rockSpin', 'rockShape', 'rockNextShape', 'rockForm'] as const

const rotate = (v: NV3, q: Node<'vec4'>): NV3 => {
    const t = cross(q.xyz, v).mul(2.0)
    return v.add(t.mul(q.w)).add(cross(q.xyz, t))
}
const combine = (b: Node<'vec4'>, a: Node<'vec4'>): Node<'vec4'> =>
    vec4(a.xyz.mul(b.w).add(b.xyz.mul(a.w)).add(cross(b.xyz, a.xyz)), b.w.mul(a.w).sub(dot(b.xyz, a.xyz)))

export const createRubble = (
    scene: SceneUniforms, slot: number, afterBuilds: (meshes: readonly Mesh[], free: () => void) => void,
) => {
    const u = {
        phase: uniform(0),
        sharpness: uniform(0),
        least: uniform(0),
        along: uniform(new Vector3(1, 0, 0)),
        pole: uniform(new Vector3(0, 0, 1)),
        colors: createPalette(),
    }
    let noise: ReturnType<typeof bakeRockNoise> | undefined
    let levels: ReturnType<typeof createBallLevels> | undefined
    const read = (name: typeof NAMES[number]): Node<'vec4'> => attribute<'vec4'>(name, 'vec4')
    const [from, to, facing, spin] = [read('rockFrom'), read('rockTo'), read('rockFacing'), read('rockSpin')]
    const [shapeTone, nextShapeTone, form] = [read('rockShape'), read('rockNextShape'), read('rockForm')]

    const now = mix(from, to, u.phase).toVar()
    const shape = mix(shapeTone, nextShapeTone, u.phase).toVar()
    const radius = max(now.w, u.least)
    const sides = vec3(1.0, mix(form.xy, form.zw, u.phase))
    const leastShard = u.least.mul(LEAST_SHARD / LEAST_ROCK)
    const shardRadius = max(radius, leastShard)
    const shardSides = max(sides, leastShard.div(shardRadius))
    const turned = Fn(() => {
        const half = spin.w.mul(u.phase).mul(Math.PI / 2)
        return normalize(combine(vec4(spin.xyz.mul(sin(half)), cos(half)), facing))
    })()

    const readNoise = (direction: NV3, offset: NV3): Node<'vec4'> =>
        texture3D(noise ??= bakeRockNoise(1), direction.mul(CELLS_PER_RADIUS / NOISE_CELLS).add(offset), int(0))
    const reach = (height: NF): NF => height.sub(0.5).mul(ROCK_PUSH).add(ROCK_BASE)

    const depthward = cross(u.along, u.pole)
    const inView = (local: NV3): NV3 => u.along.mul(local.x).add(u.pole.mul(local.y)).add(depthward.mul(local.z))
    const placed = Fn(() => {
        const rounded = positionGeometry.mul(reach(readNoise(positionGeometry, shape.xyz).w)).mul(sides)
        const shard = attribute<'vec3'>('shardPosition', 'vec3').mul(shardSides).mul(shardRadius.div(radius))
        const bump = mix(rounded, shard, u.sharpness)
        const angle = now.z.mul(2 * Math.PI).toVar()
        const center = vec3(cos(angle).mul(now.x), now.y, sin(angle).mul(now.x).negate())
        return inView(center.add(rotate(bump, turned).mul(radius)))
    })
    // Mirrors gridPoint's top left sample
    const onGrid = (spot: NV2): NV2 => spot.add(vec2(0.5, -0.5).div(scene.pixels))

    const createView = (lighting: SceneUniforms): MeshBasicNodeMaterial => {
        const material = new MeshBasicNodeMaterial({ transparent: true })
        const viewed = placed().toVar()
        const position = varying(viewed, 'vRockPosition')
        const ball = varying(positionGeometry, 'vRockBall')
        const turn = varying(turned, 'vRockTurn')
        const offset = varying(shape.xyz, 'vRockOffset')
        const stretch = varying(sides, 'vRockSides')
        const tone = varying(shape.w, 'vRockTone')
        material.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(onGrid(viewed.xy), 0.0, 1.0))
        material.fragmentNode = Fn(() => {
            // A ball pushed out by r has its normal along r·direction minus r's slope across the ball
            const direction = normalize(ball).toVar()
            const sample = readNoise(direction, offset).toVar()
            const slope = sample.xyz.sub(0.5).mul(SLOPE_RANGE * NOISE_SIDE * CELLS_PER_RADIUS / NOISE_CELLS * ROCK_PUSH).toVar()
            const aside = slope.sub(direction.mul(dot(slope, direction)))
            const out = normalize(direction.mul(reach(sample.w)).sub(aside).div(stretch))
            const smooth = normalize(inView(rotate(out, normalize(turn)))).toVar()
            const face = cross(dFdx(position), dFdy(position)).toVar()
            const area = length(face).toVar()
            const flat = face.div(max(area, 1e-10)).mul(select(face.z.lessThan(0), -1, 1))
            const normal = normalize(mix(smooth, select(area.greaterThan(1e-10), flat, smooth), u.sharpness)).toVar()
            depth.assign(scene.depth.sub(position.z).div(scene.depth.mul(2.0))).toStack()
            const cell = floor(screenCoordinate.xy).sub(scene.origin).toVar()
            const raw = cell.add(0.5).div(scene.pixels).toVar()
            const facing = (toLight: NV3): NF => dot(normal, toLight).mul(-0.52).add(0.5)
            const lit = scene.face ? starlight(cell, position, scene, (toLight) => facing(toLight).sub(0.2), 0.5 / PALETTE_STEPS) : createLighting(raw, raw, scene.pixels, scene.rig, 'plain', false, {
                away: (_place, slot) => {
                    const toLight = normalize(scene.handles[slot]!).toVar()
                    const behind = dot(position, toLight).negate().toVar()
                    const aside = length(position.add(toLight.mul(behind)))
                    const spread = max(behind, 0).mul(0.025).add(0.008)
                    const umbra = float(1).sub(smoothstep(scene.radius.sub(spread), scene.radius.add(spread), aside))
                    const distance = max(facing(toLight), 0)
                    const toward = scene.lights[slot]!.sub(position).toVar()
                    const reach = max(length(toward), 1e-4).toVar()
                    const shadow = peerCoverage(lighting, cell, position, toward.div(reach), reach, slot)
                    return distance.add(max(select(behind.greaterThan(0), umbra.mul(1.2), 0), shadow.min(1).mul(1.2)))
                },
                seam: 1 / PALETTE_STEPS, softest: 0.7,
            })
            const value = lit.distance.add(tone.mul(0.07)).toVar()
            const index = step(0.06, value).add(step(0.18, value)).add(step(0.31, value)).add(step(0.47, value)).add(step(0.7, value))
            return vec4(lit.shade(paletteAt(u.colors, index).xyz), 1.0)
        })()
        return material
    }

    const shadow = createRockShadow(scene, slot, placed)
    const solo = createView({ ...scene, peerShadows: [] })
    let shared: MeshBasicNodeMaterial | undefined
    let casters: SceneUniforms['peerShadows'] | undefined
    let material = solo
    const view = new Object3D()
    let drawn: InstancedBufferGeometry[] = []
    let written = ''
    const retiring = new Set<Mesh>()
    const meshes = (): Mesh[] => [...(view.children as Mesh[]), ...(shadow.casters.children as Mesh[])]

    const releaseInstances = (): void => {
        const outgoing = drawn
        const detached = meshes()
        detached.forEach((mesh) => { retiring.add(mesh) })
        view.clear()
        shadow.casters.clear()
        drawn = []
        written = ''
        afterBuilds(detached, () => {
            for (const geometry of outgoing) geometry.dispose()
            detached.forEach((mesh) => { retiring.delete(mesh) })
        })
    }

    const build = (ring: RingSpec, host: Host, stretch: number): void => {
        releaseInstances()
        const rocks = layOutRocks(ring, host, stretch)
        const choices = levels ??= createBallLevels()
        const buckets = choices.map((): number[] => [])
        for (const { from: a, to: b, facing: q, spin: s, shape: p, nextShape: r, form: f, nextForm: g, laneSize } of rocks) {
            const radius = Math.max(laneSize * host.pixels, LEAST_ROCK)
            buckets[choices.findIndex(({ below }) => radius < below)]!.push(
                ...a, ...b, ...q, ...s, ...p, f[2], ...r, g[2], f[0], f[1], g[0], g[1])
        }
        buckets.forEach((bucket, level) => {
            if (!bucket.length) return
            const data = new InstancedInterleavedBuffer(new Float32Array(bucket), NAMES.length * 4)
            const instance = (source: BufferGeometry): InstancedBufferGeometry => {
                const geometry = new InstancedBufferGeometry()
                geometry.setIndex(source.index!.clone())
                geometry.setAttribute('position', source.getAttribute('position').clone())
                geometry.setAttribute('shardPosition', source.getAttribute('shardPosition').clone())
                NAMES.forEach((name, i) => { geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)) })
                geometry.instanceCount = bucket.length / (NAMES.length * 4)
                drawn.push(geometry)
                return geometry
            }
            const add = (group: Object3D, geometry: InstancedBufferGeometry, material: MeshBasicNodeMaterial): void => {
                const mesh = new Mesh(geometry, material)
                mesh.frustumCulled = false
                mesh.renderOrder = 1
                mesh.name = group === view ? 'Rocky ring' : 'Rocky ring shadow'
                group.add(mesh)
            }
            add(view, instance(choices[level]!.geometry), material)
            if (scene.face) return
            // A dithered shadow hides one level less of detail
            const simple = instance(choices[Math.max(0, level - 1)]!.geometry)
            add(shadow.casters, simple, shadow.material)
        })
    }

    const peerMaterial = (): MeshBasicNodeMaterial => {
        if (shared && casters === scene.peerShadows) return shared
        const old = shared
        casters = scene.peerShadows
        shared = createView({ ...scene })
        if (old) afterBuilds([...meshes(), ...retiring], () => old.dispose())
        return shared
    }

    return {
        view,
        shadow,
        peerMaterial,
        setPeers: (peers: boolean): void => {
            material = peers ? peerMaterial() : solo
            for (const mesh of view.children as Mesh[]) mesh.material = material
        },
        release: (): void => {
            releaseInstances()
            shadow.shrink(0)
        },
        write: (ring: RingSpec, host: Host, stretch: number, fragments = host.pixels): void => {
            const { along, pole } = tiltOf(ring, host)
            u.along.value.set(...along)
            u.pole.value.set(...pole)
            u.sharpness.value = ring.shape
            u.least.value = LEAST_ROCK / Math.min(host.pixels, fragments)
            writePalette(u.colors, ring.colors)
            const { style, distance, width, thickness, density, scale, detail, speed, seed } = ring
            const wanted = JSON.stringify([style, distance, width, thickness, density, scale, detail, speed, seed, host.radius, host.turns, host.pixels, stretch])
            if (wanted === written) return
            build(ring, host, stretch)
            written = wanted
        },
        setPhase: (phase: number): void => { u.phase.value = wrapRockPhase(phase) },
        dispose: (): void => {
            afterBuilds([...meshes(), ...retiring, shadow.resolve], () => {
                for (const geometry of drawn) geometry.dispose()
                for (const { geometry } of levels ?? []) geometry.dispose()
                solo.dispose()
                shared?.dispose()
                shadow.dispose()
                noise?.dispose()
            })
        },
    }
}
export type Rubble = ReturnType<typeof createRubble>
