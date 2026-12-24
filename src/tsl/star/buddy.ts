// km (IAU 2015 nominal)
export const SUN_KM = 695_700
// km (IAU 2012)
const AU = 149_597_870.7

type Shape = 'body' | 'orbit' | 'land'
interface Buddy {
    readonly label: string
    readonly shape: Shape
    // km
    readonly wide: number
    readonly tall: number
}
const round = (label: string, shape: Shape, wide: number): Buddy => ({ label, shape, wide, tall: wide })
/* Links store an id's place, so new ones go at the end */
export const BUDDIES = {
    // Equatorial (IAU 2015 nominal)
    earth: round('Earth', 'body', 2 * 6378.1),
    // Mean (NASA fact sheet)
    jupiter: round('Jupiter', 'body', 2 * 69_911),
    sun: round('The Sun', 'body', 2 * SUN_KM),
    earthOrbit: round("Earth's orbit", 'orbit', 2 * AU),
    // Mean distance (NASA fact sheet)
    marsOrbit: round("Mars's orbit", 'orbit', 2 * 1.52366 * AU),
    // North up, from the coastline in buddyArt.ts
    manhattan: { label: 'Manhattan', shape: 'land', wide: 9.1, tall: 19.7 },
    // 2020 survey height; the slopes are art
    everest: { label: 'Mount Everest', shape: 'land', wide: 14, tall: 8.849 },
} as const satisfies Readonly<Record<string, Buddy>>
export type BuddyId = keyof typeof BUDDIES
export const BUDDY_IDS = Object.keys(BUDDIES) as BuddyId[]

export const SCALE_BUDDY = 'Scale Buddy'

export interface BuddyKnobs {
    readonly on: boolean
    readonly pick: BuddyId | null
    readonly exported: boolean
}
export const NO_BUDDY: BuddyKnobs = { on: false, pick: null, exported: false }
export const sameBuddy = (a: BuddyKnobs, b: BuddyKnobs): boolean => a.on === b.on && a.pick === b.pick && a.exported === b.exported

// Shares of the star's width. At 0.3, a Sun gets Jupiter and not its twin.
const BEST = 0.3
// Janus sits just under it, and a stage sprite at the most Pixels stays under 4,096
const WIDEST = 1.9
// Art pixels
const LEAST = 3
/* `star` in solar radii, `ball` in art pixels */
export const bestBuddy = (star: number, ball: number): BuddyId => {
    const share = (id: BuddyId): number => BUDDIES[id].wide / (2 * SUN_KM * star)
    const miss = (id: BuddyId): number => Math.abs(Math.log(share(id) / BEST))
    const drawn = BUDDY_IDS.filter((id) => share(id) <= WIDEST)
    const seen = drawn.filter((id) => Math.round(share(id) * ball) >= LEAST)
    return (seen.length ? seen : drawn).reduce((best, id) => miss(id) < miss(best) ? id : best)
}

interface Box {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}
/* Art pixels from the star's center, y down */
export interface BuddyPlace extends Box {
    readonly id: BuddyId
    readonly shape: Shape
    // True width, drawn or not
    readonly across: number
    // 'edge' is too wide for the picture
    readonly fit: 'whole' | 'dot' | 'edge'
    readonly line: number
    // `size` is art pixels per font pixel
    readonly label: Box & { readonly text: string, readonly size: number }
}

/* `clear` is half the picture that the star, its glow, and its rings take */
export const placeBuddy = (pick: BuddyId | null, star: number, ball: number, clear: number, pixels: number): BuddyPlace => {
    const id = pick ?? bestBuddy(star, ball)
    const { label: text, shape, wide, tall }: Buddy = BUDDIES[id]
    const share = wide / (2 * SUN_KM * star)
    const across = share * ball
    const fit = share > WIDEST ? 'edge' : Math.round(across) < LEAST ? 'dot' : 'whole'
    const line = Math.max(1, Math.round(pixels / 200))
    const around = shape === 'orbit' && fit === 'whole'
    // Even, so it centers on the star
    const ring = 2 * Math.ceil(across / 2 + 2 * line)
    const [width, height] = around ? [ring, ring] : fit === 'edge' ? [Math.max(6, Math.round(ball * 0.4)), Math.max(12, Math.round(ball))]
        : [Math.max(1, Math.round(across)), Math.max(1, Math.round(across * tall / wide))]
    const x = around ? -ring / 2 : Math.ceil(clear) + Math.max(2, Math.round(pixels * 0.03))
    const y = -Math.round(height / 2)
    const size = Math.max(1, Math.round(pixels / 90))
    // Departure Mono at 11 px, inside a 1 px outline
    const named = { width: text.length * 7 * size, height: 12 * size }
    return {
        id, shape, across, fit, line, x, y, width, height,
        label: { ...named, text, size, x: around ? -Math.round(named.width / 2) : x, y: y + height + size },
    }
}
export const spriteBox = ({ x, y, width, height, label }: BuddyPlace, labeled: boolean): Box => {
    if (!labeled) return { x, y, width, height }
    const left = Math.min(x, label.x)
    return { x: left, y, width: Math.max(x + width, label.x + label.width) - left, height: label.y + label.height - y }
}
/* Half the side of a star-centered square that holds it all */
export const buddyRoom = (place: BuddyPlace, labeled: boolean): number => {
    const { x, y, width, height } = spriteBox(place, labeled)
    return Math.max(-x, x + width, -y, y + height)
}
