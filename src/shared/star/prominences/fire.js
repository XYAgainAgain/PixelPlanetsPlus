import { uniform } from 'three/tsl'
import { createBurstGeometry } from './bursts.js'
import { createCardGeometry } from './cards.js'
import { ease } from './curve.js'
import { createGrowth, eruptionTop, launchTop, rollEruption, thicknessOf } from './growth.js'
import { SEEN_FROM } from './parts.js'
import { createRopeGeometry } from './ropes.js'
import { drawEruption, drawRibbon } from './shapes.js'

export const MOST_LAUNCHED = 6

// Places in a star's list of 12 colors
const [SHADE, CORONA, DEEP] = [3, 7, 11]

export const createFireKnobs = () => ({
    laps: uniform(1), grain: uniform(9), rim: uniform(0.2), face: uniform(0.46), ribbon: uniform(1), soft: uniform(0), thickness: uniform(0),
})

/* 1 for a red or yellow surface, 0 for a blue one */
const warmthOf = (shade) => ease(-0.15, 0.4, shade.x - shade.z)
const lightOf = ({ x, y, z }) => 0.299 * x + 0.587 * y + 0.114 * z

export const createFire = (three, knobs) => {
    const cards = createCardGeometry(three)
    const ropes = createRopeGeometry(three)
    const bursts = createBurstGeometry(three)
    let growth = null
    let scale = 1
    let launches = 0
    // The squash the ribbons were laid for: 0 for none, NaN to lay again
    let laid = Number.NaN
    let ribbons = 0
    const launched = Array.from({ length: MOST_LAUNCHED }, () => null)

    return {
        cards: cards.geometry,
        ropes: ropes.geometry,
        bursts: bursts.geometry,
        write: (next) => {
            growth = createGrowth(next)
            laid = Number.NaN
            scale = next.scale
            knobs.thickness.value = thicknessOf(next)
            knobs.grain.value = 11 / Math.pow(scale, 0.62)
            knobs.laps.value = Math.max(1, Math.round(1.6 / scale))
            cards.write(growth.sites, scale)
        },
        launch: (at, slot = launches % MOST_LAUNCHED) => {
            launches += 1
            launched[slot] = rollEruption(at, (((launches * 0.618) % 1) - 0.5) * 1.6, 9000 + ((launches * 137) % 4000), launchTop(scale))
            return slot
        },
        activeSpot: (roll) => {
            const spots = growth?.sites ?? []
            const pick = spots[Math.min(spots.length - 1, Math.floor(roll * spots.length))]
            return pick?.at ?? [Math.sin(roll * 6.28), 0, Math.cos(roll * 6.28)]
        },
        update: (phase, { squash, colors, facing }, clocks = [], fades = []) => {
            const warm = warmthOf(colors[SHADE])
            knobs.ribbon.value = (0.14 + 0.86 * warm) * (1 - ease(1.4, 2, scale))
            knobs.soft.value = lightOf(colors[DEEP]) < lightOf(colors[CORONA]) ? 1 - warm : 0
            const wanted = knobs.ribbon.value > 0 ? squash : 0
            const fresh = laid !== wanted
            ropes.clear(fresh ? 0 : ribbons)
            if (fresh) {
                if (wanted) for (const site of growth?.sites ?? []) drawRibbon(site, squash, ropes.add)
                laid = wanted
                ribbons = ropes.pieces()
            }
            bursts.clear()
            const erupt = (eruption, clock, fade = 0) => {
                if (clock <= 0 || clock >= 1 || fade >= 1) return
                drawEruption(eruption, clock, squash, ropes.add, fade)
                if (facing(eruption.at) >= SEEN_FROM) bursts.add(eruption, clock, fade)
            }
            // Clicked ones first, because a full buffer turns the last ones away
            launched.forEach((each, i) => { if (each) erupt(each, clocks[i] ?? 0, fades[i]) })
            growth?.erupt(phase - Math.floor(phase), erupt)
            bursts.send()
            ropes.send(fresh ? 0 : ribbons)
        },
        launchReach: (clocks) =>
            Math.max(0, ...launched.map((each, i) => (each && clocks[i] > 0 && clocks[i] < 1 ? eruptionTop(each.top) : 0))),
        launchHold: (clocks, fades = []) =>
            Math.max(0, ...launched.map((each, i) => (each && clocks[i] > 0 ? eruptionTop(each.top) * (1 - Math.max(ease(0.8, 1, clocks[i]), ease(0.6, 1, fades[i] ?? 0))) : 0))),
        pieces: ropes.pieces,
    }
}
