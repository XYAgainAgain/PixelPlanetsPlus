import { Fn, If, float, length, max, positionGeometry, varying, vec2, vec4 } from 'three/tsl'
import { hostColor, hostCover } from '../light.js'
import { smoothTone } from '../star/corona/smooth.js'
import { HOT, tone } from '../star/corona/tones.js'

// Share of a color step that dithers in PPP
const HATCH = 0.65

export const deadGlow = (d) => {
    const { looks: { glow }, rows } = d
    const outer = d.reach.add(1.0)
    const level = varying(positionGeometry.xy.mul(outer))
    const light = () => {
        const out = vec4(0.0).toVar()
        const long = max(length(level), 0.0001).toVar()
        const h = long.sub(1.0).toVar()
        // Starts under the edge, where the ball covers it
        If(h.greaterThan(float(-2.0).div(d.samples).sub(0.002)).and(h.lessThan(d.reach)), () => {
            // Up close, the visible edge sits toward the eye on the ball
            const near = float(1.0).div(d.far)
            const flat = level.div(long).mul(near.mul(near).oneMinus().sqrt()).toVar()
            const rim = d.across.mul(flat.x).add(d.down.mul(flat.y)).add(d.viewer.mul(near)).toVar()
            const heat = glow({ t: h.div(d.reach).toVar(), rim, at: vec2(level) }, d.seed, d.strength, d.samples, d.time, rows.glow, true)
            const { color, alpha } = smoothTone(tone(heat.mul(d.gain), HOT, HATCH), d.colors)
            out.assign(vec4(color, alpha))
        })
        return out
    }
    return {
        position: Fn(() => {
            const flat = positionGeometry.xy.mul(outer).mul(d.far.div(d.far.mul(d.far).sub(1.0).sqrt())).toVar()
            return d.across.mul(flat.x).add(d.down.mul(flat.y))
        })(),
        screen: Fn(light)(),
        color: Fn(() => { const seen = light(); return vec4(hostColor(seen.xyz), hostCover(seen.w)) })(),
    }
}
