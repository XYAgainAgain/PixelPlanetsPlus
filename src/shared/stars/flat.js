import { attribute, sRGBTransferEOTF, uv, vec2, vec4 } from 'three/tsl'

export const AROUND = 256
export const UP = 32
export const RIM_TEXEL = 2 * Math.PI / AROUND
export const UNDER = -0.05
// A texture's rows run down
export const spot = vec2(uv().x, uv().y.oneMinus())

export const frontSpan = ({ front: [from, to] } = { front: [-1, 0] }, reach) => [from, to === null ? reach : 0.04]

export const withAngles = ({ BufferAttribute }, geometry) => {
    const place = geometry.getAttribute('position')
    // Every segment's second row of vertices is a step further, and the last is a whole turn
    const angles = Float32Array.from({ length: place.count }, (_, i) => (Math.floor(i / 6) + Math.floor(i % 6 / 3)) / (place.count / 6))
    return geometry.setAttribute('around', new BufferAttribute(angles, 1))
}
export const flat = (level, [low, high]) => vec4(attribute('around', 'float').mul(2.0).sub(1.0), level.sub(low).div(high.sub(low)).mul(-2.0).add(1.0), 0.0, 1.0)
// Kept as linear light, whatever the host blends, because these pictures get blurred
export const lit = (seen) => { const { xyz, w } = seen.toVar(); return vec4(sRGBTransferEOTF(xyz).mul(w), w) }
