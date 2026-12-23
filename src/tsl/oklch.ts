/* OKLCH conversions with CSS's matrices; free of three.js so share links can use them. */

export type Lch = readonly [number, number, number]

const RADIAN = Math.PI / 180
const toLinear = (channel: number): number => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4

export const toLch = (hex: string): Lch => {
    const [r, g, b] = [1, 3, 5].map((at) => toLinear(Number.parseInt(hex.slice(at, at + 2), 16) / 255)) as [number, number, number]
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    const [light, a, bb] = [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
    return [light, Math.hypot(a, bb), (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360]
}

const linearOf = ([light, chroma, hue]: Lch): [number, number, number] => {
    const [a, b] = [chroma * Math.cos(hue * RADIAN), chroma * Math.sin(hue * RADIAN)]
    const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
}

/* OKLab's lightness, a, and b, where plain distance is perceptual. */
export const toLab = (hex: string): Lch => {
    const [light, chroma, hue] = toLch(hex)
    return [light, chroma * Math.cos(hue * RADIAN), chroma * Math.sin(hue * RADIAN)]
}

/* Out of gamut, chroma drops and the hue and lightness hold. */
export const toHex = ([light, chroma, hue]: Lch): string => {
    let c = chroma
    while (c > 0 && linearOf([light, c, hue]).some((value) => value < 0 || value > 1)) c = Math.max(0, c - 0.004)
    return `#${linearOf([light, c, hue]).map((value) => {
        const clamped = Math.min(1, Math.max(0, value))
        const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
        return Math.round(encoded * 255).toString(16).padStart(2, '0')
    }).join('')}`
}
