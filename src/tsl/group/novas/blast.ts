import { DataTexture, LinearFilter, Vector4, type Vector3 } from 'three/webgpu'
import { Break, If, Loop, abs, atan, cos, dot, float, floor, int, ivec2, length, max, min, mix, sin, smoothstep, sqrt, texture, textureLoad, uint, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl'
import { createRng } from '../../../rng'
import type { NF, NV3, NV4, UF } from '../../common'
import { solidNoise } from '../../star/noise'
import { SLOTS } from '../../star/spec'
import { ease, mix as blend } from '../../star/prominences/growth'
import type { NovaLook, NovaSkin } from '../contract'
import { stepped } from '../paint'

const slots = (...names: readonly typeof SLOTS[number][]) => names.map((name) => SLOTS.indexOf(name))
const COOL = slots('White-hot', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein', 'Spot core', 'Spot core')
// The heart's colors, from the donor
const WARM = slots('White-hot', 'Bright', 'Bright', 'Surface', 'Shade', 'Deep', 'Vein', 'Spot core')

// Lengths are in shell radii from here on. EYE: how far away the eye stands. BOUND: no gas passes it, so the picture of it fills the shell exactly.
const EYE = 3.2
const BOUND = EYE / Math.hypot(EYE, 1)
const LOBES = 14
const CHUNKS = 16
const STEPS = 14
// The latest `from` plus `took` below
const SETTLED = 0.68

interface Lobe { readonly way: readonly [number, number, number], readonly long: number, readonly tight: number, readonly from: number, readonly took: number, readonly hot: number }
interface Chunk { readonly way: readonly [number, number, number], readonly long: number, readonly from: number, readonly wide: number, readonly hot: number }
const roll = (salt: number) => {
    const { next, gauss } = createRng(salt * 7919 + 53)
    const way = (): [number, number, number] => {
        const [x, y, z] = [gauss(), gauss(), gauss()]
        const long = Math.hypot(x, y, z) || 1
        return [x / long, y / long, z / long]
    }
    // The strong side. The far side of it lags.
    const main = way()
    const near = (spread: number): [number, number, number] => {
        const [x, y, z] = way()
        const at = [main[0] + x * spread, main[1] + y * spread, main[2] + z * spread] as const
        const long = Math.hypot(...at) || 1
        return [at[0] / long, at[1] / long, at[2] / long]
    }
    const lobes = Array.from({ length: LOBES }, (_, i): Lobe => {
        if (i < 2) return { way: i ? near(0.9) : main, long: i ? blend(0.7, 1, next()) : 1.3, tight: blend(2.4, 4.6, next()), from: 0.02 + 0.05 * next(), took: blend(0.3, 0.42, next()), hot: blend(0.1, 0.45, next()) }
        if (i < 7) return { way: near(2.2), long: blend(0.35, 0.8, next()), tight: blend(5, 14, next()), from: 0.18 * next(), took: blend(0.25, 0.5, next()), hot: next() * 0.7 }
        return { way: near(1.7), long: blend(0.5, 1, next()), tight: blend(20, 55, next()), from: blend(0.1, 0.34, next()), took: blend(0.12, 0.3, next()), hot: blend(0.7, 1, next()) }
    })
    const chunks = Array.from({ length: CHUNKS }, (): Chunk => ({ way: near(1.8), long: blend(0.55, 0.94, next() ** 0.7), from: 0.3 * next() ** 2, wide: blend(0.006, 0.034, next() ** 2.5), hot: next() }))
    return { lobes, chunks, off: [next() * 40, next() * 40, next() * 40] as const }
}

const shellAt = (age: number, star: number): number => {
    const late = age * age * 1.05 / (age + 0.05)
    return blend(star * 0.9, 0.97, 1 - (1 - late) ** 5.4)
}

// Texels across the map of the blast's shape, an octahedron laid flat
const SIDE = 48
// Slices around the picture's middle, two rows of the map
const BINS = 2 * SIDE
const TAU = 2 * Math.PI
const DIRECTIONS = Array.from({ length: SIDE * SIDE }, (_, n) => {
    const [a, b] = [n % SIDE / (SIDE - 1) * 2 - 1, Math.floor(n / SIDE) / (SIDE - 1) * 2 - 1]
    const z = 1 - Math.abs(a) - Math.abs(b)
    const [x, y] = z < 0 ? [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)] : [a, b]
    const long = Math.hypot(x, y, z)
    return [x / long, y / long, z / long] as const
})
/* The smooth part of the shape, worked out on the CPU: red is how far out the gas stands, green its share of fire */
const createMold = () => {
    const data = new Uint8Array(SIDE * SIDE * 4)
    const map = new DataTexture(data, SIDE, SIDE)
    map.minFilter = map.magFilter = LinearFilter
    let known = { salt: NaN, rolled: roll(0) }
    const rolled = (salt: number) => {
        if (known.salt !== salt) known = { salt, rolled: roll(salt) }
        return known.rolled
    }
    let drawn: readonly number[] = []
    const draw = (age: number, salt: number): void => {
        // Nothing grows past SETTLED
        const grown = Math.min(age, SETTLED)
        if (drawn[0] === grown && drawn[1] === salt) return
        drawn = [grown, salt]
        const core = blend(0.8, 0.08, ease(0.02, 0.36, age))
        const lobes = rolled(salt).lobes.map((lobe) => ({ ...lobe, now: (lobe.long - 0.1) * ease(lobe.from, lobe.from + lobe.took, age) })).filter(({ now }) => now > 0)
        DIRECTIONS.forEach(([x, y, z], n) => {
            let [out, hot, all] = [0, 0, 0.12]
            for (const { way, tight, hot: fire, now } of lobes) {
                const share = now * Math.exp((x * way[0] + y * way[1] + z * way[2] - 1) * tight)
                out += share
                hot += share * fire
                all += share
            }
            data[4 * n] = 255 * Math.min(1, core + out / (1 + 0.3 * out))
            data[4 * n + 1] = 255 * hot / all
        })
        map.needsUpdate = true
    }
    // Per chunk: head and tail on the picture, then depth, width, heat, and how much of it shows
    const [paths, heads] = [0, 1].map(() => Array.from({ length: CHUNKS }, () => new Vector4())) as [Vector4[], Vector4[]]
    let aimed: readonly number[] = []
    /* Blue and alpha of the map's first texels, by angle around the middle: the nearest chunk, and how far out the cloud's outline is */
    const aim = (age: number, salt: number, turn: readonly { readonly value: Vector3 }[]): void => {
        draw(age, salt)
        const key = [...turn.flatMap(({ value }) => value.toArray()), age, salt]
        if (key.every((value, i) => value === aimed[i])) return
        aimed = key
        const seen = ([x, y, z]: readonly [number, number, number]) => [0, 1, 2].map((n) => x * key[n]! + y * key[3 + n]! + z * key[6 + n]!) as [number, number, number]
        const onPicture = ([x, y, z]: readonly [number, number, number], far: number): [number, number] => { const scale = EYE / (EYE - z * far) * far; return [x * scale, y * scale] }
        const spans = rolled(salt).chunks.map(({ way, long, from, wide, hot }, i) => {
            const view = seen(way)
            const far = long * BOUND * (0.2 + 0.8 * ease(from, from + 0.5, age))
            const head = onPicture(view, far)
            const shows = ease(from, from + 0.06, age) * (1 - ease(0.6 + 0.3 * hot, 0.75 + 0.25 * hot, age))
            const width = wide * (1 + view[2] * long * 0.35)
            paths[i]!.set(...head, ...onPicture(view, far * (0.52 + 0.2 * ease(0.3, 1, age))))
            heads[i]!.set(view[2] * far, width, hot, shows)
            return { i, angle: Math.atan2(head[1], head[0]), half: Math.atan(width / Math.max(0.01, Math.hypot(...head))), shows }
        }).filter(({ shows }) => shows > 0.02)
        const outline = new Float64Array(BINS)
        const binOf = (x: number, y: number): number => Math.min(BINS - 1, Math.floor((Math.atan2(y, x) / TAU + 0.5) * BINS))
        DIRECTIONS.forEach((way, n) => {
            const [x, y] = onPicture(seen(way), data[4 * n]! / 255 * BOUND)
            const bin = binOf(x, y)
            outline[bin] = Math.max(outline[bin]!, Math.hypot(x, y))
        })
        for (let bin = 0; bin < BINS; bin += 1) {
            const angle = ((bin + 0.5) / BINS - 0.5) * TAU
            let [nearest, best] = [0, Infinity]
            for (const { i, angle: at, half } of spans) {
                const apart = Math.abs(((at - angle) / TAU + 1.5) % 1 - 0.5) * TAU - half
                if (apart < best) [nearest, best] = [i, apart]
            }
            data[4 * bin + 2] = nearest
            data[4 * bin + 3] = Math.min(255, 255 * (0.03 + Math.max(...[-2, -1, 0, 1, 2].map((step) => outline[(bin + step + BINS) % BINS]!))))
        }
        map.needsUpdate = true
    }
    return { map, rolled, aim, paths, heads }
}
// The halves of one nova share a mold
const molds = new WeakMap<object, ReturnType<typeof createMold>>()
const release = (key: object): void => { molds.get(key)?.map.dispose(); molds.delete(key) }
const moldFor = (key: object): ReturnType<typeof createMold> => {
    const mold = molds.get(key) ?? createMold()
    molds.set(key, mold)
    return mold
}

export default {
    reach: 1,
    flash: (age) => ease(0, 0.15, age) * (1 - ease(0.22, 0.7, age)),
    shell: shellAt,
    edge: shellAt,
    release: ({ age }) => { release(age) },
    paint: ({ at, rank, meet }, { age, star, salt, pixels, turn, colors, donor }, front): NovaSkin => {
        const { map, rolled, aim, paths, heads } = moldFor(age)
        const live = (read: () => number): UF => uniform(0).onObjectUpdate(read) as UF
        const shell = live(() => { aim(age.value, salt.value, turn); return shellAt(age.value, star.value) })
        const bright = live(() => 0.62 * ease(0, 0.12, age.value) * (1 - ease(0.13, 0.4, age.value)) - 1.6 * (1 - ease(0, 0.05, age.value)))
        const core = live(() => blend(0.8, 0.08, ease(0.02, 0.36, age.value)))
        const shred = live(() => ease(0.28, 0.98, age.value))
        const gone = live(() => 1.1 * (1 - ease(0, 0.045, age.value) + ease(0.88, 1, age.value)))
        const off = vec3(...[0, 1, 2].map((n) => live(() => rolled(salt.value).off[n]!)) as [UF, UF, UF])

        /* `at`: a point `far` out. x: how far out the gas stands there. y: 0 in a deep crease, 1 on a dome. z: the same for the small domes. w: 0 smoke, 1 fire. */
        const field = (at: NV3, far: NF) => {
            const way = at.div(far).toVar()
            const flat = way.div(max(abs(way.x).add(abs(way.y)).add(abs(way.z)), 1e-5)).toVar()
            const fold = vec2(abs(flat.y).oneMinus(), abs(flat.x).oneMinus()).mul(vec2(flat.x.lessThan(0.0).select(-1.0, 1.0), flat.y.lessThan(0.0).select(-1.0, 1.0)))
            const spread = flat.z.lessThan(0.0).select(fold, flat.xy).mul(0.5).add(0.5)
            const shape = texture(map, spread.mul((SIDE - 1) / SIDE).add(0.5 / SIDE)).level(float(0.0)).toVar()
            // Billows sit in space, not on directions, or the long lobes would stretch them
            const q = at.mul(4.6).sub(way.mul(age.mul(0.9))).add(off).toVar()
            q.addAssign(sin(vec3(q.y, q.z, q.x).mul(1.3).add(vec3(q.z, q.x, q.y).mul(0.7))).mul(0.6))
            const big = abs(sin(q.x.mul(1.7).add(q.y.mul(0.9))).add(cos(q.y.mul(1.5).sub(q.z.mul(1.8)))).add(sin(q.z.mul(1.3).sub(q.x.mul(1.1))))).mul(0.5)
            const r = q.mul(3.1).add(big.mul(0.7)).toVar()
            const small = abs(sin(r.x.add(r.z.mul(0.7))).add(cos(r.y.mul(1.1).sub(r.x.mul(0.6))))).mul(0.62)
            const [dome, knob] = [sqrt(min(big.mul(1.25), 1.0)).toVar(), sqrt(min(small.mul(1.1), 1.0)).toVar()]
            const reach = shape.x.mul(dome.mul(0.26).add(knob.mul(0.13)).add(0.61)).mul(BOUND)
            return vec4(reach, dome, knob, shape.y)
        }

        const color = vec4(0.0).toVar()
        const deep = float(front ? -1.0 : -2.0).toVar()
        const spot = at.div(max(shell, 0.001)).toVar()
        const toNova = (v: NV3): NV3 => vec3(dot(v, turn[0]), dot(v, turn[1]), dot(v, turn[2]))
        const ray = vec3(spot, -EYE).normalize().toVar()
        const [eye, way] = [toNova(vec3(0.0, 0.0, EYE)).toVar(), toNova(ray).toVar()]
        const middle = ray.z.negate().mul(EYE).toVar()
        const chord = sqrt(max(middle.mul(middle).sub(EYE * EYE - BOUND * BOUND), 0.0)).toVar()
        // Where the ray leaves the near half
        const plane = float(-EYE).div(ray.z).toVar()
        const go = (front ? middle.sub(chord) : plane).toVar()
        const end = front ? plane : middle.add(chord)
        const seen = vec4(0.0).toVar()
        const found = float(0.0).toVar()
        const point = vec3(0.0).toVar()
        const whole = front ? null : shred.lessThan(0.001).and(length(eye.add(way.mul(plane))).lessThan(core.mul(0.55)))
        const bin = floor(atan(spot.y, spot.x.add(1e-6)).div(TAU).add(0.5).mul(BINS)).clamp(0.0, BINS - 1).toVar()
        const row = floor(bin.div(SIDE)).toVar()
        const mark = textureLoad(map, ivec2(int(bin.sub(row.mul(SIDE))), int(row))).toVar()
        const past = length(spot).greaterThan(mark.w)
        Loop(front ? STEPS : 10, () => {
            If(whole ? whole.or(past) : past, () => { Break() })
            point.assign(eye.add(way.mul(go)))
            const far = max(length(point), 0.001).toVar()
            seen.assign(field(point, far))
            const gap = far.sub(seen.x).toVar()
            If(gap.lessThan(0.018), () => { found.assign(1.0); Break() })
            go.addAssign(gap.mul(0.58).add(0.008))
            If(go.greaterThan(end), () => { Break() })
        })
        If(found.greaterThan(0.5), () => {
            // Without this last step the march leaves contour lines on the skin
            go.addAssign(length(point).sub(seen.x).mul(0.8))
            // A ray that starts inside the cloud stays on this half's side
            go.assign(max(go, front ? middle.sub(chord) : plane))
            point.assign(eye.add(way.mul(go)))
            seen.assign(field(point, max(length(point), 0.001)))
            const z = go.mul(ray.z).add(EYE).toVar()
            const far = max(length(point), 0.001).toVar()
            const out = point.div(far).toVar()
            const place = vec3(spot.mul(go.div(plane)), z).mul(shell).toVar()
            deep.assign(place.z)
            const met = meet(place).toVar()
            // Two noises: patches as wide as a mass, and the grain that tears it
            const patch = (solidNoise(point.mul(3.1).add(off) as NV3, uint(salt)) as NF).toVar()
            const grain = abs((solidNoise(vec3(point.mul(11.0).add(patch.mul(2.4))).sub(out.mul(age.mul(3.0))) as NV3, uint(salt).add(uint(7))) as NF).mul(2.0).sub(1.0)).toVar()
            // Slopes of the skin, for its rounded shade and its glowing edge
            const [aside, up] = [toNova(vec3(1.0, 0.0, 0.0)), toNova(vec3(0.0, 1.0, 0.0))]
            const [beside, above] = [point.add(aside.mul(0.03)).toVar(), point.add(up.mul(0.03)).toVar()]
            const slope = vec2(field(beside, max(length(beside), 0.001)).x, field(above, max(length(above), 0.001)).x).sub(seen.x).div(0.03)
            const [level, tall] = [dot(out, aside).sub(slope.x), dot(out, up).sub(slope.y)]
            const face = float(1.0).div(sqrt(level.mul(level).add(tall.mul(tall)).add(1.0))).toVar()
            const [dome, knob, fire] = [seen.y, seen.z, smoothstep(0.25, 0.75, seen.w.add(patch.sub(0.5).mul(0.9))).toVar()]
            const crease = dome.oneMinus().mul(1.35).min(1.0).toVar()
            const seams = knob.oneMinus().mul(knob.oneMinus()).mul(1.1).add(grain.oneMinus().mul(grain.oneMinus()).mul(0.3)).toVar()
            // Smoke hides the fire everywhere but in the creases
            const lit = smoothstep(0.32, 0.72, patch).toVar()
            const smoke = float(0.0).add(crease.mul(crease).mul(lit.mul(0.6).add(0.55))).add(seams.mul(lit.mul(0.75).add(0.1))).add(face.mul(0.24)).add(grain.mul(0.12))
            const flame = float(0.5).add(face.mul(0.22)).add(crease.mul(0.4)).add(seams.mul(0.5)).sub(grain.mul(0.3))
            const heat = mix(smoke, flame, fire).add(far.oneMinus().mul(0.2)).add(bright).add(met.y.mul(0.6)).sub(front ? 0.0 : 0.16).toVar()
            const holes = shred.mul(1.9).mul(float(0.92).sub(max(crease, seams)).max(0.0).mul(patch.mul(0.7).add(0.5))).add(shred.mul(shred).mul(0.55))
            const lee = met.x.add(grain.sub(0.4).mul(0.5)).sub(0.5).max(0.0).mul(3.0)
            heat.assign(min(heat.max(0.07), 1.0).sub(holes).sub(lee).sub(gone))
            // The donor's gas burns in the heart and runs out along the creases
            const warm = far.mul(-0.95).add(0.86).add(patch.sub(0.5).mul(1.5)).add(crease.mul(0.3)).add(rank.mul(0.24)).greaterThan(0.54)
            color.assign(stepped(heat, rank, COOL.map((slot, i) => warm.select(donor[WARM[i]!]!, colors[slot]!)), 0.6))
        })

        // The near half draws every chunk, and its depth hides the far ones
        if (!front) return { color, deep }
        const thin = float(0.6).div(pixels.mul(max(shell, 0.001))).toVar()
        // Every trail points away from the middle, so the nearest one by angle is the only one that can cover a pixel
        const n = int(mark.z.mul(255.0).add(0.5)).toVar()
        const [path, head] = [paths, heads].map((all) => {
            const node = uniformArray<'vec4'>(all, 'vec4')
            // By itself, the array uploads before `aim` fills it
            node.onObjectUpdate(() => { aim(age.value, salt.value, turn) })
            return node.element(n).toVar()
        }) as unknown as [NV4, NV4]
        const back = path.zw.sub(path.xy).toVar()
        const from = spot.sub(path.xy).toVar()
        const along = dot(from, back).div(max(dot(back, back), 1e-5)).clamp(0.0, 1.0).toVar()
        const torn = sin(along.mul(13.0).add(head.z.mul(40.0))).mul(0.18).add(0.9)
        const wide = max(head.y.mul(along.oneMinus()).mul(smoothstep(-0.06, 0.14, along)).mul(torn), thin.mul(along.oneMinus()))
        If(head.w.greaterThan(0.02).and(head.x.mul(shell).greaterThan(deep.sub(color.w.oneMinus().mul(9.0)))).and(length(from.sub(back.mul(along))).lessThan(wide)), () => {
            const heat = float(1.02).sub(sqrt(along).mul(0.95)).sub(head.z.mul(0.2)).mul(head.w)
            const warm = head.z.add(along.mul(0.4)).greaterThan(0.75)
            const next = stepped(heat, rank, COOL.map((slot, n) => warm.select(donor[WARM[n]!]!, colors[slot]!)), 0.7).toVar()
            If(next.w.greaterThan(0.5), () => { color.assign(next); deep.assign(head.x.mul(shell)) })
        })
        return { color, deep }
    },
} satisfies NovaLook
