export const HUES = 6
export const SHADES = 7
const SHADE_AT = [0, 0.18, 0.36, 0.54, 0.7, 0.84, 1]
const FULL = 0.84

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toScreen = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055)
const fromHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/* OKLab, Ottosson 2020 */
const toLab = (rgb) => {
    const [r, g, b] = rgb.map(toLinear)
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
const fromLab = ([L, a, b]) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
        .map((c) => Math.min(Math.max(toScreen(c), 0), 1))
}
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const along = (stops, t) => {
    const at = Math.min(Math.max(t, 0), 1) * (stops.length - 1)
    const low = Math.min(Math.floor(at), stops.length - 2)
    return blend(stops[low], stops[low + 1], at - low)
}

/* Kim et al. 2002, 1,667–25,000 K */
export const glowOf = (kelvin) => {
    const t = Math.min(Math.max(kelvin, 1667), 25000)
    const x = t < 4000 ? -0.2661239e9 / t ** 3 - 0.2343589e6 / t ** 2 + 0.8776956e3 / t + 0.17991 : -3.0258469e9 / t ** 3 + 2.1070379e6 / t ** 2 + 0.2226347e3 / t + 0.24039
    const y = t < 2222 ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
        : t < 4000 ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
            : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483
    const [X, Z] = [x / y, (1 - x - y) / y]
    const rgb = [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z].map((c) => Math.max(c, 0))
    const most = Math.max(...rgb)
    // Below the fit's range, a straight line to deep red at 1,000 K
    const red = Math.min(Math.max((1667 - kelvin) / 667, 0), 1)
    return rgb.map((c, i) => toScreen(c / most * (i === 1 ? 1 - 0.8 * red : 1)))
}

// Kelvin for each shade of 8,000 K gas, which cools as it dims
const CAPS = [1000, 1050, 1400, 2300, 4600, Infinity, Infinity]
const cooled = (kelvin, night, flash) => SHADE_AT.map((t, i) => {
    const color = toLab(glowOf(Math.min(kelvin, CAPS[i] * (kelvin / 8000) ** 0.3)))
    return fromLab(t <= FULL ? blend(night, color, t / FULL) : blend(color, flash, (t - FULL) / (1 - FULL)))
})
// A pale hot color turns to mud as it dims, so dark shades borrow the middle hue
const shades = (stops, heat, night, flash) => SHADE_AT.map((t) => {
    const lit = Math.min(t / FULL, 1)
    const color = along(stops, heat - Math.max(heat - 0.5, 0) * (1 - lit))
    return fromLab(t <= FULL ? blend(night, color, lit) : blend(color, flash, (t - FULL) / (1 - FULL)))
})

export const rampOf = (hexes, count) => {
    const stops = hexes.map((hex) => toLab(fromHex(hex)))
    return Array.from({ length: count }, (_, i) => (stops.length ? fromLab(along(stops, i / (count - 1))) : [0, 0, 0]))
}

export const paletteOf = ({ disk, kelvin, night, flash = '#ffffff', ring = null, jet = [] }) => {
    const dark = toLab(fromHex(night)), white = toLab(fromHex(flash))
    const stops = kelvin
        ? Array.from({ length: HUES }, (_, i) => toLab(glowOf(kelvin[0] * (kelvin[1] / kelvin[0]) ** (i / (HUES - 1)))))
        : disk.map((hex) => toLab(fromHex(hex)))
    const columns = Array.from({ length: HUES }, (_, i) => {
        if (kelvin) return cooled(kelvin[0] * (kelvin[1] / kelvin[0]) ** (i / (HUES - 1)), dark, blend(along(stops, i / (HUES - 1) + 0.22), white, 0.03 + 0.85 * (i / (HUES - 1)) ** 3))
        return shades(stops, i / (HUES - 1), dark, blend(along(stops, i / (HUES - 1) + 0.22), white, 0.03 + 0.85 * (i / (HUES - 1)) ** 3))
    })
    return { disk: SHADE_AT.flatMap((_, row) => columns.map((column) => column[row])), jet: rampOf(jet, SHADES), ring: ring ? fromHex(ring) : fromLab(blend(stops.at(-1), white, 0.3)) }
}
