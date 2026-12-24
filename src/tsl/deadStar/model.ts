/* Free of three.js, imports included, so the link codec can share it */
import { DISK_LOOKS, diskRims, seededDisk, withDiskKnobs, type DiskLookId } from '../disk/spec'
import { seededRing } from '../ring/seeded'
import { HOST_RADIUS, isDisk, type DiskRing, type RingSpec } from '../ring/spec'
import { heldUnder, namedPreset, remembered } from '../star/choice'
import type { StarModel } from '../star/family'
import { ballOf } from '../star/frame'
import { loopOf } from '../star/spec'
import { HELD_IDS, PRESET_IDS, SEEDED_DEAD, deadOf, deadSettings, debrisOf, kelvinRange, type DeadChoice, type RingedChoice } from './choice'
import { keepLocks } from './follow'
import { deadReach } from './frame'
import { LOOK_IDS } from './looks/spec'
import { SLOTS, slot } from './palettes'
import { PRESETS } from './presets'
import { COLOR_MODES, KIND_IDS, KNOBS, radiusOf, resolveDead, type DeadStar } from './spec'

// Star radii; clears a small ball's glow and loops
const SMALL_WIDTH = 3.6

export const deadDisk = ({ kind, seed }: Pick<DeadStar, 'kind' | 'seed'>, look?: DiskLookId): DiskRing =>
    kind === 'whiteDwarf' ? withDiskKnobs(seededDisk(seed, { look }), { thickness: 0.04, width: 1.4 })
        : withDiskKnobs(seededDisk(seed, { look: look ?? 'gas' }), { width: SMALL_WIDTH })

const isDebris = (ring: RingSpec): boolean =>
    ring.on && (isDisk(ring) ? !DISK_LOOKS[ring.disk.look].gas : ring.style === 'rubble' || ring.style === 'broken' || ring.style === 'dust')
// `rest` compares choices by identity
const ringed = remembered((debris: number, choice: DeadChoice): RingedChoice => ({ ...choice, debris: debris === 1 }))

export const DEAD_MODEL: StarModel<DeadStar, DeadChoice> = {
    seeded: SEEDED_DEAD,
    presets: PRESETS,
    slots: SLOTS,
    addsDisk: ({ kind }) => kind !== 'whiteDwarf',
    unused: ({ kind }, disked) => (kind === 'whiteDwarf' ? [slot('Field'), slot('Spark')]
        : [slot('Second face'), ...(disked ? [] : [slot('Scar')]), ...(kind === 'magnetar' ? [] : [slot('Crack'), slot('Field'), slot('Spark')])]),
    choiceOf: (knobs) => ringed(Number(knobs?.rings?.some(isDebris) ?? false), knobs?.dead ?? SEEDED_DEAD),
    fields: (to, seed, dead) => {
        const preset = to.pick('preset', dead.preset, PRESET_IDS, 64, null)
        const kind = to.pick('kind', dead.kind, KIND_IDS, 8, 'seeded')
        return {
            preset, kind, kelvin: to.number('kelvin', dead.kelvin, kelvinRange(seed, { preset, kind }), null),
            color: to.one('color', dead.color, COLOR_MODES), trueColor: to.flag('trueColor', dead.trueColor),
            looks: to.picks('looks', dead.looks, LOOK_IDS, 16), held: to.held('held', dead.held, HELD_IDS, KNOBS),
        }
    },
    keepLocks,
    rest: deadOf,
    resolve: (seed, choice, { tip, pivot, ...shared }, calm) =>
        resolveDead({ ...deadSettings(seed, choice), held: { ...heldUnder(choice, calm), ...shared }, tip, pivot }, calm),
    body: ({ kelvin, knobs }, pixels) => {
        const size = ballOf(knobs.size, pixels) / pixels
        return { radius: HOST_RADIUS * size, size, turns: loopOf(knobs).turns, rims: diskRims(kelvin, 0, 0) }
    },
    radius: (star, choice) => namedPreset(PRESETS, choice)?.real?.radius ?? radiusOf(star),
    reach: deadReach,
    rings: (seed, palette, choice = SEEDED_DEAD) => {
        const debris = debrisOf(seed, choice)
        return !debris ? [] : [debris === 'disk' ? deadDisk(deadOf(seed, choice)) : seededRing(seed, 0, palette, 'deadStar')]
    },
    disk: (seed, choice = SEEDED_DEAD, look) => deadDisk(deadOf(seed, choice), look),
}
