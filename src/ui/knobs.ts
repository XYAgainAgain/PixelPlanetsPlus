import { clamp, fromHsv, mix, tint } from './color'
import { bayer, createSprite, fbm, isEvenCell, outline, paintDisc, setCell, type DiscCell, type Sprite } from './pixelArt'

export interface KnobLook {
    /* 0–1 along the slider */
    readonly at: number
    readonly value: number
    readonly light: number
    /* Picks one of three worlds, so each light's sliders differ */
    readonly variant: number
    readonly seeded: boolean
}

type Painter = (look: KnobLook) => Sprite

// Cells; ui.css shows each at 2 CSS px
const SIZE = 18
const RADIUS = 7.8
const RINGED_SIZE = 22

export const GAS_FRAMES = 24

const INK = 0x070912
const WHITE = 0xffffff
const TAU = Math.PI * 2

const wrap = (turns: number): number => (turns % 1 + 1) % 1
const isDark = ({ lit, column, row }: DiscCell): boolean => lit < (isEvenCell(column, row) ? 0.34 : 0.24)

const planet = (shade: (cell: DiscCell) => number | null): Sprite => outline(paintDisc(createSprite(SIZE), RADIUS, shade), INK)

// Centered on cell 9, so a one-cell star sits in the middle
const starGlobe = (shade: (cell: DiscCell) => number): Sprite => outline(paintDisc(createSprite(SIZE), 7.4, shade, 0, 9.5), INK)

const MOON = [0xf2f5ff, 0xc7d0eb, 0x7e8cb5, 0x3e486b] as const
const CRATERS = [[-0.34, -0.24, 0.26], [0.31, 0.25, 0.29], [-0.16, 0.43, 0.17], [0.38, -0.32, 0.18]] as const

// Each grid divides the 36 px knob evenly; Pixels climbs them on a log scale
const MOON_GRIDS = [2, 3, 4, 6, 9, 12, 18, 36, 72, 144] as const
const moonGrid = (pixels: number): number => {
    const climb = Math.log(Math.max(12, pixels) / 12) / Math.log(2048 / 12)
    return MOON_GRIDS[Math.min(MOON_GRIDS.length - 1, Math.round(climb * (MOON_GRIDS.length - 1)))]!
}

const moon: Painter = ({ value }) => {
    const size = moonGrid(value)
    const smooth = size === 144
    // Under 9 cells an outline would eat the planet
    const edge = smooth ? 5 : size === 72 ? 2 : size < 9 ? 0 : 1
    const sprite = paintDisc(createSprite(size), size / 2 - edge - (edge ? 0.2 : 0), ({ column, row, x, y, lit }) => {
        const crater = CRATERS.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) < r * 0.8)
        if (smooth) {
            const shade = clamp(lit, 0, 1)
            const ground = shade > 0.5 ? mix(MOON[1], WHITE, (shade - 0.5) * 2) : mix(MOON[3], MOON[1], shade * 2)
            return crater ? mix(ground, MOON[3], 0.3) : ground
        }
        const grain = size === 36 ? (bayer(column, row) - 0.5) * 0.14 : 0
        const band = lit + grain > 0.62 ? 0 : lit + grain > 0.36 ? 1 : lit + grain > 0.14 ? 2 : 3
        return MOON[Math.min(3, crater ? band + 1 : band) as 0 | 1 | 2 | 3]
    })
    for (let ring = 0; ring < edge; ring++) outline(sprite, INK)
    return sprite
}

const GAS_DAY = [0xffe4b5, 0xf2a65a, 0xd97248, 0xf5c27a, 0xb54d3c, 0xffd699]
const GAS_NIGHT = [0x947252, 0x7d4d32, 0x612d25, 0x7a583b, 0x4d1e21, 0x8a6443]

/* One turn's frames, side by side */
const gas: Painter = () => {
    const strip = createSprite(SIZE * GAS_FRAMES, SIZE)
    for (let frame = 0; frame < GAS_FRAMES; frame++) {
        paintDisc(strip, RADIUS, (cell) => {
            const longitude = wrap(cell.u * 0.5 + 1.5 - frame / GAS_FRAMES)
            const wave = Math.sin(longitude * TAU * 2 + cell.v * 3) * 0.08
            const band = Math.floor(clamp((cell.v + 1) * 0.5 + wave, 0, 0.999) * GAS_DAY.length)
            const oval = (at: number, v: number, width: number, height: number): boolean =>
                (longitude - at) ** 2 / width + (cell.v - v) ** 2 / height < 1
            const dark = isDark(cell)
            if (oval(0.5, 0.24, 0.016, 0.032)) return dark ? 0x7a2222 : 0xff6b4a
            if (oval(0.14, -0.34, 0.008, 0.014)) return dark ? 0xa8967c : 0xfff5de
            const color = (dark ? GAS_NIGHT : GAS_DAY)[band] ?? INK
            return cell.lit > 0.72 ? mix(color, WHITE, 0.25) : color
        }, frame * SIZE)
    }
    return outline(strip, INK)
}

interface RingedWorld {
    /* Degrees, clockwise */
    readonly turn: number
    /* Ring height over width; negative puts the upper half in front */
    readonly squash: number
    readonly body: readonly [number, number]
    readonly night: number
    readonly ring: readonly [number, number, number]
    /* Turns around the body, then color */
    readonly meridian?: readonly [number, number]
}

const ringed = ({ turn, squash, body, night, ring, meridian }: RingedWorld): Sprite => {
    const sprite = createSprite(RINGED_SIZE)
    const center = RINGED_SIZE / 2
    const cos = Math.cos(turn * Math.PI / 180)
    const sin = Math.sin(turn * Math.PI / 180)
    // Under this the ring falls between cells and breaks up
    const height = Math.max(Math.abs(squash), 0.07)
    const paintRing = (front: boolean): void => {
        for (let row = 0; row < RINGED_SIZE; row++) {
            for (let column = 0; column < RINGED_SIZE; column++) {
                const dx = column + 0.5 - center
                const dy = row + 0.5 - center
                const along = dx * cos + dy * sin
                const across = dy * cos - dx * sin
                const distance = Math.hypot(along, across / height)
                if (distance < 6.7 || distance > 10 || (across >= 0) !== (front === squash >= 0)) continue
                setCell(sprite, column, row, distance > 8 && distance < 8.8 ? ring[2] : along < 3 ? ring[0] : ring[1])
            }
        }
    }
    paintRing(false)
    paintDisc(sprite, 5.2, (cell) => {
        const band = Math.floor((cell.y * cos - cell.x * sin + 1) * 2.5)
        const onMeridian = meridian && Math.abs(wrap(cell.u * 0.5 + 1.5 - meridian[0]) - 0.5) < 0.09
        const base = onMeridian ? meridian[1] : band % 2 === 0 ? body[0] : body[1]
        return isDark(cell) ? mix(base, night, 0.62) : cell.lit > 0.65 ? mix(base, WHITE, 0.3) : base
    })
    paintRing(true)
    return outline(sprite, INK)
}

const tilt: Painter = ({ at }) => ringed({
    turn: at * 360, squash: 0.32, body: [0xe8925a, 0xc4643f], night: 0x2c1e38, ring: [0xffe099, 0xc9945b, 0x9e7454],
})

const ringRoll: Painter = ({ at }) => ringed({
    turn: at * 360, squash: 0.5, body: [0x6fd3c7, 0x3f9fb5], night: 0x14233f, ring: [0xffb3c7, 0xd1708f, 0x8c4a6b],
})

const ringPitch: Painter = ({ at }) => ringed({
    turn: 0, squash: Math.sin((at - 0.5) * Math.PI), body: [0xb79bff, 0x8a6fe0], night: 0x21174a, ring: [0xe6f0ff, 0xa9bde0, 0x6d7fa8],
})

const tip: Painter = ({ value }) => ringed({
    turn: 0, squash: Math.sin(value * Math.PI / 180), body: [0x8fd694, 0x4fa86b], night: 0x173a33, ring: [0xfff0b3, 0xe0b45c, 0xa67c3d],
})

const pivot: Painter = ({ at }) => ringed({
    turn: 0, squash: 0.32, body: [0x7fb8ff, 0x4d7fe0], night: 0x182a5c, ring: [0xffd1a6, 0xe08f5c, 0xa65a3d], meridian: [at, 0xfff3c4],
})

const islands: Painter = ({ at }) => {
    const frequency = 3.2 / 3 ** (at * 2 - 1)
    return planet((cell) => {
        const height = fbm(cell.u * frequency + 4.2, cell.v * frequency + 1.9, 3, 17)
        const dark = isDark(cell)
        if (height > 0.65) return dark ? 0x25614a : 0x7ae582
        if (height > 0.53) return dark ? 0x1c4d3e : 0x3fb975
        if (height > 0.48) return dark ? 0x7d6e4e : 0xf2d388
        return dark ? 0x183061 : cell.lit > 0.65 ? 0x55b7ff : 0x2f7be0
    })
}

const lavaDetail = (at: number): number => Math.round(at * 5)

const lava: Painter = ({ at }) => {
    const detail = lavaDetail(at)
    return planet(({ u, v, lit }) => {
        const crack = (frequency: number, shift: number, octaves: number, seed: number): number =>
            1 - Math.abs(fbm(u * frequency + shift, v * frequency + shift, octaves, seed) * 2 - 1)
        const fine = detail > 2 ? crack(4.5, 5.2, detail - 2, 91) * (0.52 + detail * 0.08) : 0
        const heat = Math.max(crack(2.1, 4.4, detail + 1, 41), fine)
        if (heat > 0.94) return 0xfff275
        if (heat > 0.88) return 0xff8c2b
        if (heat > 0.81) return 0xd93829
        return lit > 0.55 ? 0x594a59 : lit > 0.28 ? 0x3a2e3d : 0x211926
    })
}

const clouds: Painter = ({ at, seeded }) => {
    const sprite = planet((cell) => {
        const dark = isDark(cell)
        const cloudy = at > 0.98 || at > 0.02 && fbm(cell.u * 2.4 + 1.4, cell.v * 2.4 + 6.3, 3, 29) > 0.8 - at * 0.6
        if (cloudy) return dark ? 0x9db0d4 : cell.lit > 0.58 ? WHITE : 0xdce8ff
        const ice = fbm(cell.u * 3 + 7.1, cell.v * 3 + 1.2, 2, 7) > 0.52
        return dark ? ice ? 0x345d8c : 0x203c66 : ice ? 0x9ae8ff : 0x4fb6e6
    })
    if (seeded) {
        for (const [x, y] of [[16, 0], [15, 1], [17, 1], [16, 2]] as const) setCell(sprite, x, y, 0xffe08a)
        setCell(sprite, 16, 1, WHITE)
    }
    return sprite
}

// Cap column and row, half width, and where on the slider it comes up
const TOADSTOOLS = [[7, 13, 1, 0], [6, 4, 1, 0.14], [9, 9, 1, 0.3], [13, 11, 2, 0.48], [4, 8, 2, 0.66], [11, 4, 2, 0.84]] as const

const veined = (width: number): Sprite => planet((cell) => {
    const dark = isDark(cell)
    const vein = Math.abs(fbm(cell.u * 2 + 3.1, cell.v * 2 + 5.4, 2, 23) * 2 - 1) < width
    return vein ? dark ? 0x7ef0c0 : 0xd8f7dc : dark ? 0x2a1f4d : cell.lit > 0.6 ? 0x9468c9 : 0x7250ad
})
const mycelia: Painter = ({ at }) => veined(0.03 + 0.17 * at)

const spores: Painter = ({ at }) => {
    const sprite = veined(0.03)
    const puff = 2 + 4.5 * at
    for (let row = 0; row < SIZE; row += 1) for (let column = 0; column < SIZE; column += 1) {
        const away = Math.hypot(column - 9, row - 6) / puff
        if (away < 0.35 + 0.65 * bayer(column, row)) setCell(sprite, column, row, away < 0.4 ? WHITE : 0x7ef0c0)
    }
    for (let row = 12; row <= 14; row += 1) setCell(sprite, 9, row, 0xffe9c4)
    for (let column = 6; column <= 12; column += 1) setCell(sprite, column, 11, column === 12 ? 0xb3283f : 0xf0525a)
    return sprite
}

const caps: Painter = ({ at }) => {
    const sprite = veined(0.07)
    for (const [x, y, wide, birth] of TOADSTOOLS) {
        if (at <= birth) continue
        for (let row = 1; row <= wide + 1; row += 1) setCell(sprite, x, y + row, 0xffe9c4)
        for (let column = -wide; column <= wide; column += 1) setCell(sprite, x + column, y, column === wide ? 0xb3283f : 0xf0525a)
        for (let column = 1 - wide; column < wide; column += 1) setCell(sprite, x + column, y - 1, column === 0 ? WHITE : 0xf0525a)
    }
    return sprite
}

const capSize: Painter = ({ at }) => {
    const sprite = veined(0.07)
    const wide = 1 + Math.round(3 * at)
    for (let row = 1; row <= wide + 1; row += 1) for (let column = 0; column <= wide >> 2; column += 1) setCell(sprite, 8 + column, 9 + row, 0xffe9c4)
    for (let up = 0; up < wide; up += 1) for (let column = up - wide; column <= wide - up; column += 1) setCell(sprite, 8 + column, 9 - up, column === wide - up ? 0xb3283f : up > 0 && column === 0 ? WHITE : 0xf0525a)
    return sprite
}

type Ramp = readonly [number, number, number, number]
const WORLDS_BY_LIGHT: readonly [Ramp, Ramp, Ramp] = [
    [0xe8f6ff, 0x8bc8f0, 0x3f6899, 0x1c2b4a],
    [0xffecc7, 0xe6a565, 0x8f5538, 0x3d2224],
    [0xf3e6ff, 0xb993eb, 0x634894, 0x271c45],
]
const FOCUS_WORLDS: readonly [Ramp, Ramp, Ramp] = [
    [0xf4e8ff, 0x9c8ce0, 0x4d4185, 0x1d1738],
    [0xd6fff4, 0x66c9b8, 0x2d6e73, 0x132d38],
    [0xffe8d6, 0xe08e6d, 0x7d443d, 0x2e1821],
]

const lampLit = (worlds: readonly [Ramp, Ramp, Ramp], { light, variant }: KnobLook, level: number): number => {
    const ramp = worlds[variant % 3 as 0 | 1 | 2]
    if (level > 1.28) return mix(light, WHITE, 0.65)
    if (level > 0.75) return tint(ramp[0], light, 0.55)
    if (level > 0.46) return tint(ramp[1], light, 0.45)
    if (level > 0.2) return tint(ramp[2], light, 0.25)
    return ramp[3]
}

const intensity: Painter = (look) => {
    // The default of 1 sits a third of the way along
    const power = 2.4 * look.at ** 0.7
    const sprite = planet(({ column, row, x, y }) =>
        lampLit(WORLDS_BY_LIGHT, look, clamp(1 - Math.hypot(x + 0.52, y + 0.45) * 0.75, 0, 1) * power + (isEvenCell(column, row) ? 0.05 : -0.05)))
    if (power > 1.7) {
        setCell(sprite, 1, 1, look.light)
        setCell(sprite, 2, 1, WHITE)
        setCell(sprite, 1, 2, WHITE)
    }
    if (power > 2.1) {
        setCell(sprite, 16, 2, look.light)
        setCell(sprite, 16, 15, look.light)
    }
    return sprite
}

const focus: Painter = (look) => planet(({ column, row, x, y }) => {
    const level = 0.54 - x * 0.62 - y * 0.25
    const spread = 0.04 + look.at * 0.96
    return lampLit(FOCUS_WORLDS, look, 0.48 + (level - 0.48) / spread * 0.8 + (bayer(column, row) - 0.5) * look.at * 0.5)
})

const falloff: Painter = (look) => planet(({ column, row, x, y }) =>
    lampLit(WORLDS_BY_LIGHT, look, clamp(1 - Math.hypot(x + 0.52, y + 0.45) * 0.75, 0, 1) * (1.3 - look.at * 0.8) + (isEvenCell(column, row) ? 0.05 : -0.05)))

const drama: Painter = ({ at }) => planet(({ column, row, x, y }) => {
    const grain = (bayer(column, row) - 0.5) * 0.16
    const warm = clamp(1.25 - Math.hypot(x + 0.75, y + 0.3) + grain, 0, 1)
    const cool = clamp(1.25 - Math.hypot(x - 0.75, y + 0.3) + grain, 0, 1)
    const overlap = Math.min(warm, cool)
    if (overlap > 0.46 - at * 0.28) return mix(0xd98fc0, WHITE, at)
    if (Math.max(warm, cool) < 0.3) return 0x1d1733
    return warm > cool ? warm > 0.62 ? 0xff9d5c : 0xa8523f : cool > 0.62 ? 0x6fa8ff : 0x3d5399
})

const highlight: Painter = ({ at }) => planet((cell) => {
    const base = isDark(cell) ? 0x5c1f3d : cell.lit > 0.5 ? 0xd9547f : 0xa83a63
    const gloss = 1 - Math.hypot(cell.x + 0.36, cell.y + 0.36) / (0.16 + at * 0.62)
    if (gloss > 0.45) return mix(base, WHITE, 0.35 + at * 0.65)
    return gloss > 0 && isEvenCell(cell.column, cell.row) ? mix(base, 0xffd6e4, 0.3 + at * 0.5) : base
})

const tintStrength: Painter = ({ at }) => planet((cell) => {
    const grey = isDark(cell) ? 0x4a4d5c : cell.lit > 0.55 ? 0xe4e6ee : 0xa6a9b8
    const warm = cell.x + cell.y + (isEvenCell(cell.column, cell.row) ? 0.18 : -0.18) < 0
    return tint(grey, warm ? 0xff9a3c : 0x2f8dff, at)
})

type Vector = readonly [number, number, number]
type Axis = 'roll' | 'pitch' | 'yaw'

const turnVector = ([x, y, z]: Vector, axis: Axis, angle: number): Vector => {
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    if (axis === 'roll') return [x * cos + y * sin, y * cos - x * sin, z]
    if (axis === 'pitch') return [x, y * cos - z * sin, z * cos + y * sin]
    return [x * cos - z * sin, y, z * cos + x * sin]
}

const ROCK_CRATERS: readonly Vector[] = [[0.1, -0.3, 0.95], [-0.75, 0.35, 0.55], [0.65, 0.6, -0.45], [-0.2, -0.75, -0.6], [0.9, -0.2, 0.3]]

const rock = (axis: Axis, ramp: Ramp): Painter => ({ at }) => planet((cell) => {
    for (let z = 1; z > -1; z -= 0.06) {
        const turned = turnVector([cell.x, cell.y, z], axis, at * TAU)
        const x = turned[0]
        const y = turned[1] / 0.84
        const depth = turned[2] / 0.74
        const length = Math.hypot(x, y, depth) || 1
        if (length > 0.93 + Math.sin(x * 5 + 1) * 0.07 + Math.cos(y * 4 - depth * 3) * 0.09) continue
        const crater = ROCK_CRATERS.some(([cx, cy, cz]) => (x * cx + y * cy + depth * cz) / length > 0.91)
        const lit = (z * 0.75 - cell.x * 0.55 - cell.y * 0.55) / Math.hypot(cell.x, cell.y, z)
        const band = lit > 0.72 ? 0 : lit > 0.4 ? 1 : lit > 0.05 ? 2 : 3
        return ramp[Math.min(3, crater ? band + 1 : band) as 0 | 1 | 2 | 3]
    }
    return null
})

const SLATE: Ramp = [0xc3cbdc, 0x8f98ad, 0x5f687d, 0x343a4a]
const RUST: Ramp = [0xf0bf94, 0xc08059, 0x84503f, 0x47292a]
const MOSS: Ramp = [0xcfe8b8, 0x8fb583, 0x587a5e, 0x2a4039]

const hue: Painter = ({ at }) => {
    const degrees = at * 360
    const shade = (shift: number, s: number, v: number): number => fromHsv({ h: (degrees + shift + 360) % 360, s, v })
    const bright = shade(14, 0.35, 1)
    const middle = shade(0, 0.85, 0.95)
    const band = shade(-14, 0.85, 0.72)
    const night = shade(-26, 0.8, 0.36)
    return planet(({ column, row, u, v, lit }) => {
        const level = lit + (isEvenCell(column, row) ? 0.05 : -0.05)
        const swirl = Math.sin(v * 5 + u * 2.4) > 0.25
        if (level > 0.76) return bright
        if (level > 0.48) return swirl ? bright : middle
        return level > 0.24 ? swirl ? middle : band : night
    })
}

const orbit: Painter = ({ at }) => {
    const sprite = paintDisc(createSprite(RINGED_SIZE), 5.6, (cell) => {
        const land = fbm(cell.u * 2.2 + at * 3.6 + 2.1, cell.v * 2.2 + 1.5, 2, 19) > 0.52
        return isDark(cell) ? land ? 0x235e4a : 0x1b3569 : land ? 0x7ae582 : 0x4ea8f5
    })
    const angle = at * TAU - Math.PI / 2
    const x = Math.round(10.5 + Math.cos(angle) * 8.5)
    const y = Math.round(10.5 + Math.sin(angle) * 8.5)
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) setCell(sprite, x + dx, y + dy, 0xf6c453)
    setCell(sprite, x, y, 0xfff6cc)
    return outline(sprite, INK)
}

const globe: Painter = ({ at }) => planet((cell) => {
    const longitude = wrap(cell.u * 0.5 + 1.5 - at)
    const dark = isDark(cell)
    if (Math.abs(longitude - 0.5) < 0.09) return dark ? 0x387d99 : 0x7ce8ff
    if (Math.abs(cell.v) < 0.16) return dark ? 0x7d4d2c : 0xffe08a
    return dark ? 0x3b2447 : 0xb88aff
})

const NEBULA = [0x140c36, 0x4c1d6e, 0xd9468f, 0x52e3c8, 0x2a3a8c]

const nebula: Painter = ({ at }) => {
    const sprite = planet(({ column, row, x, y }) => {
        const position = ((x * 0.55 + y * 0.65 + 1) * 0.5 + at) % 1 * NEBULA.length
        const stop = Math.floor(position) + (position % 1 > bayer(column, row) ? 1 : 0)
        return NEBULA[stop % NEBULA.length] ?? INK
    })
    setCell(sprite, 5, 5, WHITE)
    setCell(sprite, 12, 11, 0xffe9a8)
    return sprite
}

const sky = (rim: number, dark: number) => ({ x, y }: DiscCell): number => Math.hypot(x, y) > 0.82 ? rim : dark

const SKY_STARS = [
    [9, 9, WHITE], [5, 6, 0xcce6ff], [12, 11, 0xffe8a3], [12, 5, WHITE], [6, 12, 0x9be8ff], [9, 4, WHITE],
    [4, 9, 0xffd4e5], [13, 8, WHITE], [8, 13, 0xcce6ff], [7, 7, 0xffe8a3], [11, 7, WHITE], [7, 11, 0x9be8ff],
    [10, 12, WHITE], [5, 10, 0xcce6ff], [11, 10, 0xffd4e5], [8, 5, WHITE], [10, 6, 0xffe8a3], [14, 10, WHITE],
    [5, 5, 0x9be8ff], [13, 6, WHITE], [6, 13, 0xffe8a3], [9, 11, WHITE], [11, 13, 0xcce6ff], [4, 7, WHITE],
] as const

const starDensity: Painter = ({ at }) => {
    const sprite = planet(sky(0x35437c, 0x090c1c))
    for (const [x, y, color] of SKY_STARS.slice(0, Math.round(at * SKY_STARS.length))) setCell(sprite, x, y, color)
    return sprite
}

/* A plus of `arm` cells around one cell */
const glint = (sprite: Sprite, x: number, y: number, arm: number, color: (step: number) => number): void => {
    for (let step = 1; step <= arm; step++) {
        for (const [dx, dy] of [[-step, 0], [step, 0], [0, -step], [0, step]] as const) setCell(sprite, x + dx, y + dy, color(step))
    }
}

const starBrightness: Painter = ({ at }) => {
    const power = at * 2
    const sprite = starGlobe(({ x, y }) => {
        const distance = Math.hypot(x, y)
        const core = (1 - distance) * (0.45 + power * 0.72)
        if (core > 1.1) return WHITE
        if (core > 0.78) return 0xfff2a6
        if (core > 0.48) return 0xf6b352
        if (core > 0.25) return 0x693b5c
        return distance > 0.82 ? 0x35437c : 0x0c1024
    })
    const arm = power > 1.5 ? 6 : power > 1 ? 4 : power > 0.55 ? 2 : 0
    glint(sprite, 9, 9, arm, (step) => step === arm ? 0xf6c453 : power > 1.2 ? WHITE : 0xffe08a)
    return sprite
}

const starArm = (at: number): number => Math.round(at * 5)

const starSize: Painter = ({ at }) => {
    const sprite = starGlobe(sky(0x35437c, 0x0a0e1f))
    setCell(sprite, 5, 6, 0x6476a8)
    setCell(sprite, 13, 12, 0x6476a8)
    const arm = starArm(at)
    if (arm > 1) for (const [x, y] of [[8, 8], [10, 8], [8, 10], [10, 10]] as const) setCell(sprite, x, y, WHITE)
    glint(sprite, 9, 9, arm, (step) => [0xe3f2ff, 0x9be8ff, 0x7cc8ff][step - 1] ?? 0xffe08a)
    setCell(sprite, 9, 9, WHITE)
    return sprite
}

const HERO_STARS = [[9, 8, 0xff9f43], [6, 11, 0x52e3c8], [12, 7, 0xff5c8a], [11, 12, 0x8c7dff]] as const

const specialStars: Painter = ({ at }) => {
    const sprite = planet(sky(0x43387c, 0x0a091c))
    for (const [x, y] of [[5, 12], [13, 6], [6, 5], [12, 13], [9, 14], [4, 9]] as const) setCell(sprite, x, y, 0x9aa8cc)
    for (const [x, y, color] of HERO_STARS.slice(0, Math.round(at * HERO_STARS.length))) {
        glint(sprite, x, y, 1, () => color)
        setCell(sprite, x, y, WHITE)
    }
    return sprite
}

/* Equal results paint the same picture */
export const knobPicture = (name: KnobName, { at, value, light, variant, seeded }: KnobLook): string => {
    switch (name) {
        case 'moon': return String(moonGrid(value))
        case 'gas': return 'one strip'
        case 'lava': return String(lavaDetail(at))
        case 'star-density': return String(Math.round(at * SKY_STARS.length))
        case 'star-size': return String(starArm(at))
        case 'special-stars': return String(Math.round(at * HERO_STARS.length))
        case 'tip': return String(value)
        // The knob travels about 320 px, so finer steps are hard to see
        default: return [Math.round(at * 360), light, variant, seeded].join()
    }
}

export const KNOBS = {
    moon, gas, tilt, tip, pivot, islands, lava, clouds, caps, 'cap-size': capSize, mycelia, spores,
    'ring-roll': ringRoll, 'ring-pitch': ringPitch,
    roll: rock('roll', SLATE), pitch: rock('pitch', RUST), yaw: rock('yaw', MOSS),
    intensity, focus, falloff, drama, highlight, tint: tintStrength,
    orbit, globe, nebula,
    'star-density': starDensity, 'star-brightness': starBrightness, 'star-size': starSize, 'special-stars': specialStars,
    hue,
} satisfies Record<string, Painter>

export type KnobName = keyof typeof KNOBS

export const isKnobName = (name: string | undefined): name is KnobName => name !== undefined && Object.hasOwn(KNOBS, name)
