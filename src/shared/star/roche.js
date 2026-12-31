// Steps of sin(half the angle from the point), which are even in angle near the point
export const STEPS = 32
// Surfaces between a round star and a full lobe
const FILLS = 24

// The partner sits at x = 1, and z is the orbit's axis
const profilesFor = (q) => {
    const share = q / (1 + q)
    const middle = 1 - share
    const potential = (x, side, inPlane) =>
        share / Math.hypot(x, side) + middle / Math.hypot(1 - x, side) + ((x - middle) ** 2 + (inPlane ? side * side : 0)) / 2
    let [low, high] = [0.01, 0.99]
    for (let i = 0; i < 50; i += 1) {
        const x = (low + high) / 2
        if (-share / (x * x) + middle / (1 - x) ** 2 + x - middle < 0) low = x
        else high = x
    }
    const point = (low + high) / 2
    const surfaces = Array.from({ length: FILLS }, (_, n) => {
        const tip = point * (n + 1) / FILLS
        const level = potential(tip, 0, true)
        const cut = (inPlane) => Float64Array.from({ length: STEPS + 1 }, (_, i) => {
            const c = 1 - 2 * (i / STEPS) ** 2
            const s = Math.sqrt(Math.max(0, 1 - c * c))
            if (i === 0) return tip
            let [inner, outer] = [0, point]
            for (let k = 0; k < 40; k += 1) { const r = (inner + outer) / 2; if (potential(r * c, r * s, inPlane) > level) inner = r; else outer = r }
            return inner
        })
        const [plane, pole] = [cut(true), cut(false)]
        // Equal steps of cos θ cover equal areas, and cos θ = 1 − 2 step²
        let sum = 0
        for (let i = 0; i < STEPS; i += 1) {
            const area = ((i + 1) ** 2 - i ** 2) / STEPS ** 2
            for (const k of [i, i + 1]) sum += area / 2 * (((plane[k] + pole[k]) / 2) ** 3 + 0.375 * (plane[k] + pole[k]) * (plane[k] - pole[k]) ** 2 / 2)
        }
        const mean = Math.cbrt(sum)
        return { mean, plane: plane.map((r) => r / mean), pole: pole.map((r) => r / mean) }
    })
    const full = surfaces.at(-1).mean
    const round = new Float64Array(STEPS + 1).fill(1)
    return [{ fill: 0, plane: round, pole: round }, ...surfaces.map(({ mean, plane, pole }) => ({ fill: mean / full, plane, pole }))]
}

const known = new Map()
export const shapeOf = (q, fill) => {
    const key = q.toFixed(4)
    let profiles = known.get(key)
    if (!profiles) { if (known.size > 60) known.clear(); profiles = profilesFor(q); known.set(key, profiles) }
    const next = Math.max(1, profiles.findIndex((each) => each.fill >= fill))
    if (fill >= 1) return profiles.at(-1)
    const [a, b] = [profiles[next - 1], profiles[next]]
    // The point grows as a square root while the lobe fills up
    const at = (value) => Math.sqrt(1 - Math.min(1, value))
    const t = (at(a.fill) - at(fill)) / (at(a.fill) - at(b.fill))
    const blend = (from, to) => from.map((value, i) => value + (to[i] - value) * t)
    return { plane: blend(a.plane, b.plane), pole: blend(a.pole, b.pole) }
}

// First step of the search for the outline, in radians
const COARSE = 0.16
// Under this stretch the outline is the cut through the middle, to 1 part in 10,000
const NEARLY_ROUND = 0.005
// The outline is smooth between these steps, so every second one is interpolated
const SMOOTH_FROM = 8
const SMOOTH_TO = 22
export const outline = ({ plane, pole }, toward, axis, along, out) => {
    const [tx, ty, tz] = toward
    const [ax, ay, az] = axis
    let [across, lift] = [0, 0]
    const reach = (angle) => {
        const flat = Math.cos(angle)
        const z = Math.sin(angle)
        const c = across * flat + z * tz
        const up = lift * flat + z * az
        const step = Math.sqrt(Math.max(0, 1 - c) / 2) * STEPS
        const i = Math.min(STEPS - 1, Math.floor(step))
        const t = step - i
        const high = Math.min(1, up * up / Math.max(1e-9, 1 - c * c))
        const near = plane[i] + (pole[i] - plane[i]) * high
        const far = plane[i + 1] + (pole[i + 1] - plane[i + 1]) * high
        // Straight lines are even in 1/r, not in r
        return flat * near * far / (far * (1 - t) + near * t)
    }
    const search = plane[0] - 1 > NEARLY_ROUND
    let last = 0
    for (let n = 0; n < 2 * (STEPS + 1); n += 1) {
        const step = n % (STEPS + 1)
        if (step > SMOOTH_FROM && step < SMOOTH_TO && step % 2) continue
        const c = 1 - 2 * (step / STEPS) ** 2
        const s = Math.sqrt(Math.max(0, 1 - c * c)) * (n > STEPS ? -1 : 1)
        const dx = along[0] * c - along[1] * s
        const dy = along[1] * c + along[0] * s
        across = dx * tx + dy * ty
        lift = dx * ax + dy * ay
        let at = 0
        let best = reach(0)
        if (!search) { out[n] = best; continue }
        // Search seeds: the last angle found, and the point, which is a corner
        const tip = across > 0 ? Math.atan2(tz, across) : 0
        for (const angle of [last, tip]) { const r = reach(angle); if (r > best) { best = r; at = angle } }
        for (let wide = COARSE; wide > 0.006; wide /= 2) {
            const a = reach(at - wide)
            const b = reach(at + wide)
            if (a > best && a >= b) { best = a; at -= wide } else if (b > best) { best = b; at += wide }
        }
        out[n] = best
        last = at
    }
    for (let from = 0; from <= STEPS + 1; from += STEPS + 1) for (let n = from + SMOOTH_FROM + 1; n < from + SMOOTH_TO; n += 2) out[n] = 2 / (1 / out[n - 1] + 1 / out[n + 1])
}
