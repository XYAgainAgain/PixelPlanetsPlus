/* Colors here are packed 0xRRGGBB numbers. */

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

export const pack = (r: number, g: number, b: number): number =>
    (clamp(Math.round(r), 0, 255) << 16) | (clamp(Math.round(g), 0, 255) << 8) | clamp(Math.round(b), 0, 255)

export const unpack = (color: number): [number, number, number] => [color >> 16 & 255, color >> 8 & 255, color & 255]

export const toHex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`

/* 3 or 6 digits, # optional */
export const parseHex = (text: string): number | null => {
    const digits = text.trim().replace(/^#/, '')
    if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(digits)) return null
    return Number.parseInt(digits.length === 3 ? digits.replace(/./g, '$&$&') : digits, 16)
}

export const mix = (from: number, to: number, amount: number): number => {
    const a = unpack(from)
    const b = unpack(to)
    return pack(a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount)
}

/* Light falling on a surface; amount 0 leaves the surface alone */
export const tint = (surface: number, light: number, amount: number): number => {
    const s = unpack(surface)
    const l = unpack(light)
    return mix(surface, pack(s[0] * l[0] / 255, s[1] * l[1] / 255, s[2] * l[2] / 255), amount)
}

export interface Hsv {
    /* Degrees */
    readonly h: number
    readonly s: number
    readonly v: number
}

export const fromHsv = ({ h, s, v }: Hsv): number => {
    const channel = (offset: number): number => {
        const k = ((offset + h / 60) % 6 + 6) % 6
        return 255 * (v - v * s * clamp(Math.min(k, 4 - k), 0, 1))
    }
    return pack(channel(5), channel(3), channel(1))
}

/* Greys have no hue, so they keep the one passed in. */
export const toHsv = (color: number, greyHue = 0): Hsv => {
    const [r, g, b] = unpack(color)
    const max = Math.max(r, g, b)
    const span = max - Math.min(r, g, b)
    if (span === 0) return { h: greyHue, s: 0, v: max / 255 }
    const sector = max === r ? (g - b) / span : max === g ? 2 + (b - r) / span : 4 + (r - g) / span
    return { h: (sector * 60 + 360) % 360, s: span / max, v: max / 255 }
}

/* Black or white, by WCAG contrast */
export const inkOn = (color: number): string => {
    const [r, g, b] = unpack(color).map((channel) => {
        const c = channel / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff'
}
