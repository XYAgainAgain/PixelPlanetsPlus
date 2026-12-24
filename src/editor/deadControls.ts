import { HELD_IDS, deadOf, kelvinRange, wornLooks, type HeldId, type RingedChoice } from '../tsl/deadStar/choice'
import { LOOKS, LOOK_PARTS, PART_KINDS, type LookPart } from '../tsl/deadStar/looks/spec'
import { PRESETS } from '../tsl/deadStar/presets'
import { readoutOf } from '../tsl/deadStar/readout'
import { KINDS, KNOBS, type KindId } from '../tsl/deadStar/spec'
import { setDescribed } from '../ui/dom'
import { $, amount, percent } from './controls'
import { READ, createStarCards, nameField, type StarCards, type StarCardsOptions } from './starCards'

const READ_DEAD: Record<HeldId, (value: number) => string> = {
    ...READ,
    size: percent, reach: percent,
    ripples: amount, crystal: amount, twoFaced: amount, cracks: amount, field: amount, tangle: amount, quakes: amount,
    bend: (v) => (v ? v.toFixed(2) : 'None'),
}
const PART_NAMES: Record<LookPart, string> = { ripples: 'Ripples Look', crystal: 'Crystal Look', neutron: 'Surface Look', crust: 'Crust Look', glow: 'Glow Look' }
const ERUPT_HINTS: Record<KindId, string> = {
    whiteDwarf: 'Or double-click the star where a ripple should start. Up to five spread at once.',
    neutronStar: 'Or double-click the star where a hot patch should flare. Up to five flare at once.',
    magnetar: 'Or double-click the star where the crust should crack open. Up to five quakes run at once.',
}
const CARDS = { star: 'dead-class', surface: 'dead-surface', corona: 'dead-glow-fields', motion: 'dead-motion' } as const
const STAR_TIPS: readonly HeldId[] = ['contrast', 'warmth', 'hatch', 'rotation']

export const setupDeadControls = (options: StarCardsOptions<RingedChoice>): StarCards => {
    const { choice, seed } = options
    const { select, knob, set, layerOf, colorAndBuddy, onShow, finish } = createStarCards(options, { prefix: 'dead', presets: PRESETS, kinds: KINDS, starOf: deadOf, kelvinRange, readout: (star, preset) => readoutOf(star, preset, options.cover()) })
    colorAndBuddy()

    const parts = LOOK_PARTS.map((part) => {
        const labels: Readonly<Record<string, string>> = LOOKS[part]
        const root = select(part === 'glow' ? CARDS.corona : CARDS.surface, `${part}-look`, PART_NAMES[part], [['', 'By Seed'], ...Object.entries(labels)],
            (id) => { set({ looks: Object.fromEntries(Object.entries({ ...choice().looks, [part]: id }).filter(([, look]) => look)) }, true) },
            (_, now) => ({ value: now.looks[part] ?? '', first: `${layerOf(now)?.looks[part] ? 'Preset' : 'By Seed'}: ${labels[wornLooks(seed(), { ...now, looks: {} })[part]]}` }))
        return { root, shown: (worn: KindId) => (PART_KINDS[part] ?? worn) === worn }
    })
    const knobs = HELD_IDS.map((id) => ({
        root: knob(CARDS[KNOBS[id].card], id, KNOBS[id], READ_DEAD[id], STAR_TIPS.includes(id) ? `star-${id}` : undefined),
        shown: (worn: KindId) => KNOBS[id].kinds[worn] !== undefined,
    }))
    const churnTip = $('dead-churn').closest('.ui-field')!.querySelector<HTMLElement>('.ui-tip')!

    onShow(({ kind }) => {
        for (const { root, shown } of [...parts, ...knobs]) root.hidden = !shown(kind)
        nameField('scale', KNOBS.scale.kinds[kind]!, `dead-scale-${kind}`)
        nameField('cover', KNOBS.cover.kinds[kind]!, `cover-deadStar-${kind}`, kind === 'whiteDwarf' ? 'cover' : 'hotSpots')
        churnTip.dataset['tip'] = `dead-churn-${kind}`
        $('dead-erupt-hint').textContent = ERUPT_HINTS[kind]
    })

    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const quakesHint = $('dead-quakes-hint')
    quakesHint.hidden = false
    setDescribed($('dead-quakes'), quakesHint.id, true)
    const showStill = (): void => {
        quakesHint.textContent = `⚠ Flash warning!${still.matches ? ' Your reduced motion setting stops these here, but exports still show them.' : ''}`
    }
    still.addEventListener('change', showStill)
    showStill()
    return finish([['star', 'sec-dead'], ['corona', 'sec-glow']], () => import('../ui/deadKnobs'))
}
