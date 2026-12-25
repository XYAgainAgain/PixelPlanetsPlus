import { Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector4 } from 'three/webgpu'
import {
    Fn, If, abs, atan, attribute, clamp, cos, cross, depth, dot, float, floor, fract, int, ivec2, length, max, min, mix, normalize,
    positionGeometry, screenSize, select, sin, smoothstep, sqrt, step, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { pixelize, type NF, type NV2, type NV3, type NV4, type UF } from '../common'
import { createLighting } from '../lighting'
import { SLOTS, STEPS } from '../planets/fungalPalette'
import type { Flora } from '../planets/fungalSpec'
import type { FungalUniforms, GroundHooks } from './ground'
import type { Spot } from './fields'
import { FACES, MOST, TALLEST, plant, sizeOf, type Shape, type Sprout } from './plant'
import { createSoil } from './soil'
import { CAP_TONES, TONES, TONE_COUNT, sproutTones } from './tones'

// Half widths in art pixels at Cap Size 1: a cap under LEAST_CAP goes away, and the rest draw at SMALL_CAP or more
export const LEAST_CAP = 1.3
export const SMALL_CAP = 2.2
const THIN_STALK = 0.62
const THIN_HAT = 0.75
const MOST_STEMS = 13
// Caps' turn toward the light
const TILT = 0.2
// Pulse cycles between a stalk's foot and its cap
const CLIMB = 0.16
// Share of its lean
const BOW = 0.28
const GLOW_STEPS = 8
// Mirrors RING_SHADOW_DEPTH in lighting.ts
const RING_SHADOW = 0.5

const flat = (node: NV4): NV4 => varying(node).setInterpolation('flat') as unknown as NV4
const read = (name: string): NV4 => attribute<'vec4'>(name, 'vec4')
const lampOf = (place: NV2): NV3 => vec3(place.x.sub(0.5).mul(2.0), float(0.5).sub(place.y).mul(2.0), 0.8).normalize()
const clear = (v: NF, least: number): NF => select(abs(v).lessThan(least), float(least), v)

/* Inverts toPlanet in ground.ts, but with y up */
const toView = (u: FungalUniforms, at: NV3): NV3 => {
    const across = at.x.mul(cos(u.turn)).add(at.z.mul(sin(u.turn)))
    const back = at.z.mul(cos(u.turn)).sub(at.x.mul(sin(u.turn))).toVar()
    const down = back.mul(sin(u.tip)).sub(at.y.mul(cos(u.tip))).toVar()
    const near = at.y.mul(sin(u.tip)).add(back.mul(cos(u.tip)))
    return vec3(across.mul(cos(u.rotation)).add(down.mul(sin(u.rotation))), across.mul(sin(u.rotation)).sub(down.mul(cos(u.rotation))), near)
}

const SPOTTED: ReadonlySet<Shape['face']> = new Set(['cap', 'ringed', 'split'])

/* A tuft's stems share one root and fan out */
const stemsOf = ({ at, lean, shape, spin }: Sprout): { readonly way: Spot, readonly long: number }[] => {
    if (shape.spread === 0) return [{ way: lean, long: 1 }]
    const luck = (i: number): number => spin * 977 * (i + 1.37) % 1
    const [x, y, z] = at
    const level = Math.hypot(x, z) || 1
    const [east, north]: [Spot, Spot] = Math.abs(y) > 0.99 ? [[1, 0, 0], [0, 0, 1]] : [[z / level, 0, -x / level], [-x * y / level, level, -z * y / level]]
    const forked = shape.face === 'finger'
    // The last stem stands in the middle
    const ring = forked ? 12 - 2 * Math.floor(luck(0) * 2) : 6 - Math.floor(luck(0) * 3)
    return Array.from({ length: ring + 1 }, (_, i) => {
        // A coral's branches fork, so its stems lean in pairs
        const place = forked ? i - i % 2 + 0.5 + (i % 2 - 0.5) * (0.6 + 0.5 * luck(i + 1)) : i + 0.5 * luck(i + 1)
        const turn = (spin + place / ring) * 2 * Math.PI
        const reach = i === ring ? 0 : shape.spread * (0.75 + 0.5 * luck(i + 9))
        const [a, b] = [Math.cos(turn) * reach, Math.sin(turn) * reach]
        return { way: lean.map((v, k) => v * 0.5 + east[k]! * a + north[k]! * b) as unknown as Spot, long: i === ring ? 1 : 0.92 - 0.28 * luck(i + 17) }
    })
}

const createCrop = (u: FungalUniforms, range: NF) => {
    const plane = new PlaneGeometry(2, 2)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    const [root, lean, cone, ends, look] = ['root', 'lean', 'cone', 'ends', 'look'].map((name) => {
        const buffer = new InstancedBufferAttribute(new Float32Array(MOST * MOST_STEMS * 4), 4)
        geometry.setAttribute(name, buffer)
        return buffer
    }) as [InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute]
    geometry.instanceCount = 0
    // Which sprout each stem belongs to
    let stems: number[] = []

    const tones = uniformArray<'vec4'>(Array.from({ length: TONE_COUNT }, () => new Vector4(1, 1, 1, 1)), 'vec4')
    const spots = uniform(1)
    // Cap Size, up to 1
    const small = uniform(1)
    const lamp = u.rig.relief.xy

    // One node each, so the vertex shader works each out once. `ventOf` in spores.ts mirrors `tall`.
    const tall = Fn(() => {
        const wide = read('root').w.mul(read('look').z).mul(u.pixels).mul(0.5).toVar()
        // Judged at Cap Size 1, so small caps stay as many; `sproutReach` counts on the ceiling
        return select(wide.lessThan(small.mul(LEAST_CAP)), float(0.0), max(read('root').w, min(read('root').w.mul(mix(0.55, 1.0, small)).mul(SMALL_CAP).div(max(wide, 0.01)), max(small, 0.5).mul(TALLEST * 1.05))))
    })()
    const hat = max(tall, step(0.0001, tall).mul(THIN_HAT * 2).div(u.pixels.mul(read('cone').w)))
    const cap = Fn(() => {
        const up = read('root').xyz
        return toView(u, up.add(normalize(up.add(read('lean').xyz)).mul(read('ends').z.mul(tall))))
    })()
    const foot = Fn(() => toView(u, read('root').xyz.mul(0.985)))()
    const axis = Fn(() => normalize(toView(u, normalize(read('root').xyz.add(read('lean').xyz))).add(lampOf(lamp).mul(TILT))))()

    const aCap = flat(vec4(cap, tall))
    const aFoot = flat(vec4(foot, read('ends').w.mul(tall)))
    const aAxis = flat(vec4(axis, fract(read('lean').w.mul(u.pulseRings).sub(fract(u.phase).mul(u.pulseLaps)))))
    // Across the axis, turning with the planet; w is the stalk's bow
    const aEast = flat(Fn(() => {
        const way = toView(u, read('lean').xyz).toVar()
        return vec4(normalize(way.sub(axis.mul(dot(way, axis)))), length(read('lean').xyz).mul(tall).mul(select(read('look').x.equal(FACES.finger), float(-BOW / 2), float(-BOW))))
    })())
    const aCone = flat(vec4(read('cone').x.mul(hat).mul(hat), read('cone').y.mul(hat), read('cone').z, read('cone').w.mul(hat)))
    const aEnds = flat(vec4(read('ends').xy.mul(hat), read('look').xy))
    const aLook = flat(vec4(read('look').w, select(read('cone').w.lessThan(read('look').z), float(1.0), float(0.0)), 0.0, 0.0))

    const corner = Fn(() => {
        const way = cap.xy.sub(foot.xy).toVar()
        const long = length(way).toVar()
        const along = select(long.greaterThan(0.001), way.div(max(long, 0.001)), vec2(0.0, 1.0)).toVar()
        const across = vec2(along.y.negate(), along.x).toVar()
        const wide = read('cone').w.mul(hat).toVar()
        const [low, high] = [read('ends').x.mul(hat).toVar(), read('ends').y.mul(hat).toVar()]
        const reach = (way2: NV2) => {
            const tip = dot(axis.xy, way2).toVar()
            const disc = wide.mul(sqrt(max(tip.mul(tip).oneMinus(), 0.0))).toVar()
            return [min(low.mul(tip), high.mul(tip)).sub(disc), max(low.mul(tip), high.mul(tip)).add(disc)] as const
        }
        const thick = read('ends').w.mul(tall).mul(1.6).add(length(read('lean').xyz).mul(tall).mul(BOW)).toVar()
        const [back, front] = reach(along)
        const [left, right] = reach(across)
        const pad = float(2.5).div(u.pixels)
        const from = vec2(min(back, long.add(thick).negate()), min(left, thick.negate())).sub(pad)
        const to = vec2(max(front, thick), max(right, thick)).add(pad)
        const at = mix(from, to, positionGeometry.xy.mul(0.5).add(0.5)).toVar()
        // Too small, or surely behind the planet
        const gone = tall.lessThanEqual(0.0).or(cap.z.lessThan(0.0).and(length(cap.xy).add(wide).add(high).add(pad).lessThan(1.0)))
        return select(gone, vec2(9.0), cap.xy.add(along.mul(at.x)).add(across.mul(at.y)))
    })()
    const spot = varying(corner) as unknown as NV2

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = vec3(corner.mul(0.5), 0.0)
    material.fragmentNode = Fn(() => {
        const raw = vec2(spot.x, spot.y.negate()).mul(0.5).add(0.5).toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const at = vec2(uv.x.mul(2.0).sub(1.0), float(1.0).sub(uv.y.mul(2.0))).toVar()
        const [a, b, c] = [aCone.x, aCone.y, aCone.z]
        const more = c.add(1.0).toVar()
        const square = clear(float(1.0).sub(more.mul(aAxis.z).mul(aAxis.z)), 0.001).toVar()
        const end = select(aAxis.z.lessThan(0.0), aEnds.x, aEnds.y).toVar()
        const mouth = a.add(b.mul(end)).add(c.mul(end).mul(end)).toVar()
        /* Where a look down z meets the cap, or the flat lid at its open end */
        const meet = (across: NV2) => {
            const m = dot(across, aAxis.xy).toVar()
            const away = dot(across, across).toVar()
            const half = more.mul(m).add(b.mul(0.5)).mul(aAxis.z).toVar()
            const under = half.mul(half).add(square.mul(a.add(b.mul(m)).add(more.mul(m).mul(m)).sub(away))).toVar()
            // For every shape in plant.ts, the other root lies past the cap's ends
            const side = half.add(sqrt(max(under, 0.0))).div(square).toVar()
            const height = m.add(side.mul(aAxis.z)).toVar()
            const onSide = under.greaterThanEqual(0.0).and(height.greaterThanEqual(aEnds.x)).and(height.lessThanEqual(aEnds.y)).toVar()
            const lid = end.sub(m).div(clear(aAxis.z, 0.001)).toVar()
            const onLid = abs(aAxis.z).greaterThan(0.001).and(away.add(lid.mul(lid)).sub(end.mul(end)).lessThan(mouth)).toVar()
            return { side, height, onSide, lid, onLid, m, half }
        }
        const across = at.sub(aCap.xy).toVar()
        const { side, height, onSide, lid, onLid, m, half } = meet(across)
        const capZ = select(onLid, lid, side).toVar()
        const is = (face: keyof typeof FACES) => aEnds.z.equal(FACES[face]).toVar()
        const finger = is('finger')

        const way = aCap.xyz.sub(aFoot.xyz).toVar()
        const span = max(dot(way.xy, way.xy), 0.00001).toVar()
        const past = dot(at.sub(aFoot.xy), way.xy).div(span).toVar()
        // The bow slides points along the look from above; under −1/4 it would fold back
        const slide = clamp(dot(aEast.xy, way.xy).mul(aEast.w).div(span), -0.22, 1.0).mul(4.0).toVar()
        const pace = slide.add(1.0).toVar()
        const t = clamp(past.mul(2.0).div(pace.add(sqrt(max(pace.mul(pace).sub(slide.mul(past).mul(4.0)), 0.0)))), 0.0, 1.0).toVar()
        const core = aFoot.xyz.add(way.mul(t)).add(aEast.xyz.mul(aEast.w.mul(t).mul(t.oneMinus()).mul(4.0))).toVar()
        const off = at.sub(core.xy).toVar()
        const swell = t.oneMinus().toVar()
        const collar = select(is('ringed'), float(1.0), float(0.0)).mul(step(0.56, t)).mul(step(t, 0.7)).mul(0.55)
        const thick = max(aFoot.w.mul(select(finger, swell.mul(0.75).add(0.45), swell.mul(swell).mul(swell).mul(0.55).add(0.85).add(collar))), float(THIN_STALK * 2).div(u.pixels)).toVar()
        const inside = thick.mul(thick).sub(dot(off, off)).toVar()
        const stalkZ = core.z.add(sqrt(max(inside, 0.0))).toVar()

        const onCap = onSide.or(onLid).toVar()
        const stalk = inside.greaterThan(0.0).and(onCap.not().or(stalkZ.greaterThan(aCap.z.add(capZ)))).toVar()
        const z = select(stalk, stalkZ, aCap.z.add(capZ)).toVar()
        const level = float(1.0).sub(dot(at, at)).toVar()
        const out = vec4(0.0).toVar()
        If(onCap.or(stalk).and(level.lessThanEqual(0.00004).or(z.greaterThan(sqrt(max(level, 0.0))))), () => {
            // Through a cup's mouth, the look goes on to the far wall
            const inner = is('cup').and(onLid).and(aAxis.z.greaterThan(0.0)).toVar()
            const wall = half.mul(2.0).div(square).sub(side).toVar()
            const place = vec3(across, select(inner, wall, capZ)).toVar()
            const d = select(inner, m.add(wall.mul(aAxis.z)), select(onLid, end, height)).toVar()
            const ray = place.sub(aAxis.xyz.mul(d)).toVar()
            const bowl = select(aAxis.z.lessThan(0.0), float(-1.0), float(1.0)).toVar()
            const normal = normalize(select(stalk, vec3(off, stalkZ.sub(core.z)),
                select(onLid.and(inner.not()), aAxis.xyz.mul(bowl).mul(aCone.w).sub(ray.mul(0.7)), place.sub(aAxis.xyz.mul(d.mul(more).add(b.mul(0.5)))).mul(select(inner, float(-1.0), float(1.0)))))).toVar()

            // Past the disc's edge, the nearest ground's ring shadow, clamped to the rendered crop
            const { ringShadow, ringShadowSide, ringShadowFrom } = u.rig
            const ringed = vec4(0.0).toVar()
            If(ringShadowSide.greaterThan(0.0), () => {
                const ground = at.mul(min(float(0.98).div(max(length(at), 0.001)), 1.0)).toVar()
                const cell = clamp(floor(vec2(ground.x, ground.y.negate()).mul(0.5).add(0.5).mul(ringShadowSide).add(ringShadowFrom)), 0.0, screenSize.x.sub(1.0)).toVar()
                ringed.assign(ringShadow!.load(ivec2(int(cell.x), int(cell.y))))
            })
            const wide = aCone.w.mul(u.pixels).mul(0.5).toVar()
            // A small cap has no room for dither
            const light = createLighting(uv, raw, u.pixels, u.rig, 'plain', false, {
                away: (place, slot) => length(uv.sub(place)).add(float(0.5).sub(dot(normal, lampOf(place))).mul(0.8)).add([ringed.x, ringed.y, ringed.z][slot]!.mul(RING_SHADOW)),
                seam: min(float(1.4).div(wide), 0.14).mul(step(5.0, wide)), softest: 0.24,
            }, false)
            const shade = light.distance

            const turn = atan(dot(ray, cross(aAxis.xyz, aEast.xyz)), dot(ray, aEast.xyz).add(0.00001)).div(2 * Math.PI).add(aLook.x).toVar()
            const kind = floor(aLook.x).mul(CAP_TONES).toVar()
            const rim = length(ray).div(aCone.w).toVar()
            const funnel = is('funnel')
            const split = is('split')
            const torn = split.and(aEnds.y.sub(d).lessThan(abs(fract(turn.mul(5.0)).sub(0.5)).mul(aEnds.y).mul(1.3)))
            const gilled = select(funnel, onLid.not().and(d.lessThan(aEnds.y.mul(0.88))), onLid.and(inner.not()).or(torn)).toVar()
            // Stacked sines on a triangle grid; a wider morel has more pits
            const around = clamp(floor(wide.mul(1.1)), 4.0, 10.0).toVar()
            const rise = d.div(aCone.w).mul(around).mul(0.48).add(sin(turn.mul(4 * Math.PI)).mul(0.5)).toVar()
            const comb = cos(rise.mul(2.0)).add(cos(turn.mul(around).mul(2 * Math.PI)).mul(cos(rise)).mul(2.0))
            const pit = is('pitted').and(onLid.not()).and(comb.greaterThan(mix(-0.35, -0.6, clamp(wide.div(24.0), 0.0, 1.0)))).and(rim.greaterThan(0.36)).toVar()

            const deep = aEnds.y.sub(d).div(aEnds.y).toVar()
            const outer = deep.greaterThan(0.45).toVar()
            const row = select(outer, float(0.3), float(0.8)).mul(aEnds.y).toVar()
            const ring = sqrt(max(a.add(b.mul(row)).add(c.mul(row).mul(row)), 0.0)).div(aCone.w).toVar()
            const count = max(floor(ring.mul(7.4)), 2.0).toVar()
            const sector = fract(turn.mul(count).add(select(outer, 0.5, 0.0))).sub(0.5).div(count).mul(2 * Math.PI).mul(ring)
            const tip = length(vec2(rim, aEnds.y.sub(d).div(aCone.w))).mul(0.85).toVar()
            // A small cap, or a hat's narrow tip, has room for one spot
            const nearest = select(wide.greaterThan(4.2).and(ring.greaterThan(0.42)), min(length(vec3(sector, rim.sub(ring), d.sub(row).div(aCone.w))), tip), tip)
            const spotted = aEnds.w.mul(spots).greaterThan(0.0).and(gilled.not()).and(wide.greaterThan(3.0))
                .and(nearest.lessThan(max(aEnds.w, float(0.62).div(wide)))).toVar()

            const steps = step(0.4, shade).add(step(0.64, shade)).toVar()
            const beat = fract(aAxis.w.add(select(stalk, t, float(1.0)).mul(CLIMB))).toVar()
            // Dither hides the glow's steps where a cap has room
            const since = beat.oneMinus().toVar()
            const swollen = smoothstep(0.0, 0.24, since).mul(smoothstep(0.28, 0.92, since).oneMinus())
            const glow = clamp(floor(swollen.mul(GLOW_STEPS).add(0.5).add(light.rank.sub(0.5).mul(step(5.0, wide)))).div(GLOW_STEPS), 0.0, 1.0).toVar()
            const fold = select(split, step(0.5, rim), step(0.5, fract(turn.mul(select(wide.greaterThan(12.0), 13.0, 8.0)))).mul(step(4.5, wide)).mul(step(0.36, rim)))

            const sunk = select(onLid, step(rim, 0.66).add(step(rim, 0.36)).sub(step(0.9, rim)), step(d, aEnds.x.add(aEnds.y.mul(0.14))))
            const glint = select(dot(normal, lampOf(lamp)).greaterThan(0.95).and(shade.lessThan(0.3)), float(0.0), float(1.0))
            const depths = aEnds.y.sub(d).div(aEnds.y.sub(aEnds.x)).toVar()
            const index = clamp(select(inner, steps.add(step(depths, 0.5)).add(step(depths, 0.93)), steps.add(glint).add(sunk)), 0.0, 3.0).add(kind).toVar()
            index.assign(select(is('cup').and(inner.not()), steps.add(TONES.stalk), index))
            const rest = select(split, float(TONES.gills + 2), float(TONES.gills + 1)).sub(fold).toVar()
            index.assign(select(gilled, rest, select(pit, float(TONES.gills), select(finger, kind.add(step(0.55, shade)), select(spotted, steps.add(TONES.spots), index)))))
            // The tone a full glow reaches; one of another hue would turn grey halfway
            const bright = select(gilled, min(rest.add(2.0), TONES.gills + 3), select(spotted, float(TONES.gills + 3), select(pit, float(TONES.gills + 1), select(inner.or(finger), max(index.sub(1.0), kind), index)))).toVar()
            // One dark edge pixel on the shaded side, skipped where the cap is only that thick or a tuft has no room
            If(stalk.not(), () => {
                const sunward = lampOf(lamp).xy.toVar()
                const pace = sunward.div(max(length(sunward), 0.2)).mul(2.0).div(u.pixels).toVar()
                const [beyond, before] = [meet(across.sub(pace).toVar()), meet(across.add(pace).toVar())]
                const edged = beyond.onSide.or(beyond.onLid).not().and(before.onSide.or(before.onLid)).and(wide.greaterThan(aLook.y.mul(0.6).add(2.0)))
                const line = kind.add(CAP_TONES - 1)
                index.assign(select(edged, line, index))
                bright.assign(select(edged, line, bright))
            }).Else(() => {
                index.assign(select(finger, clamp(steps.add(2.0).sub(step(0.3, t)).sub(step(0.74, t)), 0.0, 3.0).add(kind), clamp(steps.add(step(0.72, t)), 0.0, 2.0).add(TONES.stalk)))
                bright.assign(select(finger, max(index.sub(1.0), kind), select(t.greaterThan(0.12), float(TONES.gills + 3), index)))
            })
            out.assign(vec4(light.shade(mix(tones.element(int(index)), tones.element(int(bright)), glow).xyz), 1.0))
            depth.assign(range.sub(z.mul(0.5)).div(range.mul(2.0))).toStack()
        }).Else(() => {
            depth.assign(1.0).toStack()
        })
        return out
    })()
    const mesh = new Mesh(geometry, material)
    // The shader places every corner
    mesh.frustumCulled = false

    return {
        mesh,
        plant: (sprouts: readonly Sprout[], spotted: boolean): void => {
            spots.value = spotted ? 1 : 0
            stems = []
            sprouts.forEach((sprout, home) => {
                const { shape, slot, spin, travel } = sprout
                for (const { way, long } of stemsOf(sprout)) {
                    const i = stems.push(home) - 1
                    root.setXYZW(i, ...sprout.at, 0)
                    lean.setXYZW(i, ...way, travel)
                    cone.setXYZW(i, shape.a, shape.b, shape.c, shape.hat)
                    ends.setXYZW(i, shape.low, shape.high, shape.stalk * long, shape.thick)
                    look.setXYZW(i, FACES[shape.face], SPOTTED.has(shape.face) && shape.spread === 0 ? 0.16 + 0.05 * spin : 0, shape.wide, spin + slot)
                }
            })
            for (const buffer of [lean, cone, ends, look]) buffer.needsUpdate = true
        },
        /* The first 0 ends the list */
        grow: (sizes: readonly number[], scale: number): void => {
            small.value = Math.min(1, scale)
            stems.forEach((home, i) => { root.setW(i, sizes[home]!) })
            root.needsUpdate = true
            const none = stems.findIndex((home) => sizes[home] === 0)
            // The mesh stays visible at 0, so its shader builds with the planet
            geometry.instanceCount = none < 0 ? stems.length : none
        },
        paint: (hexes: readonly string[]): void => {
            hexes.forEach((hex, i) => {
                const value = parseInt(hex.slice(1), 16);
                (tones.array![i] as Vector4).set((value >> 16) / 255, (value >> 8 & 255) / 255, (value & 255) / 255, 1)
            })
        },
        dispose: () => {
            geometry.dispose()
            plane.dispose()
            material.dispose()
        },
    }
}

/* `depth` is half the depth the picture holds, in planet widths */
export const createSprouts = (u: FungalUniforms, depth: UF) => {
    const crop = createCrop(u, depth)
    const soil = createSoil()
    // Mirrors the Caps layer's order in values.ts, which registry.ts doubles
    const layer = Object.assign(new Group(), { renderOrder: 1001 }).add(crop.mesh)
    const shading = uniform(1)
    let sprouts: readonly Sprout[] = []
    let [planted, grown, worn] = ['', '', '']
    const aim = (): void => {
        const place = u.rig.relief.value
        const [tilt, tip, turn] = [u.rotation.value, u.tip.value, u.turn.value]
        const [x, y] = [(place.x - 0.5) * 2, (place.y - 0.5) * 2]
        const long = Math.sqrt(x * x + y * y + 0.64)
        const across = (x * Math.cos(tilt) - y * Math.sin(tilt)) / long
        const down = (x * Math.sin(tilt) + y * Math.cos(tilt)) / long
        const back = down * Math.sin(tip) + 0.8 / long * Math.cos(tip)
        soil.sun.value.set(across * Math.cos(turn) - back * Math.sin(turn), 0.8 / long * Math.sin(tip) - down * Math.cos(tip), across * Math.sin(turn) + back * Math.cos(turn))
    }
    const hooks: GroundHooks = {
        feed: soil.feed,
        // Vein Shade stays put under a cap, because a Night Vein can be brighter
        shade: (index) => select(shading.greaterThan(0.5).and(soil.shaded()).and(index.lessThan(SLOTS.vein + 1)).and(index.mod(STEPS).lessThan(STEPS - 1)), index.add(1.0), index),
    }
    return {
        layer,
        hooks,
        /* Hidden caps cast no shade but still thicken veins */
        setShown: (shown: boolean): void => { shading.value = shown ? 1 : 0 },
        /* Runs before every draw, after the pose and lights are written */
        update: (seed: number, flora: Flora, colors: readonly [string, string, string, string, string], glow: string): void => {
            const wanted = colors.join() + glow
            if (wanted !== worn) crop.paint(sproutTones(colors, glow))
            worn = wanted
            const { caps, growth, kinds, size } = flora
            const wantedCrop = `${seed} ${growth} ${kinds}`
            if (caps > 0 && wantedCrop !== planted) {
                ;[planted, grown] = [wantedCrop, '']
                sprouts = plant(seed, flora)
                crop.plant(sprouts, sprouts.at(-1)!.spin < 0.72)
                soil.survey(sprouts)
            }
            const wantedSize = `${caps} ${size}`
            if (wantedSize !== grown) {
                grown = wantedSize
                const sizes = sprouts.map((sprout) => sizeOf(sprout, flora))
                crop.grow(sizes, size)
                soil.grow(sprouts, sizes)
            }
            if (caps > 0) aim()
        },
        dispose: (): void => {
            crop.dispose()
            soil.dispose()
        },
    }
}
