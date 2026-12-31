export const ease = (from, to, x) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
    return t * t * (3 - 2 * t)
}
export const mix = (a, b, t) => a + (b - a) * t
