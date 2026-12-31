import { If, attribute, dot, float, int, length, max, min, mix, normalize, positionGeometry, smoothstep, vec2, vec3 } from 'three/tsl'
import { salted, swing } from '../parts.js'
import { thinned, tideAt, tideEdge } from '../tide.js'
import { SECTORS, SWAY, createSource, tallOf, underEdge } from './source.js'

const TURN = 2 * Math.PI
const SIDES = 512
export const createBandGeometry = ({ BufferAttribute, BufferGeometry }) => {
    const spots = []
    const sectors = []
    const faces = []
    for (let i = 0; i < SIDES; i += 1) {
        for (const angle of [i / SIDES * TURN, (i + 1) / SIDES * TURN]) {
            for (const circle of [0, 1, 2]) {
                spots.push(Math.cos(angle), Math.sin(angle), circle)
                sectors.push(Math.floor(i * SECTORS / SIDES))
            }
        }
        const a = i * 6
        faces.push(a, a + 3, a + 1, a + 3, a + 4, a + 1, a + 1, a + 4, a + 2, a + 4, a + 5, a + 2)
    }
    return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(spots), 3))
        .setAttribute('sector', new BufferAttribute(new Float32Array(sectors), 1)).setIndex(faces)
}

export const createBand = (star, knobs, style, { front, from = null, to = null, soft = false }) => {
    const source = createSource(star, knobs)
    const { live, livePair, spin, orbit } = source
    const tilt = star.tilt ? spin(star.tilt) : null
    const tip = spin(star.tip)
    const turn = spin(star.turn)
    const grip = spin(star.grip)
    // Up close, the visible edge sits toward the eye on the ball
    const near = star.near ? livePair((value) => { value.set(Math.sqrt(1 - star.near.value ** 2), star.near.value) }) : null
    const tall = live(() => tallOf(star))
    const top = live(() => to ?? knobs.reach.value)
    const bottom = live(() => from ?? -underEdge(star))
    const margin = live(() => 4 / star.samples.value / tall.value)
    const lean = livePair((value) => {
        const { x, y } = knobs.sway.value
        const [c, s] = tilt ? [tilt.value.x, tilt.value.y] : [1, 0]
        value.set(x * c - y * s, x * s + y * c).multiplyScalar(SWAY)
    })
    const wideAt = orbit(1, 0.35)
    const fineAt = orbit(-2, 0.3, 1.0)
    const { paint, lap, only, rooms } = style(source, front, soft)
    const { tide } = star

    const turnedBy = (turn) => (level) => {
        if (near) {
            const flat = level.mul(near.x).toVar()
            const back = flat.y.mul(tip.y).add(near.y.mul(tip.x)).toVar()
            const round = vec3(flat.x.mul(turn.x).sub(back.mul(turn.y)), flat.y.mul(tip.x).sub(near.y.mul(tip.y)), flat.x.mul(turn.y).add(back.mul(turn.x)))
            return star.oblate ? normalize(round.mul(vec3(1.0, star.oblate, 1.0))) : round
        }
        const back = level.y.mul(tip.y)
        return vec3(level.x.mul(turn.x).sub(back.mul(turn.y)), level.y.mul(tip.x), level.x.mul(turn.y).add(back.mul(turn.x)))
    }
    const toStar = turnedBy(turn)
    const steady = turnedBy(grip)
    /* Mirrors starBulge() in ../shape.js, whose sines the GPU rounds another way */
    const bulge = (toward) => swing(toward.mul(1.7).add(wideAt), salted(star.seed, 90)).mul(0.72)
        .add(swing(toward.mul(5.3).add(fineAt), salted(star.seed, 91)).mul(0.28)).mul(star.outline).add(1.0)

    return {
        refresh: source.refresh,
        tilt,
        corner: () => {
            const round = positionGeometry.xy.mul(vec2(1.0, tall)).toVar()
            const under = toStar(normalize(round)).toVar()
            const edge = (tide ? bulge(under).mul(tideEdge(tide, normalize(round))) : bulge(under)).toVar()
            const room = rooms ? rooms.element(int(attribute('sector', 'float'))).toVar() : null
            // A lower corona can hang under its room
            const low = room && tide ? min(room.x, room.x.mul(0.5)) : room?.x
            const inner = max(edge.mul((room ? max(low, bottom) : bottom).add(1.0)).sub(margin), 0.0).toVar()
            const outer = edge.mul((room ? min(room.y, top) : top).add(1.0)).add(margin).toVar()
            const middle = edge.clamp(inner, max(inner, outer))
            const far = mix(mix(inner, middle, min(positionGeometry.z, 1.0)), outer, max(positionGeometry.z.sub(1.0), 0.0))
            return { level: round.mul(room ? far.mul(room.z) : far).toVar(), edge, lap: lap ? lap(under) : float(0.0) }
        },
        thin: () => thinned(tide, tideAt(tide, normalize(positionGeometry.xy.mul(vec2(1.0, tall)))).y),
        visit: ({ level, edge, lap, thin }, draw) => {
            const h = length(vec2(level.x, level.y.div(tall))).div(edge).sub(1.0).toVar()
            if (tide) h.assign(h.greaterThan(0.0).and(tide.point.z.greaterThan(0.5)).select(h.div(thin.x), h))
            If(h.greaterThan(bottom).and(h.lessThan(top)), () => {
                const up = normalize(level.add(vec2(0.000001, 0.0))).toVar()
                const side = vec2(up.y.negate(), up.x).toVar()
                const high = max(h, 0.0).toVar()
                const straight = normalize(up.sub(side.mul(dot(lean, side)).mul(high.mul(high).div(high.add(0.25))))).toVar()
                const at = straight.mul(max(h.add(1.0), 0.0001)).toVar()
                const fill = () => {
                    const place = { h, t: h.div(knobs.reach).toVar(), at, rim: toStar(straight).toVar(), still: steady(straight).toVar(), steady, lap }
                    if (tide) place.drifted = place.still.add(fineAt)
                    // Both ends of a smooth front band would show as lines
                    draw(place, paint, soft && front && to ? smoothstep(0.0, to, h).oneMinus().mul(smoothstep(from, from * 0.7, h)) : null)
                }
                if (only) If(only(at), fill)
                else fill()
            })
        },
    }
}

// Star radii above the edge. The ball hides the back band's start, which bulges would bare.
const SOFT_END = 0.03
const SOFT_START = -0.05

export const createCorona = (star, knobs, { style, front: [from, to] }, soft = false) => ({
    behind: createBand(star, knobs, style, { front: false, from: soft ? SOFT_START : null, soft }),
    front: createBand(star, knobs, style, { front: true, from, to: soft && to ? SOFT_END : to, soft }),
})
