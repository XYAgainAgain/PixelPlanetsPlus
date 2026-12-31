import { clamp } from './color'
import { createSprite, outline, setCell, type Sprite } from './pixelArt'

export interface StarKnobLook {
    readonly at: number
    readonly value: number
    /* Packed, in the wearer's palette order */
    readonly colors: readonly number[]
    /* Four colors from night to day, for the body inside a Disk that isn't a star */
    readonly body?: readonly number[]
}
export type StarPainter = (look: StarKnobLook) => Sprite

export const STRIP_FRAMES = 24

export const SIZE = 18
export const BIG = 22
// Cells; at 7.6 the disc has a two-cell nub on each side
export const RADIUS = 7.8
export const INK = 0x070912
export const TAU = Math.PI * 2

export const smoothAt = (at: number): number => Math.round(clamp(at, 0, 1) * 360) / 360

interface Cell {
    readonly x: number
    readonly y: number
    // From (cx, cy), in cells
    readonly dx: number
    readonly dy: number
    readonly dist: number
}
/* Skips the border; null leaves a cell alone */
export const paintCells = (sprite: Sprite, shade: (cell: Cell) => number | null, cx = sprite.width / 2, cy = sprite.height / 2): Sprite => {
    for (let y = 1; y < sprite.height - 1; y++) {
        for (let x = 1; x < sprite.width - 1; x++) {
            const [dx, dy] = [x + 0.5 - cx, y + 0.5 - cy]
            const color = shade({ x, y, dx, dy, dist: Math.hypot(dx, dy) })
            if (color !== null) setCell(sprite, x, y, color)
        }
    }
    return sprite
}

export const buildStrip = (size: number, paintFrame: (phase: number) => Sprite): Sprite => {
    const strip = createSprite(size * STRIP_FRAMES, size)
    for (let frame = 0; frame < STRIP_FRAMES; frame++) {
        const piece = paintFrame(frame / STRIP_FRAMES)
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const color = piece.cells[y * size + x]
                if (color !== undefined && color >= 0) setCell(strip, frame * size + x, y, color)
            }
        }
    }
    return strip
}

export const band = (stops: readonly number[], level: number, dither: number): number => {
    const scaled = clamp(level, 0, 1) * (stops.length - 1)
    const base = Math.floor(scaled)
    return stops[base + (scaled - base > dither ? 1 : 0)]
}

export const putInner = (sprite: Sprite, x: number, y: number, color: number): void => {
    if (x >= 1 && y >= 1 && x < sprite.width - 1 && y < sprite.height - 1) setCell(sprite, Math.floor(x), Math.floor(y), color)
}

interface Scene<P> {
    readonly sprite: Sprite
    readonly p: P
    /* The slider through the knob's step: 0–1 unless the step is whole */
    readonly t: number
    /* 0–1 along a strip */
    readonly phase: number
}
export type Draw<P> = (scene: Scene<P>) => void

type Step = (look: StarKnobLook) => number
export const whole = (min: number, max: number): Step => ({ value }) => clamp(Math.round(value), min, max)
export const sixteenths = (from: number): Step => ({ at }) => Math.round(clamp((at - from) / (1 - from), 0, 1) * 16) / 16

interface Knob<P> {
    readonly draw: Draw<P>
    /* All that a drawing learns about the slider, and so its key in starKnobPicture */
    readonly step?: Step
    /* 21 where one row or column has to run through the middle */
    readonly size?: number
    readonly strip?: boolean
}

/* A StarWear's `knobs`. `stripRate` gives loops per STRIP_TIME in slider.ts, and is only asked about strips. */
export const createKnobSet = <P>(paletteOf: (colors: readonly number[]) => P, knobs: Readonly<Record<string, Knob<P>>>, stripRate: (name: string, value: number) => number = () => 1) => {
    const stepOf = ({ step }: Knob<P>, look: StarKnobLook): number => step ? step(look) : smoothAt(look.at)
    const painterOf = (knob: Knob<P>): StarPainter => (look) => {
        const { draw, size = BIG, strip } = knob
        const [p, t] = [paletteOf(look.colors), stepOf(knob, look)]
        const paintFrame = (phase: number): Sprite => {
            const sprite = createSprite(size)
            draw({ sprite, p, t, phase })
            return outline(sprite, INK)
        }
        return strip ? buildStrip(size, paintFrame) : paintFrame(0)
    }
    const STAR_KNOBS: Readonly<Record<string, StarPainter>> = Object.fromEntries(Object.entries(knobs).map(([name, knob]) => [name, painterOf(knob)]))
    const STRIPS: ReadonlySet<string> = new Set(Object.keys(knobs).filter((name) => knobs[name]!.strip))
    const starKnobPicture = (name: string, look: StarKnobLook): string => `${stepOf(knobs[name]!, look)}|${look.colors.join()}`
    return { STAR_KNOBS, STRIPS, stripRate, starKnobPicture }
}
