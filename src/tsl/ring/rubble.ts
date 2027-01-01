import {
    Object3D, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh,
    MeshBasicNodeMaterial, Vector3, type BufferGeometry, type Node,
} from 'three/webgpu'
import {
    Fn, If, abs, asin, attribute, cameraProjectionMatrix, clamp, cos, cross, dFdx, dFdy, depth, dot, exp, float, floor, int, length, max, min, mix, modelViewMatrix, normalize, select,
    positionGeometry, screenCoordinate, sin, smoothstep, step, texture3D, uniform, varying, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl'
import type { NF, NV2, NV3 } from '../common'
import { createBallLevels, bakeRockNoise, CELLS_PER_RADIUS, NOISE_CELLS, NOISE_SIDE, SLOPE_RANGE } from './ball'
import { createLighting } from '../lighting'
import { createPalette, depthOf, paletteAt, peerCoverage, starlight, writePalette, PALETTE_STEPS, type RingLens, type SceneUniforms } from './common'
import { createRockShadow } from './rockShadow'
import { layOutRocks, wrapRockPhase } from './rocks'
import { LEAST_ROCK, LEAST_SHARD, ROCK_BASE, ROCK_PUSH, SHARD_LENGTH, tiltOf, type Host, type RingSpec } from './spec'

const NAMES = ['rockFrom', 'rockTo', 'rockFacing', 'rockSpin', 'rockShape', 'rockNextShape', 'rockForm'] as const

// Rocks. Balls bent into arcs need more corners, but above this many they are small.
const MANY_BENT = 5000
// Of a rock's radius
const MISS = 0.9
// A shard's farthest corners over its radius. Mirrors shardCorners in ball.ts.
const SHARD_REACH = [0.85 * SHARD_LENGTH, 0.75, 0.72] as const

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
    const bumpOf = (): NV3 => {
        const rounded = positionGeometry.mul(reach(readNoise(positionGeometry, shape.xyz).w)).mul(sides)
        const shard = attribute<'vec3'>('shardPosition', 'vec3').mul(shardSides).mul(shardRadius.div(radius))
        return mix(rounded, shard, u.sharpness)
    }
    const centerOf = (): NV3 => {
        const angle = now.z.mul(2 * Math.PI).toVar()
        return vec3(cos(angle).mul(now.x), now.y, sin(angle).mul(now.x).negate())
    }
    const placed = Fn(() => {
        const bump = bumpOf()
        const center = centerOf()
        return inView(center.add(rotate(bump, turned).mul(radius)))
    })
    // Mirrors gridPoint's top left sample
    const onGrid = (spot: NV2): NV2 => spot.add(vec2(0.5, -0.5).div(scene.pixels))

    const bend = ({ image }: RingLens, late: boolean, center: NV3) => {
        // Right through the middle its arcs whirl half around at once, so it passes this much of its radius beside it
        const level = vec2(u.pole.y.negate(), u.pole.x).add(vec2(1e-5, 0.0)).normalize().toVar()
        const [distant, beside] = [dot(center.xy, level).div(radius.mul(3.0)), dot(center.xy, vec2(level.y.negate(), level.x)).toVar()]
        const push = max(radius.mul(MISS).sub(abs(beside)), 0.0).mul(exp(distant.mul(distant).negate())).mul(select(beside.lessThan(0.0), -1.0, 1.0)).mul(smoothstep(0.0, max(radius.mul(2.0), length(center).mul(0.5)), center.z.negate()))
        const { spot, out, up, way, grow, size, depth: depthAt } = image(vec3(center.xy.add(vec2(level.y.negate(), level.x).mul(push)), center.z).toVar(), late)
        const offset = inView(rotate(bumpOf(), turned).mul(radius)).toVar()
        const thick = max(grow.x, min(u.least.div(radius), 1.0))
        const from = max(length(spot), 1e-4).toVar()
        const across = vec3(out.y.negate(), out.x, 0.0).toVar()
        const aside = dot(offset, across).mul(size).toVar()
        // The more gravity widens it, the more of its width runs around the hole, half a circle at most
        const local = vec3(dot(across, u.along), dot(across, u.pole), dot(across, depthward))
        const reached = length(rotate(local, vec4(turned.xyz.negate(), turned.w)).mul(mix(sides.mul(ROCK_BASE + ROCK_PUSH / 2), shardSides.mul(shardRadius.div(radius)).mul(vec3(...SHARD_REACH)), u.sharpness)))
        const [off, wide] = [from.div(grow.y).toVar(), radius.mul(size).mul(reached).toVar()]
        const wider = max(grow.y, 1.0).toVar()
        const turn = asin(clamp(aside.div(max(max(off, wide), 1e-6)).mul(float(1.0).sub(float(1.0).div(wider.mul(wider)))), -1.0, 1.0)).toVar()
        const [toward, past] = [out.mul(cos(turn)).add(vec2(out.y.negate(), out.x).mul(sin(turn))).toVar(), aside.mul(grow.y.div(wider.mul(wider)))]
        // Nearer to the middle than this, a large rock turns inside out
        const least = max(off, wide).mul(cos(turn)).mul(-0.5).div(max(wider.sub(float(1.0).div(wider)), 1e-4))
        const outward = max(dot(offset, up).mul(thick).mul(size), least.sub(from))
        return { spot: toward.mul(from.add(outward)).add(vec2(toward.y.negate(), toward.x).mul(past)), position: center.add(offset), way, height: depthAt(offset, way, scene.depth) }
    }

    const createView = (lighting: SceneUniforms, image: 'plain' | 'first' | 'late' = 'plain'): MeshBasicNodeMaterial => {
        const material = new MeshBasicNodeMaterial({ transparent: true })
        const plain = () => {
            const viewed = placed().toVar()
            const passed = {
                position: varying(viewed, 'vRockPosition'), ball: varying(positionGeometry, 'vRockBall'), turn: varying(turned, 'vRockTurn'),
                offset: varying(shape.xyz, 'vRockOffset'), stretch: varying(sides, 'vRockSides'), tone: varying(shape.w, 'vRockTone'),
            }
            material.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(onGrid(viewed.xy), 0.0, 1.0))
            return { ...passed, way: null, height: null }
        }
        const bent = (lens: RingLens) => {
            const passed = (name: string): NV3 => varyingProperty('vec3', 'vRock' + name)
            const [position, ball, offset, stretch, way] = [passed('Position'), passed('Ball'), passed('Offset'), passed('Sides'), passed('Way')]
            const [turn, tone, height] = [varyingProperty('vec4', 'vRockTurn'), varyingProperty('float', 'vRockTone'), varyingProperty('float', 'vRockHeight')]
            material.vertexNode = Fn(() => {
                // Off the screen: most rocks have no late image
                const at = vec4(2.0, 2.0, 0.0, 1.0).toVar()
                const center = inView(centerOf()).toVar()
                const draw = (): void => {
                    const drawn = bend(lens, image === 'late', center)
                    position.assign(drawn.position)
                    ball.assign(positionGeometry)
                    offset.assign(shape.xyz)
                    stretch.assign(sides)
                    way.assign(drawn.way)
                    turn.assign(turned)
                    tone.assign(shape.w)
                    height.assign(drawn.height)
                    at.assign(cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(onGrid(drawn.spot), 0.0, 1.0)))
                }
                if (image === 'late') If(lens.late(center), draw)
                else draw()
                return at
            })()
            return { position, ball, turn, offset, stretch, tone, way, height }
        }
        const { position, ball, turn, offset, stretch, tone, way, height } = scene.lens && image !== 'plain' ? bent(scene.lens) : plain()
        material.fragmentNode = Fn(() => {
            // The normal of a ball pushed out by r is r·direction minus r's slope across the ball
            const direction = normalize(ball).toVar()
            const sample = readNoise(direction, offset).toVar()
            const slope = sample.xyz.sub(0.5).mul(SLOPE_RANGE * NOISE_SIDE * CELLS_PER_RADIUS / NOISE_CELLS * ROCK_PUSH).toVar()
            const aside = slope.sub(direction.mul(dot(slope, direction)))
            const out = normalize(direction.mul(reach(sample.w)).sub(aside).div(stretch))
            const smooth = normalize(inView(rotate(out, normalize(turn)))).toVar()
            const face = cross(dFdx(position), dFdy(position)).toVar()
            const area = length(face).toVar()
            const flat = face.div(max(area, 1e-10)).mul(select(way ? dot(face, way).greaterThan(0) : face.z.lessThan(0), -1, 1))
            const normal = normalize(mix(smooth, select(area.greaterThan(1e-10), flat, smooth), u.sharpness)).toVar()
            depth.assign(depthOf(scene, height ?? position.z)).toStack()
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
    let bent: { readonly first: MeshBasicNodeMaterial, readonly late: MeshBasicNodeMaterial } | undefined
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
        const bends = !!scene.lens?.bends()
        const least = !bends ? 0 : rocks.length < MANY_BENT ? 2 : 1
        for (const { from: a, to: b, facing: q, spin: s, shape: p, nextShape: r, form: f, nextForm: g, laneSize } of rocks) {
            const radius = Math.max(laneSize * host.pixels, LEAST_ROCK)
            buckets[Math.max(least, choices.findIndex(({ below }) => radius < below))]!.push(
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
            if (bends) bent ??= { first: createView(scene, 'first'), late: createView(scene, 'late') }
            add(view, instance(choices[level]!.geometry), bends ? bent!.first : material)
            // A level coarser, which gravity's squeeze hides
            if (bends) add(view, instance(choices[level - 1]!.geometry), bent!.late)
            if (scene.face) return
            // A level coarser, which the dither hides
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
            const wanted = JSON.stringify([style, distance, width, thickness, density, scale, detail, speed, seed, host.radius, host.turns, host.pace, host.pixels, stretch, scene.lens?.bends()])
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
                bent?.first.dispose()
                bent?.late.dispose()
                shadow.dispose()
                noise?.dispose()
            })
        },
    }
}
export type Rubble = ReturnType<typeof createRubble>
