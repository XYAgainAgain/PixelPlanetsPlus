import { diskRims, seededDisk, wearsDisk } from '../disk/spec'
import { HOST_RADIUS } from '../ring/spec'
import { HELD_IDS, PRESET_IDS, SEEDED_STAR, heldUnder, kelvinRange, namedPreset, settingsOf, starOf, type StarChoice } from './choice'
import type { StarModel } from './family'
import { keepLocks } from './follow'
import { SWELL, starReach } from './frame'
import { LOOK_IDS } from './looks/spec'
import { PRESETS, trueRadius } from './presets'
import { COLOR_MODES, CORONAS, KIND_IDS, KNOBS, LUMINOSITY_RANGE, MIX_RANGE, SLOTS, loopOf, resolveStar, type Star } from './spec'

export const STAR_MODEL: StarModel<Star, StarChoice> = {
    seeded: SEEDED_STAR,
    presets: PRESETS,
    slots: SLOTS,
    unused: () => [],
    addsDisk: () => false,
    choiceOf: (knobs) => knobs?.star ?? SEEDED_STAR,
    fields: (to, seed, star) => {
        const preset = to.pick('preset', star.preset, PRESET_IDS, 64, null)
        const kind = to.pick('kind', star.kind, KIND_IDS, 8, 'seeded')
        return {
            preset, kind, kelvin: to.number('kelvin', star.kelvin, kelvinRange(seed, { preset, kind }), null), luminosity: to.number('luminosity', star.luminosity, LUMINOSITY_RANGE, null),
            color: to.one('color', star.color, COLOR_MODES), trueColor: to.flag('trueColor', star.trueColor),
            look: to.pick('look', star.look, LOOK_IDS, 16, null), second: to.pick('second', star.second, LOOK_IDS, 16, null), mix: to.number('mix', star.mix, MIX_RANGE, 0),
            corona: to.pick('corona', star.corona, CORONAS, 8, null), held: to.held('held', star.held, HELD_IDS, KNOBS),
        }
    },
    keepLocks,
    rest: starOf,
    resolve: (seed, choice, { tip, pivot, ...shared }, calm) =>
        resolveStar({ ...settingsOf(seed, choice), held: { ...heldUnder(choice, calm), ...shared }, tip, pivot }, calm),
    // At its pulse's widest
    body: (star) => ({
        radius: HOST_RADIUS * starReach(star, { corona: false, prominences: false }), turns: loopOf(star.knobs).turns,
        rims: diskRims(star.kelvin, star.knobs.outline, SWELL * star.knobs.pulse),
    }),
    radius: (star, choice) => trueRadius(star, namedPreset(PRESETS, choice)),
    reach: (star, _, shows = () => true) => starReach(star, { corona: shows('Corona'), prominences: shows('Prominences') }),
    rings: (seed, _, choice = SEEDED_STAR) => wearsDisk(starOf(seed, choice), settingsOf(seed, choice).preset) ? [STAR_MODEL.disk(seed, choice)] : [],
    disk: (seed, choice = SEEDED_STAR, look) => {
        const { preset } = settingsOf(seed, choice)
        return seededDisk(seed, { kind: starOf(seed, choice).kind, look: look ?? (typeof preset?.disk === 'string' ? preset.disk : undefined) })
    },
}
