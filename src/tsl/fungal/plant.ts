import { createRng, deriveSeed } from '../../rng'
import { groundSeed, MOST_KINDS, type CapKind, type Flora, type Growth } from '../planets/fungalSpec'
import { surveyor, type Spot } from './fields'

export const FACES = { cap: 0, ringed: 1, funnel: 2, split: 3, cup: 4, pitted: 5, finger: 6 } as const

/* ρ² = a + b·d + c·d² around the axis, for d from `low` to `high`, in sprout heights */
export interface Shape {
    readonly face: keyof typeof FACES
    readonly a: number
    readonly b: number
    readonly c: number
    /* Half width of the whole mushroom, then of one hat */
    readonly wide: number
    readonly hat: number
    readonly low: number
    readonly high: number
    readonly stalk: number
    /* Stalk half width */
    readonly thick: number
    /* How far a tuft's stems lean apart; 0 for a single stem */
    readonly spread: number
}

const round = (wide: number, tall: number, low: number, thick: number, face: Shape['face'] = 'cap'): Shape =>
    ({ face, a: wide * wide, b: 0, c: -(wide * wide) / (tall * tall), wide, hat: wide, low: -low * tall, high: tall, stalk: 1 - tall, thick, spread: 0 })
/* A hyperbola; `tip` rounds its point */
const cone = (wide: number, tall: number, tip: number, thick: number): Shape => {
    const far = tall + tip
    const c = wide * wide / (far * far - tip * tip)
    return { face: 'cap', a: wide * wide, b: -2 * far * c, c, wide, hat: wide, low: 0, high: tall, stalk: 1 - tall, thick, spread: 0 }
}
const trumpet = (wide: number, tall: number, neck: number): Shape =>
    ({ face: 'funnel', a: neck * neck, b: 0, c: (wide * wide - neck * neck) / (tall * tall), wide, hat: wide, low: 0, high: tall, stalk: 1 - tall, thick: neck, spread: 0 })

const PUFFBALL = round(0.5, 0.46, 1, 0.24)
const SPLIT: Shape = { ...PUFFBALL, face: 'split', high: 0.35, stalk: 0.62 }
const SHAPES: Readonly<Record<CapKind, Shape>> = {
    toadstool: round(0.55, 0.46, 0.14, 0.14, 'ringed'), parasol: round(0.66, 0.27, 0.2, 0.1, 'ringed'),
    bonnet: round(0.39, 0.6, 0.06, 0.11), hat: cone(0.5, 0.54, 0.1, 0.12), trumpet: trumpet(0.54, 0.52, 0.13), puffball: PUFFBALL,
    enoki: { ...round(0.14, 0.13, 0.3, 0.036), wide: 0.42, spread: 0.36 },
    cup: { ...round(0.62, 0.5, 1, 0.12, 'cup'), high: 0.12, stalk: 0.46 },
    morel: round(0.35, 0.58, 0.42, 0.15, 'pitted'),
    coral: { ...round(0.034, 0.07, 1, 0.075, 'finger'), wide: 0.5, spread: 0.6 },
}

export interface Sprout {
    readonly at: Spot
    /* Along the ground; longer leans further */
    readonly lean: Spot
    readonly shape: Shape
    /* Which of the world's kinds */
    readonly slot: number
    /* Planet radii at full Caps and Cap Size 1 */
    readonly size: number
    /* The slider value it comes up at */
    readonly birth: number
    readonly spin: number
    readonly travel: number
}

export const MOST = 280
export const TALLEST = 0.32
const SPLIT_SIZE = 0.15
// Every kind keeps this distance, so a new kind moves nothing
const GIRTH = 0.55
const GIANTS = 4
// Shares of TALLEST, one per clump
const HEADS = [1, 0.94, 0.88, 0.82, 0.6, 0.55, 0.5, 0.46, 0.5, 0.42, 0.46, 0.4] as const
const LONERS = 12
// Slider travel from a sprout's birth to its full size
const RISE = 0.16
// Of a kind's share nearby
const LUCK = 0.35

const gap = (a: Spot, b: Spot): number => {
    const [x, y, z] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
    return Math.sqrt(x * x + y * y + z * z)
}
const scaled = (a: Spot, by: number): Spot => [a[0] * by, a[1] * by, a[2] * by]
const plus = (a: Spot, b: Spot): Spot => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const dot = (a: Spot, b: Spot): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Spot, b: Spot): Spot => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Spot): Spot => scaled(a, 1 / Math.sqrt(dot(a, a)))
const alongGround = (a: Spot, at: Spot): Spot => plus(a, scaled(at, -dot(a, at)))
/* Never zero, because the shader normalizes it */
const leaning = (lean: Spot, at: Spot): Spot => {
    const along = alongGround(lean, at)
    return dot(along, along) > 1e-4 ? along : scaled(unit(cross(at, Math.abs(at[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0])), 0.01)
}

type Seedling = Omit<Sprout, 'birth' | 'slot' | 'shape'>

/* Each goes to the kind its surroundings have least of; the largest choose first */
const deal = (seed: number, crop: readonly Seedling[], count: number): number[] => {
    const { next } = createRng(deriveSeed(seed, 76))
    const slots: number[] = []
    for (const [i, { at }] of crop.entries()) {
        const near = [0, 0, 0]
        slots.forEach((slot, k) => {
            const apart = gap(at, crop[k]!.at)
            near[slot]! += crop[k]!.size / (apart * apart + 0.06)
        })
        const whole = near[0]! + near[1]! + near[2]!
        // Always MOST_KINDS draws, so a third kind shifts no luck
        const scores = Array.from({ length: MOST_KINDS }, (_, slot) => (whole > 0 ? near[slot]! / whole : 0) + LUCK * next()).slice(0, count)
        slots[i] = scores.indexOf(Math.min(...scores))
    }
    return slots
}

const sow = (seed: number, growth: Growth, kinds: readonly CapKind[]): Sprout[] => {
    const { next } = createRng(deriveSeed(seed, 71))
    const survey = surveyor(groundSeed(seed))
    const inBall = (): Spot => {
        for (;;) {
            const at: Spot = [next() * 2 - 1, next() * 2 - 1, next() * 2 - 1]
            const square = dot(at, at)
            if (square < 1 && square > 0.01) return at
        }
    }
    const sprouts: Seedling[] = []
    const free = (at: Spot, size: number, apart = 0.85): boolean =>
        sprouts.every((near) => gap(at, near.at) >= GIRTH * (size + near.size) * apart)
    const add = (at: Spot, size: number, lean: Spot): void => {
        // `spin` stays under 1 in float32, because sprouts.ts adds the slot
        sprouts.push({ at, lean: leaning(lean, at), size, spin: Math.min(0.9999, next()), travel: survey(at).travel })
    }
    const beside = (head: Spot, size: number, spread: number, step: number, lean: number, apart?: number): void => {
        for (let tries = 0; tries < 10; tries += 1) {
            const at = unit(plus(head, scaled(inBall(), (spread + step * tries) * 1.35)))
            if (!free(at, size, apart)) continue
            add(at, size, plus(scaled(inBall(), 0.22), scaled(plus(at, scaled(head, -1)), lean)))
            break
        }
    }

    const sites = Array.from({ length: growth === 'meadow' ? 700 : 260 }, () => unit(inBall())).map((at) => ({ at, charm: survey(at).charm })).sort((a, b) => b.charm - a.charm)
    /* The best sites at least this far apart */
    const pick = (most: number, apart: number, picked: readonly Spot[] = []): Spot[] => {
        const spots = [...picked]
        for (const { at } of sites) if (spots.length < most && spots.every((spot) => gap(spot, at) > apart)) spots.push(at)
        return spots
    }
    const loner = (among: number, size: number): void => {
        const { at } = sites[Math.floor(next() * sites.length * among)]!
        if (free(at, size)) add(at, size, scaled(inBall(), 0.22))
    }

    if (growth === 'groves') {
        pick(7, 0.8).forEach((head, rank) => {
            const big = TALLEST * (1.05 - 0.04 * rank)
            add(head, big, scaled(inBall(), 0.1))
            const stems = 4 + Math.floor(next() * 4)
            for (let i = 0; i < stems; i += 1) beside(head, big * (0.5 + 0.4 * next()), GIRTH * big * 0.7, 0.02, 1.6, 0.6)
            for (let i = 0; i < 4; i += 1) beside(head, 0.07 + 0.05 * next(), GIRTH * big * 1.3, 0.03, 1.2)
        })
    } else if (growth === 'meadow') {
        for (const head of pick(9, 0.7)) add(head, 0.13 + 0.05 * next(), scaled(inBall(), 0.16))
        for (let i = 0; i < 420; i += 1) loner(1, 0.05 + 0.055 * next() * next())
    } else {
        // Giants go far apart, so a few show from any side
        pick(HEADS.length, 0.62, pick(GIANTS, 1.2)).forEach((head, rank) => {
            const big = TALLEST * HEADS[rank]!
            if (!free(head, big)) return
            const stems = rank < GIANTS ? 1 + Math.floor(next() * 2.7) : 1
            const east = unit(alongGround(inBall(), head))
            const side = cross(head, east)
            add(head, big, scaled(east, stems > 1 ? -0.3 : 0.16))
            if (stems > 1) add(head, big * (0.64 + 0.12 * next()), scaled(plus(east, scaled(side, 0.4)), 0.8))
            if (stems > 2) add(head, big * (0.46 + 0.1 * next()), scaled(plus(scaled(side, -1), scaled(east, 0.3)), 0.9))
            const crowd = (rank < GIANTS ? 6 : 3) + Math.floor(next() * 4)
            for (let i = 0; i < crowd; i += 1) {
                const size = i === 0 ? big * (0.42 + 0.14 * next()) : 0.08 + 0.05 * next() + big * 0.1 * next()
                beside(head, size, GIRTH * big + 0.06, 0.026, 1.2)
            }
        })
        for (let i = 0; i < LONERS; i += 1) loner(0.6, 0.08 + 0.05 * next())
    }
    const ranked = sprouts.sort((a, b) => a.size - b.size).slice(-MOST)
    const slots = deal(seed, [...ranked].reverse(), kinds.length).reverse()
    return ranked.map((sprout, i) => {
        const [rank, slot] = [i / ranked.length, slots[i]!]
        const shape = SHAPES[kinds[slot]!]
        return { ...sprout, slot, shape: shape === PUFFBALL && sprout.size > SPLIT_SIZE ? SPLIT : shape, birth: rank * rank * Math.sqrt(rank) * (1 - RISE) }
    })
}

// The sprouts and the spores ask for the same crop
let last: { readonly key: string, readonly crop: readonly Sprout[] } | null = null

/* The little ones come up first; `grow` in sprouts.ts relies on the order */
export const plant = (seed: number, { growth, kinds }: Pick<Flora, 'growth' | 'kinds'>): readonly Sprout[] => {
    const key = `${seed} ${growth} ${kinds}`
    if (last?.key !== key) last = { key, crop: sow(seed, growth, kinds) }
    return last.crop
}

export const sizeOf = ({ size, birth }: Sprout, { caps, size: scale }: Pick<Flora, 'caps' | 'size'>): number =>
    scale * size * Math.min(1, Math.max(0, caps - birth) / RISE) * (0.72 + 0.28 * caps)
