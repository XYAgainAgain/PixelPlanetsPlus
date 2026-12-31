import {
    Fn, If, abs, cameraNear, cameraProjectionMatrix, clamp, exp, float, fract, length, max, min, mix, modelViewMatrix, positionGeometry, pow, screenSize, select,
    sin, smoothstep, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl'

// The core's half-width: pixels at a width of 0, and how fast it grows
const CORE = 0.45
const GROWTH = 0.42
// Core half-widths
const GLOW = 8

export const ribbon = ({ startOf, endOf, look }) => {
    // Pixels: across and along the piece, its length, and the core's half-width
    const shape = varyingProperty('vec4', 'pulsarRibbon')
    // The places along the stroke at both ends, and how much light a stroke thinner than a pixel keeps
    const share = varyingProperty('vec3', 'pulsarRibbonShare')
    const start = varyingProperty('vec3', 'pulsarRibbonStart')
    const end = varyingProperty('vec3', 'pulsarRibbonEnd')

    const clip = Fn(() => {
        const a = startOf().toVar()
        const b = endOf().toVar()
        const from = modelViewMatrix.mul(vec4(a.xyz, 1.0)).xyz.toVar()
        const to = modelViewMatrix.mul(vec4(b.xyz, 1.0)).xyz.toVar()
        // Trimmed at the near plane, because a point behind the eye projects upside down
        const near = cameraNear.negate().mul(1.001).toVar()
        const out = vec4(2.0, 2.0, 2.0, 1.0).toVar()
        If(from.z.lessThan(near).or(to.z.lessThan(near)), () => {
            const cut = near.sub(from.z).div(select(abs(to.z.sub(from.z)).lessThan(1e-6), float(1e-6), to.z.sub(from.z))).toVar()
            const first = select(from.z.greaterThan(near), cut, 0.0).toVar()
            const last = select(to.z.greaterThan(near), cut, 1.0).toVar()
            const one = cameraProjectionMatrix.mul(vec4(mix(from, to, first), 1.0)).toVar()
            const two = cameraProjectionMatrix.mul(vec4(mix(from, to, last), 1.0)).toVar()
            const half = screenSize.mul(0.5).toVar()
            const way = two.xy.div(two.w).sub(one.xy.div(one.w)).mul(half).toVar()
            const far = length(way).toVar()
            const ahead = select(far.greaterThan(1e-4), way.div(max(far, 1e-4)), vec2(1.0, 0.0)).toVar()
            out.assign(mix(one, two, positionGeometry.x))

            const scale = length(modelViewMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0)).xyz)
            // At the piece's middle, so that both ends agree on one width
            const real = look.w.mul(0.5).mul(scale).mul(cameraProjectionMatrix.element(1).y).mul(half.y).div(one.w.add(two.w).mul(0.5)).toVar()
            const core = pow(real.add(1.0), GROWTH).mul(CORE).toVar()
            const reach = core.mul(GLOW).add(1.0).toVar()
            const off = positionGeometry.y.mul(2.0).sub(1.0).mul(reach).toVar()
            const past = positionGeometry.x.mul(2.0).sub(1.0).mul(reach).toVar()
            out.xy.addAssign(vec2(ahead.y, ahead.x.negate()).mul(off).add(ahead.mul(past)).div(half).mul(out.w))

            shape.assign(vec4(off, far.mul(positionGeometry.x).add(past), far, core))
            share.assign(vec3(mix(a.w, b.w, first), mix(a.w, b.w, last), clamp(real.mul(2.5), 0.15, 1.0)))
            start.assign(mix(a.xyz, b.xyz, first))
            end.assign(mix(a.xyz, b.xyz, last))
        })
        return out
    })()

    // Per fragment, because the round ends reach past the piece
    const at = clamp(shape.y.div(max(shape.z, 1e-4)), 0.0, 1.0).toVar()
    const away = length(vec2(shape.y.sub(at.mul(shape.z)), shape.x))
    return {
        clip,
        point: mix(start, end, at),
        place: mix(share.x, share.y, at),
        profile: (thick) => {
            const core = shape.w.mul(thick.mul(0.75).add(0.25)).toVar()
            const spread = away.div(core.mul(GLOW)).toVar()
            return {
                core: clamp(core.add(0.5).sub(away), 0.0, 1.0).mul(share.z),
                glow: exp(spread.mul(spread).mul(-9.0)).mul(0.3).add(exp(spread.mul(-5.0)).mul(0.2)).mul(float(1.0).sub(smoothstep(0.6, 1.0, spread))).mul(share.z),
            }
        },
    }
}

export const softSpark = (place, look, run, tail) => {
    const spent = fract(place.sub(run).sub(look.z)).toVar()
    const ramp = clamp(spent.mul(tail).add(float(1.0).sub(tail)), 0.0, 1.0)
    return ramp.mul(ramp).mul(clamp(float(1.0).sub(spent).div(float(0.12).div(tail)), 0.0, 1.0))
}

export const boltLight = (place, look) => {
    const taper = min(place.mul(9.0), float(1.0).sub(place).mul(3.0)).clamp(0.0, 1.0)
    const uneven = sin(place.mul(31.0).add(look.z.mul(40.0))).mul(sin(place.mul(13.0).sub(look.z.mul(23.0)))).mul(0.35).add(0.7)
    return taper.mul(taper).mul(float(3.0).sub(taper.mul(2.0))).mul(uneven)
}
