import { CORE, alongOf, cross, ease, mix, type Eruption, type Point, type Site } from './growth'

/* Star radii, in the frame that turns with the star */
export interface Rope {
    // x, y, z, half-width, and heat per knot. Every rope shares this array, so copy what you keep.
    readonly knots: Float32Array
    readonly count: number
    // Unit direction of its ground
    readonly root: Point
    readonly salt: number
    // Below 0.5 is a dark ribbon on the disc, 1 an eruption's bright plasma
    readonly glow: number
    // 0 is solid, 1 is nearly gone
    readonly tear: number
    // Lit even head-on, where a burst replaces the other arcs
    readonly steady?: boolean
}
export type Emit = (rope: Rope) => void

export const KNOT = 5
const MOST_KNOTS = 33
const TURN = 2 * Math.PI

/* Unit directions; setKnot's x and y run along `along` and `across` in star radii */
interface Ground { readonly at: Point, readonly along: Point, readonly across: Point, readonly squash: number }

const groundAt = (at: Point, along: Point, squash: number): Ground => ({ at, along, across: cross(at, along), squash })

const knots = new Float32Array(MOST_KNOTS * KNOT)
const setKnot = (i: number, ground: Ground, x: number, y: number, up: number, half: number, heat: number): void => {
    const { at, along, across, squash } = ground
    let px = at[0] + along[0] * x + across[0] * y
    let py = at[1] + along[1] * x + across[1] * y
    let pz = at[2] + along[2] * x + across[2] * y
    const long = 1 / Math.sqrt(px * px + py * py + pz * pz)
    px *= long; py *= long; pz *= long
    const steep = py / squash
    const tall = up / Math.sqrt(px * px + steep * steep + pz * pz)
    const k = i * KNOT
    knots[k] = px * (1 + tall)
    knots[k + 1] = py * (squash + tall / squash)
    knots[k + 2] = pz * (1 + tall)
    knots[k + 3] = half
    knots[k + 4] = heat
}

export const drawRibbon = (site: Site, squash: number, emit: Emit): void => {
    const { rolls, salt } = site
    const ground = groundAt(site.at, alongOf(site.at, site.heading), squash)
    const long = Math.min(1.1, site.half * (site.kind === 'flame' ? 1.9 : 2.3))
    const thick = Math.min(0.045, 0.085 * site.half + 0.013)
    const pieces = 18
    const spine = (t: number): number =>
        site.half * (0.3 * Math.sin(t * 4.4 + rolls[1]! * TURN) + 0.12 * Math.sin(t * 10 + rolls[2]! * TURN))
    for (let i = 0; i <= pieces; i += 1) {
        const t = i / pieces
        const body = Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * t)), 0.55) * (0.85 + 0.3 * Math.sin(t * 7 + rolls[3]! * TURN))
        setKnot(i, ground, (t - 0.5) * long, spine(t), 0.004, thick * body, 1)
    }
    emit({ knots, root: ground.at, count: pieces + 1, salt, glow: 0, tear: 0 })
    const barbs = site.kind === 'flame' ? 1 : 3
    for (let i = 0; i < barbs; i += 1) {
        const t = (i + 0.7) / (barbs + 0.4) + (rolls[4 + (i % 4)]! - 0.5) * 0.1
        const side = i % 2 === 0 ? 1 : -1
        const far = site.half * (0.17 + 0.16 * rolls[7 - (i % 4)]!)
        for (let j = 0; j <= 3; j += 1) {
            const s = j / 3
            setKnot(j, ground, (t - 0.5) * long + far * 0.75 * s, spine(t) + side * far * 0.7 * s, 0.004, thick * (0.75 - 0.6 * s), 0.95 - 0.3 * s)
        }
        emit({ knots, root: ground.at, count: 4, salt: salt + i, glow: 0, tear: 0 })
    }
}

interface Arch {
    readonly span: number
    readonly height: number
    readonly half: number
    // Sideways per unit of height
    readonly lean: number
    readonly skew: number
    readonly bend: number
    readonly heat: number
    readonly ripple: number
    // 0–1: how far the crown has opened
    readonly open?: number
}

/* An arch's per-knot constants, for unit spans, heights, and widths */
interface Cut { readonly pieces: number, readonly knots: readonly { x: number, skew: number, up: number, sin3: number, cos3: number, bend: number, half: number, heat: number, out: number }[] }
const cutOf = (cut: number, pieces: number): Cut => ({
    pieces,
    knots: Array.from({ length: pieces + 1 }, (_, i) => {
        const angle = Math.PI * mix(cut, 1 - cut, i / pieces)
        const s = Math.max(0, Math.sin(angle))
        const ends = cut > 0 ? Math.min(1, i / 6, (pieces - i) / 6) : 1
        return {
            x: Math.cos(angle) * 0.5 * (0.78 + 0.42 * s), skew: 0.45 * s * s,
            up: Math.pow(s, 0.82), sin3: 0.07 * Math.sin(3 * angle) * s, cos3: 0.07 * Math.cos(3 * angle) * s, bend: 0.2 * Math.sin(2 * angle),
            half: (0.8 + 0.3 * s + 0.3 * Math.pow(1 - s, 4)) * (0.3 + 0.7 * ends), heat: 0.5 + 0.5 * ends, out: Math.abs((2 * i) / pieces - 1),
        }
    }),
})
const WHOLE = cutOf(0, 28)
const CROWN = cutOf(0.36, 28)
const SMALL = cutOf(0, 20)

const drawArch = (ground: Ground, a: Arch, { pieces, knots: cuts }: Cut, salt: number, tear: number, steady: boolean, emit: Emit): void => {
    const { span, height, open = 0 } = a
    const [c, s] = [Math.cos(a.ripple), Math.sin(a.ripple)]
    for (let i = 0; i <= pieces; i += 1) {
        const at = cuts[i]!
        const up = height * (at.up + at.sin3 * c + at.cos3 * s)
        const taper = open > 0 ? ease(0, 0.4, at.out + 0.4 - 1.4 * open) : 1
        const kept = taper < 0.12 ? 0 : taper
        // Cold before it goes, because a lit rope draws at least a pixel wide
        const lit = kept === 1 ? 1 : Math.pow(kept, 0.12) * ease(0.12, 0.4, kept)
        setKnot(i, ground, a.skew * height * at.skew - at.x * span, a.lean * up + a.bend * span * at.bend, up,
            a.half * at.half * kept, a.heat * at.heat * lit)
    }
    emit({ knots, root: ground.at, count: pieces + 1, salt, glow: 1, tear, steady })
}

export const leapOf = (clock: number): number => ease(0.24, 0.9, clock)

export const drawEruption = (e: Eruption, clock: number, squash: number, emit: Emit, fade = 0): void => {
    const ground = groundAt(e.at, e.along, squash)
    const lit = ease(0, 0.42, clock)
    const leap = leapOf(clock)
    const rise = 0.17 * ease(0, 0.3, clock) + 0.83 * leap
    const spent = ease(0.5, 0.98, clock)
    const gone = Math.max(ease(0.77, 0.92, clock), fade)
    const left = 1 - fade
    const parts = [
        { lean: 0, less: 1, wide: 1.25, thick: 0.52, hot: 0.95 },
        { lean: 0.05, less: 0.5, wide: 0.7, thick: 0.95, hot: 1.3 },
        { lean: -1, less: 0.8, wide: 0.9, thick: 0.4, hot: 0.7 },
        { lean: 1, less: 0.74, wide: 0.85, thick: 0.4, hot: 0.7 },
    ]
    parts.forEach(({ lean, less, wide, thick, hot }, i) => {
        const core = i === CORE
        const roll = e.rolls[i]!
        const cool = core ? 1 - ease(0.5, 0.88, gone) : 1
        if (cool === 0) return
        drawArch(ground, {
            span: e.top * (0.17 + 0.62 * rise) * wide * roll.wide,
            height: e.top * rise * (1 - 0.3 * fade) * mix(core ? less : 0.9, less, leap),
            half: Math.min(e.top * 0.085 * thick * (0.5 + 0.5 * lit) * (1 + 0.25 * leap - 0.4 * spent) * (core ? 1 - gone : 1), e.top * rise * (core ? 0.16 : 0.2)),
            lean: (lean + roll.lean) * (0.2 + 0.4 * leap),
            skew: roll.skew,
            bend: roll.bend,
            heat: mix(0.4, 1, lit) * ease(0, 0.12, clock) * hot * (1 - 0.25 * spent) * cool * (i > 1 ? ease(0.42, 0.58, clock) : 1),
            ripple: roll.ripple + clock * 6,
            open: core ? 0 : Math.max(fade, ease(i === 0 ? 0.58 : 0.52, i === 0 ? 0.92 : 0.8, clock + roll.late)),
        }, core ? CROWN : WHOLE, e.salt + i * 13, 0.04 + 0.5 * spent, false, emit)
    })
    const flare = ease(0.24, 0.42, clock) * (1 - ease(0.55, 0.82, clock)) * left
    if (flare > 0.01) {
        for (const side of [-1, 1]) {
            const pieces = 10
            for (let i = 0; i <= pieces; i += 1) {
                const t = i / pieces
                const apart = e.top * (0.05 + 0.13 * ease(0.26, 0.8, clock)) * (1 + 0.5 * Math.sin(t * 5 + side + e.salt) - 1.6 * (t - 0.5) * (t - 0.5))
                setKnot(i, ground, (t - 0.5) * e.top * 0.34, side * apart, 0.006, e.top * 0.03 * Math.sin(Math.PI * (0.05 + 0.9 * t)) * (0.4 + 0.6 * flare), 0.95 * flare)
            }
            emit({ knots, root: ground.at, count: pieces + 1, salt: e.salt + 70 + side, glow: 1, tear: 0.5 * (1 - flare) })
        }
    }
    const scar = ease(0.4, 0.56, clock) * (1 - ease(0.88, 1, clock)) * left
    if (scar > 0.12) {
        const pieces = 12
        for (let i = 0; i <= pieces; i += 1) {
            const t = i / pieces
            setKnot(i, ground, (t - 0.5) * e.top * 0.42 * (0.4 + 0.6 * scar), e.top * 0.07 * Math.sin(t * 7 + e.salt), 0.002, e.top * 0.075 * scar * (0.7 + 0.5 * Math.sin(t * 11 + e.salt)) * Math.sin(Math.PI * (0.08 + 0.84 * t)), ease(0.12, 0.4, scar))
        }
        emit({ knots, root: ground.at, count: pieces + 1, salt: e.salt + 60, glow: 0.25, tear: 0 })
    }
    const row = groundAt(e.at, e.askew, squash)
    for (let i = 0; i < 3; i += 1) {
        const grown = ease(0.46 + i * 0.05, 0.64 + i * 0.05, clock)
        const cool = ease(0.68, 0.98, clock)
        const stands = 1 - Math.max(fade, ease(0.84, 1, clock))
        if (grown * stands <= 0.01) continue
        // The strands share their feet, because rings inside rings look like a coil
        drawArch(row, {
            span: e.top * (0.46 - 0.05 * i), height: e.top * (0.36 - 0.1 * i) * grown * stands, half: e.top * 0.032 * (0.4 + 0.6 * stands),
            lean: (i - 1) * 0.12, skew: 0.24 * (i % 2) - 0.12, bend: 0,
            heat: (0.95 - 0.25 * cool) * grown * ease(0, 0.3, stands), ripple: i * 2,
        }, SMALL, e.salt + 90 + i, 0.2 * cool, true, emit)
    }
}
