import { If, clamp, float, max, uint, uvec2, vec2 } from 'three/tsl'
import { saltOf, wrapPair } from './noise.js'

/* Shear winds the gas up without end, so two layers run half a cycle apart, and each fades out as it starts over with a fresh pattern */
export const createFlow = (u) => {
    let salts = null
    const start = () => { salts = saltOf(uvec2(u.ages.z.toUint(), u.ages.w.toUint()).mul(uint(131)).add(u.seed)).toVar() }
    const streaks = (place, count, rows, salt, push = float(0.0)) => {
        const at = place.folds.add(push).toVar()
        const x = vec2(place.turn).sub(u.ages.xy.mul(place.rate)).mul(count)
        return wrapPair(x, at.mul(rows).add(40.0), float(count), salts.add(uvec2(saltOf(salt * 7), saltOf(salt * 7 + 1))), u.weights).mul(2.2)
    }
    const visible = (place, count, rows) => {
        const wound = max(place.wind.mul(count), rows)
        return clamp(float(0.85).div(max(wound.mul(place.texel), 0.0001)).sub(0.7), 0.0, 1.0)
    }
    const fine = (place, count, rows, salt, push) => {
        const shown = visible(place, count, rows).toVar()
        const out = vec2(0.0).toVar()
        If(shown.greaterThan(0.0), () => { out.assign(streaks(place, count, rows, salt, push).mul(shown)) })
        return out
    }
    const wound = (place, twist) => ({ ...place, turn: place.turn.add(place.folds.mul(twist)).toVar(), wind: place.wind.add(twist) })
    return { start, streaks, fine, visible, wound }
}
