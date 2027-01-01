import { If, abs, float, max, min, mix, select, smoothstep, vec2 } from 'three/tsl'
import { LAP, flowNoise } from './parts.js'
import { SQUARE, STRIDE, createPieces, readPiece } from './pieces.js'
import { KNOT } from './shapes.js'

// 36 ribbons of 27 and 13 eruptions of 204 need 3,624
const MOST_PIECES = 4096
// Keeps a rope's texture clear of the noise's wrap at 0
const LEAD = 2

export const createRopeGeometry = (three) => {
    const { geometry, floats: out, send } = createPieces(three, MOST_PIECES, ...SQUARE)
    let count = 0
    return {
        geometry,
        clear: (kept = 0) => { count = kept },
        add: ({ knots, count: many, root, salt, glow, tear, steady, low }) => {
            // All or nothing, so a full buffer never leaves half an arch
            if (count + many - 1 > MOST_PIECES) return
            const last = (many - 1) * KNOT
            let along = 0
            for (let p = 0; p < last; p += KNOT) {
                const q = p + KNOT
                const [dx, dy, dz] = [knots[q] - knots[p], knots[q + 1] - knots[p + 1], knots[q + 2] - knots[p + 2]]
                const start = along
                along += Math.sqrt(dx * dx + dy * dy + dz * dz)
                if (knots[p + 3] === 0 && knots[q + 3] === 0) continue
                const at = count * STRIDE
                const o = Math.max(0, p - KNOT)
                const r = Math.min(last, q + KNOT)
                for (let i = 0; i < 3; i += 1) {
                    out[at + i] = knots[p + i]
                    out[at + 4 + i] = knots[q + i]
                    out[at + 16 + i] = root[i]
                    out[at + 20 + i] = knots[o + i]
                    out[at + 24 + i] = knots[r + i]
                }
                out[at + 3] = start
                out[at + 7] = along
                out[at + 8] = knots[p + 3]
                out[at + 9] = knots[q + 3]
                out[at + 10] = knots[p + 4]
                out[at + 11] = knots[q + 4]
                out[at + 12] = salt
                out[at + 13] = glow
                out[at + 14] = tear
                out[at + 15] = steady ? 1 : 0
                out[at + 19] = low || glow < 0.5 ? 1 : 0
                out[at + 23] = o === p ? 1 : 0
                out[at + 27] = r === q ? 1 : 0
                count += 1
            }
        },
        send: (first = 0) => { send(count, first) },
        pieces: () => count,
    }
}

export const readRope = () => {
    const [from, to, ends, look, root, before, after] = readPiece()
    return { from, to, ends, look, root, before, after }
}

export const drawRope = ({ along, across, fuel, wide, bump, salt, glow, tear, turned, steady, deep, inside }, knobs, { ribbon, plasma }) => {
    const flow = along.mul(knobs.grain).toVar()
    const broad = flowNoise(vec2(flow.mul(0.8).add(LEAD), across.mul(0.9).add(9.0)), salt).sub(0.5).toVar()
    const fine = flowNoise(vec2(flow.mul(2.2).add(LEAD), across.mul(2.4).add(broad.mul(2.0)).add(20.0)), salt.add(1.0)).sub(0.5).toVar()
    // The noise fades with the rope, or it lights a cold one
    const lively = min(fuel.mul(4.0), 1.0).toVar()
    If(glow.lessThan(0.5), () => {
        const strength = select(glow.greaterThan(0.1), max(knobs.ribbon, 0.6), knobs.ribbon).toVar()
        const over = smoothstep(knobs.rim, knobs.face, deep).mul(smoothstep(0.0, 0.12, strength)).toVar()
        const lying = across.div(mix(0.55, 1.0, knobs.ribbon)).toVar()
        const solid = float(1.0).sub(lying.mul(lying)).add(fine.mul(0.9)).add(broad.mul(0.5)).mul(fuel).toVar()
        If(inside, () => { ribbon({ over, solid, lively, strength, broad, fine }) })
    }).Else(() => {
        const room = smoothstep(2.0, 6.0, wide).toVar()
        const rim = mix(0.35, 1.0, across.mul(across)).toVar()
        const fray = broad.mul(1.1).add(fine.mul(0.9).mul(room)).mul(mix(0.4, 1.0, room)).mul(rim).toVar()
        const heat = fuel.mul(float(1.05).sub(across.mul(across))).toVar()
        heat.subAssign(tear.mul(rim).mul(float(1.0).sub(broad.mul(1.1)).sub(fine.mul(0.8))))
        const lump = flowNoise(bump.mul(1.6).add(vec2(LAP, 300.0)), salt.add(2.0)).sub(0.5)
        fray.addAssign(lump.mul(1.1).mul(across.mul(across)).mul(smoothstep(5.0, 14.0, wide)))
        // Brightening noise stops short of the rim, or it lights a line beside the rope
        heat.addAssign(min(fray, fray.mul(float(1.0).sub(smoothstep(0.75, 1.0, abs(across))))).mul(lively))
        heat.assign(max(heat, fuel.mul(0.5).mul(float(1.0).sub(across.mul(across).mul(4.0)))))
        If(inside.and(steady.lessThan(0.5)), () => { heat.addAssign(smoothstep(knobs.rim, knobs.face, deep).mul(0.38).mul(fuel)) })
        heat.subAssign(smoothstep(0.45, 0.95, turned).mul(1.9))
        plasma(heat)
    })
}
