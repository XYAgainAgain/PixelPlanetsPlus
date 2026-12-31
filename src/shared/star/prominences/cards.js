import { If, abs, atan, attribute, clamp, cos, float, floor, fract, length, max, min, mix, pow, select, sin, smoothstep, step, vec2 } from 'three/tsl'
import { BREATH, HOOP_ROOM, ROPE_ROOM, alongOf } from './growth.js'
import { LAP, flowNoise } from './parts.js'

const MOST = 48
export const ROOT = 0.05
export const HOOP_SIDE = 1.5
const MOST_STRANDS = 5
const GOLDEN = 0.618034
export const CARD_STEPS = 4

export const createCardGeometry = ({ BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry }) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: 2 * CARD_STEPS + 2 }, (_, i) => [(i >> 1) * 2 / CARD_STEPS - 1, i % 2, 0]).flat()), 3))
    geometry.setIndex(Array.from({ length: CARD_STEPS }, (_, i) => [0, 2, 3, 0, 3, 1].map((n) => 2 * i + n)).flat())
    const make = (name) => {
        const made = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
        geometry.setAttribute(name, made)
        return made
    }
    const all = [make('cardAt'), make('cardWay'), make('cardSize'), make('cardRolls')]
    geometry.instanceCount = 0
    return {
        geometry,
        write: (sites, scale) => {
            const shown = sites.slice(0, MOST)
            const [spots, ways, sizes, rolls] = all
            shown.forEach((site, i) => {
                spots.array.set([...site.at, { flame: 1, arch: 0, arcade: -1 }[site.kind]], i * 4)
                ways.array.set([...alongOf(site.at, site.heading), site.heat], i * 4)
                sizes.array.set([site.half, site.tall, site.salt, Math.max(1, Math.round((1.5 + 2.5 * site.rolls[4]) / scale))], i * 4)
                rolls.array.set(site.rolls.slice(0, 4), i * 4)
            })
            for (const each of all) each.needsUpdate = true
            geometry.instanceCount = shown.length
        },
    }
}

export const readCard = () => ({ at: attribute('cardAt', 'vec4'), way: attribute('cardWay', 'vec4'), size: attribute('cardSize', 'vec4'), odds: attribute('cardRolls', 'vec4') })
export const cardBreath = ({ size, odds }, phase) => sin(fract(phase.mul(size.w)).add(odds.x).mul(2 * Math.PI)).mul(BREATH - 1).add(1.0)
export const cardRoom = (thickness) => thickness.mul(ROPE_ROOM - HOOP_ROOM).add(HOOP_ROOM)

/* 1 in its core. `at` is in heights of the whole flame. */
const lick = (at, root, long, wide, curl, ragged, thinOf) => {
    const from = vec2(at.x.sub(root), at.y).toVar()
    const far = length(from).div(long).toVar()
    const bend = curl.mul(pow(far, 1.5)).toVar()
    const across = from.x.mul(cos(bend)).sub(from.y.mul(sin(bend)))
    const left = clamp(float(1.0).sub(far), 0.0, 1.0).toVar()
    const girth = wide.mul(pow(left, 0.75).mul(0.8).add(left.mul(far).mul(1.1)).add(pow(left, 7.0).mul(0.75))).add(0.0001)
    const off = across.div(girth).add(ragged.mul(far.mul(1.5).add(0.2)))
    const lit = float(1.0).sub(off.mul(off)).sub(far.mul(0.42)).sub(step(1.0, far).mul(4.0))
    // A tip thinner than a pixel breaks into dots, and a curl slants it thinner than its girth
    return thinOf ? lit.sub(thinOf(girth).mul(1.2)).sub(smoothstep(0.78, 0.97, far).mul(0.8)) : lit
}

export const drawCard = (card, knobs, soft = false) => {
    const { x, up, odds } = card
    const heat = float(-1.0).toVar()
    const leg = float(1.0).toVar()
    const thinOf = soft ? (girth) => smoothstep(0.15, 1.0, girth.mul(card.tall).mul(card.samples).div(6.0)).oneMinus() : null
    const flow = fract(card.phase).mul(knobs.laps).mul(LAP).toVar()
    const salt = card.salt
    const grain = knobs.grain
    const room = smoothstep(4.0, 16.0, card.wide.mul(card.samples)).toVar()
    If(card.kind.greaterThan(0.5), () => {
        const at = vec2(x, up).div(card.tall).toVar()
        If(length(at).lessThan(1.0), () => {
            const rising = up.mul(grain).sub(flow).toVar()
            const broad = flowNoise(vec2(rising.mul(1.0), x.mul(grain).mul(1.1).add(9.0)), salt).sub(0.5).toVar()
            const fine = flowNoise(vec2(rising.mul(2.0), x.mul(grain).mul(3.0).add(broad.mul(2.0)).add(40.0)), salt.add(1.0)).sub(0.5).toVar()
            const swing = sin(fract(card.phase.mul(card.breaths)).add(odds.y).mul(2 * Math.PI)).toVar()
            const turn = select(odds.z.lessThan(0.5), float(-1.0), float(1.0)).toVar()
            const curl = turn.mul(mix(0.55, 1.05, odds.w)).add(swing.mul(0.12)).toVar()
            const wide = card.wide.div(card.tall).toVar()
            // Slow across the flame, because a steep outline breaks off crumbs
            const edge = flowNoise(vec2(rising.mul(1.6), x.mul(grain).mul(0.45).add(70.0)), salt.add(2.0)).sub(0.5)
            const ragged = edge.mul(1.7).add(fine.mul(0.2)).mul(mix(0.45, 1.0, room)).toVar()
            const main = lick(at, float(0.0), float(1.0), wide.mul(0.95), curl, ragged, thinOf)
            const second = lick(at, turn.mul(wide).mul(-0.55), mix(0.42, 0.68, odds.x).add(swing.mul(0.05)), wide.mul(0.6), curl.mul(-0.8), ragged, thinOf)
            const third = lick(at, turn.mul(wide).mul(0.75), mix(0.3, 0.46, odds.y).sub(swing.mul(0.05)), wide.mul(0.5), curl.mul(1.2), ragged, thinOf)
            heat.assign(max(main, max(second, third)))
            leg.assign(at.y.mul(1.3))
            heat.addAssign(fine.mul(0.9).add(broad.mul(0.5)).mul(clamp(at.y, 0.0, 1.0).mul(0.9).add(0.35)).mul(mix(0.5, 1.0, room)).mul(smoothstep(0.1, 0.5, heat)))
        })
    }).Else(() => {
        const aside = x.div(card.wide.mul(HOOP_SIDE)).toVar()
        const outside = aside.mul(aside).add(max(up, 0.0).div(card.tall.mul(cardRoom(knobs.thickness)))).toVar()
        If(outside.lessThan(1.15), () => {
            const slow = flowNoise(vec2(up.div(card.tall).mul(1.5).add(LAP).sub(flow), x.div(card.wide).mul(2.0).add(9.0)), salt).sub(0.5).toVar()
            const thick = knobs.thickness
            const at = vec2(x.add(slow.mul(min(card.wide, card.tall)).mul(mix(0.12, 0.2, thick))), up.add(slow.mul(card.tall).mul(mix(0.1, 0.13, thick)))).toVar()
            const pixel = float(2.0).div(card.samples).toVar()
            /* `place` runs −1 to 1 from foot to foot */
            const strand = (place, wide, tall, lane, glow) => {
                const y = max(at.y, 0.0).div(tall).toVar()
                const slope = vec2(place.mul(2.0).div(wide), pow(y, 0.3).mul(1.3).div(tall))
                const off = place.mul(place).add(pow(y, 1.3)).sub(1.0).div(max(length(slope), float(0.6).div(max(wide, tall)))).toVar()
                const around = atan(y, place).toVar()
                const foot = pow(clamp(float(1.0).sub(y), 0.0, 1.0), 4.0).toVar()
                const fine = mix(card.tall.mul(0.012).add(0.008), min(card.wide, 0.36).mul(0.08).add(0.028), foot)
                const heavy = mix(min(wide.mul(0.18), tall.mul(0.2)), wide.mul(0.3), foot)
                const half = max(mix(fine, heavy, thick), pixel.mul(0.72)).toVar()
                off.addAssign(sin(around.mul(3.0).add(lane.mul(2.4)).add(odds.x.mul(6.0))).mul(half).mul(thick).mul(float(1.0).sub(foot)).mul(0.75))
                If(abs(off).lessThan(half), () => {
                    const gaps = flowNoise(vec2(around.mul(2.2).add(LAP).sub(flow), lane.mul(3.7).add(60.0).add(off.div(half).mul(thick).mul(1.6))), salt.add(1.0)).sub(0.5)
                    const body = float(1.0).sub(off.mul(off).div(half.mul(half))).toVar()
                    // On a rope the noise fades toward the rim, where a dip cuts the rim loose
                    const lit = mix(body.mul(0.42).add(0.3), body.mul(0.85), thick).add(foot.mul(mix(0.55, 0.3, thick))).mul(glow).add(gaps.mul(mix(mix(1.5, 0.95, thick), 0.5, foot)).mul(mix(0.45, 1.0, room)).mul(mix(1.0, min(body.mul(1.75), 1.0), thick))).toVar()
                    if (soft) lit.mulAssign(smoothstep(0.0, 0.55, body))
                    If(lit.greaterThan(heat), () => {
                        heat.assign(lit)
                        leg.assign(y)
                    })
                })
            }
            const patch = (across, wide) => {
                const off = abs(across).sub(wide).div(max(card.wide.mul(0.11), pixel.mul(1.7)))
                const high = up.div(max(card.wide.mul(0.07), pixel.mul(1.5)))
                const glow = float(1.0).sub(off.mul(off)).sub(high.mul(high)).mul(0.5).add(0.85).toVar()
                If(room.greaterThan(0.25).and(glow.greaterThan(0.85)).and(glow.greaterThan(heat)), () => {
                    heat.assign(soft ? max(heat, glow.mul(smoothstep(0.85, 1.05, glow))) : glow)
                    leg.assign(0.0)
                })
            }
            const nudge = (step) => fract(odds.x.mul(3.0).add(odds.z).add(step * GOLDEN)).sub(0.5)
            If(card.kind.lessThan(-0.5), () => {
                const spans = floor(odds.w.mul(2.99)).add(4.0).toVar()
                ;[{ share: 1, slide: 0.0, low: 0.3 }, { share: 0.55, slide: 0.31, low: 0.5 }, { share: 0.38, slide: 0.67, low: 0.35 }].forEach(({ share, slide, low }, k) => {
                    const count = spans.mul(share).mul(mix(1.0, 0.5, thick)).toVar()
                    const cell = at.x.div(card.wide).mul(0.5).add(0.5).mul(count).add(slide).toVar()
                    const id = floor(cell).toVar()
                    const middle = id.add(0.5).sub(slide).div(count).mul(2.0).sub(1.0).toVar()
                    const chance = fract(id.mul(GOLDEN).add(odds.y.mul(5.0)).add(k * 0.29)).toVar()
                    If(abs(middle).lessThan(1.0).and(chance.greaterThan(0.14)).and(thick.lessThan(k === 0 ? 2 : 0.5)), () => {
                        const wide = card.wide.div(count).toVar()
                        const tall = min(chance.mul(1 - low).add(low).mul(float(1.0).sub(middle.mul(middle).mul(0.6))).mul(card.tall), wide.mul(1.7)).toVar()
                        const place = fract(cell).mul(2.0).sub(1.0).sub(chance.sub(0.5).mul(0.5).mul(at.y.div(tall)))
                        strand(place.toVar(), wide, tall, id.add(k * 9), float(1 - k * 0.08))
                    })
                })
                const fringe = flowNoise(vec2(up.div(card.tall).mul(1.6).add(LAP).sub(flow), x.mul(16.0).add(slow.mul(3.0)).add(120.0)), salt.add(3.0))
                const end = x.div(card.wide).mul(x.div(card.wide)).toVar()
                heat.assign(max(heat, fringe.mul(1.25).sub(up.div(card.tall).mul(2.4)).sub(end.mul(end).mul(0.9))))
            }).Else(() => {
                const many = min(floor(odds.w.mul(2.99)).add(2.0), floor(room.mul(3.0)).add(2.0))
                const strands = floor(mix(many, floor(odds.w.mul(2.99)).add(1.0), thick).add(0.5)).toVar()
                const lean = odds.y.sub(0.5).mul(0.36).toVar()
                for (let k = 0; k < MOST_STRANDS; k += 1) {
                    If(strands.greaterThan(k), () => {
                        const wide = card.wide.mul(nudge(k + 3).mul(0.14).add(1 - k * 0.12)).toVar()
                        const tall = card.tall.mul(k === 0 ? 1 : nudge(k).mul(0.14).add(1 - k * 0.2)).toVar()
                        const slant = lean.add(nudge(k + 7).mul(0.22)).mul(at.y.div(card.tall))
                        strand(at.x.sub(card.wide.mul(nudge(k + 5).mul(0.2).add(slant))).div(wide).toVar(), wide, tall, float(k), float(1 - k * 0.07))
                    })
                }
            })
            If(card.kind.greaterThan(-0.5), () => { patch(x, card.wide) })
        })
    })
    heat.subAssign(smoothstep(0.0, ROOT, up.negate()).mul(3.0))
    heat.mulAssign(card.heat)
    return { heat, leg }
}
