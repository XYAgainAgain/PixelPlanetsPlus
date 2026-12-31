import { REAL_NAMES } from '../tsl/group/realNames'
import { REAL_IDS } from '../tsl/group/system'
import { HELD_IDS, kelvinRange, starOf, type HeldId, type StarChoice } from '../tsl/star/choice'
import { LOOKS } from '../tsl/star/looks/spec'
import { PRESETS } from '../tsl/star/presets'
import { readoutOf } from '../tsl/star/readout'
import { CORONAS, KINDS, KNOBS, LUMINOSITY_RANGE, MIX_RANGE, luminosityClassAt } from '../tsl/star/spec'
import { amount, percent } from './controls'
import { READ, createStarCards, type StarCards, type StarCardsOptions } from './starCards'

const READ_STAR: Record<HeldId, (value: number) => string> = {
    ...READ,
    threads: (v) => (Math.abs(v) < 0.005 ? 'None' : `${percent(Math.abs(v))} ${v < 0 ? 'dark' : 'bright'}`),
    patches: percent, squash: percent, poles: percent,
    outline: (v) => (v ? `${(v * 100).toFixed(1)}%` : 'Round'),
    reach: (v) => `${v.toFixed(2)} radii`,
    activity: amount,
    flares: (v) => `${v.toFixed(2)}×`,
    pulse: amount,
}

export const setupStarControls = (options: StarCardsOptions<StarChoice>): StarCards => {
    const { choice } = options
    const { slider, select, knob, set, layerOf, colorAndBuddy, finish } = createStarCards(options, { prefix: 'star', presets: PRESETS, systems: REAL_IDS.map((id) => [id, REAL_NAMES[id]] as const), kinds: KINDS, starOf, kelvinRange, readout: readoutOf })
    slider('star-class', 'luminosity', 'Luminosity', {
        range: LUMINOSITY_RANGE, card: 'star', wears: 'luminosity',
        read: ({ kind, luminosity }, now) => kind === 'normal'
            ? { value: luminosity, text: luminosityClassAt(luminosity), held: now.luminosity !== null, idle: null }
            : { value: luminosity, text: 'Fixed', idle: `${KINDS[kind].label} sets its luminosity` },
        input: (luminosity) => { set({ luminosity }, false) }, reset: () => { set({ luminosity: null }, true) },
    })
    colorAndBuddy()

    const looks = LOOKS.map(({ id, label }) => [id, label] as const)
    select('star-surface', 'look', 'Look', [['', 'By Kind'], ...looks], (look) => { set({ look: look || null }, true) },
        (_, now) => ({ value: now.look ?? '', first: layerOf(now)?.look?.first ? 'Preset' : 'By Kind' }))
    select('star-surface', 'second', 'Second Look', [['', 'None'], ...looks],
        (second) => { set({ second: second || null, ...(second && !choice().mix && { mix: 0.5 }) }, true) }, (_, now) => ({ value: now.second ?? '' }))
    slider('star-surface', 'mix', 'Mix', {
        range: MIX_RANGE, card: 'surface', wears: 'mix',
        read: (_, { mix, second }) => ({ value: mix, text: percent(mix), idle: second ? null : 'Pick a second look to blend in' }),
        input: (mix) => { set({ mix }, false) },
    })
    select('star-corona-fields', 'corona', 'Corona', CORONAS.map((id) => [id, id] as const), (corona) => { set({ corona }, true) },
        ({ corona }, now) => ({ value: corona, held: now.corona !== null }), () => { set({ corona: null }, true) })

    const CARDS = { surface: 'star-surface', corona: 'star-corona-fields', motion: 'star-motion' } as const
    for (const id of HELD_IDS) knob(CARDS[KNOBS[id].group], id, KNOBS[id], READ_STAR[id])
    return finish([['star', 'sec-star'], ['corona', 'sec-corona']], () => import('../ui/starKnobs'))
}
