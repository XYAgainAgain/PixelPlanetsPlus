/* Real stars take their temperature, class, and shape from classes.ts; the knobs are art */
import { SCHEMES, impossibleColors, vividColors, type PaletteId, type StarColors } from './palettes'
import { LUMINOSITY_CLASSES, radiusOf, settingsFor, type KindId, type LookChoice, type PresetLayer, type Star, type StarSettings } from './spec'
import { REAL_STARS, type RealStar, type RealStarId } from './classes'

export interface Preset {
    readonly id: string
    readonly label: string
    readonly group: 'Real Stars' | 'Invented Stars'
    readonly settings: StarSettings
    readonly look?: LookChoice
    readonly real?: RealStarId
    readonly note?: string
}
type Part = PresetLayer & { readonly kind?: KindId }
const look = (part: Partial<LookChoice> | undefined) => (part ? { look: { first: null, second: null, mix: 0, ...part } } : {})

/* Solar radii */
export const trueRadius = (star: Star, preset: Preset | null): number => preset?.real ? REAL_STARS[preset.real].radius : radiusOf(star)

const factsOf = (id: RealStarId): RealStar => REAL_STARS[id]
const squashOf = (id: RealStarId): number => {
    const { radius, polarRadius } = factsOf(id)
    return polarRadius ? polarRadius / radius : 1
}
const real = (id: RealStarId, seed: number, { kind = 'normal', ...part }: Part, wears?: Partial<LookChoice>): Preset => {
    const { name, kelvin, luminosityClass } = factsOf(id)
    const luminosity = LUMINOSITY_CLASSES.find(([each]) => each === luminosityClass)?.[1] ?? null
    return {
        id, label: name, group: 'Real Stars', real: id, ...look(wears),
        settings: settingsFor(seed, { kind, preset: { color: 'vivid', kelvin, luminosity, ...part } }),
    }
}
const invented = (label: string, note: string, seed: number, { kind = 'normal', ...part }: Part, wears?: Partial<LookChoice>): Preset => ({
    id: label, label, group: 'Invented Stars', note, ...look(wears), settings: settingsFor(seed, { kind, preset: { color: 'vivid', luminosity: 0, ...part } }),
})
const wheel = (name: string, kelvin: number, table: PaletteId = 'vivid'): StarColors => impossibleColors(vividColors(kelvin, table), SCHEMES.find((scheme) => scheme.name === name)!)
const paint = (surface: string, corona: string, prominences: string): StarColors => `${surface} ${corona} ${prominences}`.split(' ') as unknown as StarColors
const wrapped = (kelvin: number, around: string): StarColors => [...vividColors(kelvin).slice(0, 7), ...around.split(' ')] as unknown as StarColors

export const PRESETS: readonly Preset[] = [
    real('sun', 4, { corona: 'Streamers', tilt: 7, tip: 7, knobs: { cover: 0.24, reach: 0.55, strength: 0.45, activity: 0.36 } }),
    real('proxima', 12, { corona: 'Streamers', tilt: -14, tip: 10, knobs: { activity: 0.85, cover: 0.55, threads: -1, contrast: 0.85, reach: 0.85, strength: 0.7 } }),
    real('sirius', 3, { corona: 'Glow', tilt: 10, tip: 12, knobs: { contrast: 0.42, warmth: 0.04, reach: 0.95, strength: 1, activity: 0 } }),
    real('rigel', 21, { corona: 'Glow', tilt: -12, tip: -12, knobs: { threads: 0.15, contrast: 0.42, warmth: -0.03, poles: 0, outline: 0.035, reach: 0.95, activity: 0, pulse: 0.2 } }, { first: 'mommyship' }),
    real('betelgeuse', 9, { corona: 'Bubbly', tilt: -20, tip: 8, knobs: { scale: 1.15, patches: 1, outline: 0.17, reach: 0.4, pulse: 0.35 } }),
    real('achernar', 5, { kind: 'fastSpinner', corona: 'Glow', tilt: 24, tip: 14, knobs: { squash: squashOf('achernar'), poles: 0.9, contrast: 0.24, threads: 0.08, warmth: 0.1, outline: 0, reach: 0.35, rotation: 8 } }, { first: 'mommyship' }),
    real('hind', 14, { kind: 'carbon', tilt: -10, tip: 6, knobs: { warmth: 0.04, pulse: 0.75, reach: 0.8 } }, { first: 'curls' }),
    real('hlTauri', 8, { kind: 'baby', disk: 'rings', tilt: -38, tip: 18, knobs: { activity: 1, reach: 1.7, cover: 0.55 } }),
    real('wr124', 17, { kind: 'wolfRayet', tilt: 16, tip: 10, knobs: { reach: 1.9, pulse: 0.45, outline: 0.14 } }),
    real('luhman16B', 6, { kind: 'brownDwarf', tilt: -12, tip: 16, knobs: { cover: 0.6, threads: 0.35 } }),
    real('mira', 26, { corona: 'Soot', tilt: 12, tip: -8, knobs: { pulse: 1, scale: 1.1, outline: 0.12, reach: 0.7, cover: 0 } }),
    real('betaPictoris', 31, { corona: 'Glow', tilt: 29, tip: 2, knobs: { threads: 0.4, contrast: 0.52, warmth: -0.02, reach: 0.6, rotation: 5 } }),
    real('tabby', 40, { corona: 'Soot', colors: wrapped(REAL_STARS.tabby.kelvin, '#ffe8b0 #8d6a52 #4a3632 #ffab70 #c96a40'), tilt: -16, tip: 12, knobs: { contrast: 0.48, reach: 0.5, strength: 0.45, activity: 0.05 } }),
    real('trappist1', 19, { corona: 'Glow', tilt: 6, tip: -14, knobs: { scale: 0.85, cover: 0.45, patches: 0.7, limb: 0.42, warmth: -0.02, activity: 0.5, rotation: 4 } }),
    real('tauCeti', 33, { corona: 'Glow', tilt: -22, tip: 52, knobs: { activity: 0.04, cover: 0.04, contrast: 0.36, patches: 0.15, reach: 0.3, churn: 2.5 } }),
    real('vega', 7, { corona: 'Glow', tilt: 0, tip: 84, knobs: { squash: squashOf('vega'), poles: 0.55, contrast: 0.42, warmth: 0.02, reach: 0.75, activity: 0, rotation: 7 } }),
    real('polaris', 23, { corona: 'Streamers', tilt: 14, tip: 20, knobs: { pulse: 0.7, reach: 0.8, contrast: 0.6, warmth: -0.04, patches: 0.4 } }, { first: 'curls' }),
    real('etaCarinae', 11, {
        corona: 'Wind', luminosity: 1, tilt: -34, tip: 12, colors: wrapped(REAL_STARS.etaCarinae.kelvin, '#ffcf96 #ef7a4c #8a2f5c #ffb488 #c9563f'),
        knobs: { reach: 1.8, strength: 0.9, activity: 1, scale: 0.8, warmth: 0, outline: 0.18, contrast: 0.9, patches: 0.45, pulse: 0.5, rotation: 1, churn: 1.3 },
    }),

    invented('Jade Lantern', 'Someone left it on in the window.', 15, { kelvin: 4300, luminosity: 0.9, colors: wheel('Jade', 4300), corona: 'Bubbly', tilt: 12, tip: 12, knobs: { warmth: 0.05, outline: 0.1, reach: 0.55, threads: -0.8 } }),
    invented('Cotton Candy', 'Contains no actual cotton.', 22, { kelvin: 7400, luminosity: 0.3, colors: wheel('Bubblegum', 7400), corona: 'Glow', tilt: -16, tip: 10, knobs: { threads: 0.9, contrast: 0.7, patches: 0.7, reach: 0.9, activity: 0.3 } }, { first: 'curls' }),
    invented('Black Opal', 'All of its light got caught in the cracks.', 27, {
        kelvin: 3000, colors: paint('#f0ffe4 #7ef7cf #5a7df2 #44309c #221556 #120b33 #070418', '#6fe8d0 #5a5be0 #7a2a92', '#ff7fdc #8a2fae'), corona: 'Glow', tilt: 20, tip: 16,
        knobs: { warmth: -0.3, contrast: 1, threads: 1, patches: 0.5, cover: 0, limb: 0.2, reach: 0.4, strength: 0.7, activity: 0.3 },
    }),
    invented('Sunny Side Up', 'Best served pole-on.', 18, {
        kind: 'fastSpinner', disk: false, kelvin: 15000, colors: paint('#ffcb3d #ffb324 #fffdf4 #fff3da #f0d9b8 #cf9f74 #8f5a45', '#fff6e2 #f2cf9c #b8764e', '#ffb14a #c25a30'), corona: 'Bubbly', tilt: 0, tip: 90,
        knobs: { poles: 1.11, squash: 0.6, contrast: 0.22, warmth: -0.058, limb: 0.4, outline: 0.1, reach: 0.18, activity: 0, threads: 0, rotation: 1 },
    }, { first: 'jetStreams' }),
    invented('Disco Inferno', 'The party ended a billion years ago. Nobody told it.', 35, { kelvin: 9000, colors: wheel('Orchid', 6000), corona: 'Streamers', tilt: -8, tip: 14, knobs: { scale: 0.95, contrast: 0.92, threads: 0.9, warmth: -0.05, activity: 1, reach: 1, rotation: 6, flares: 1.2, cover: 0 } }),
    invented('Swamp Gas', 'Do not light a match.', 41, { kelvin: 5200, luminosity: 0.6, colors: wheel('Lime', 5200), corona: 'Wind', tilt: 14, tip: 8, knobs: { reach: 1.4, pulse: 0.6, outline: 0.16, contrast: 0.9, threads: -0.9, rotation: 1, churn: 1.4 } }, { first: 'curls' }),
    invented('Blue Raspberry', 'Not a flavor found in nature.', 44, { kelvin: 6000, colors: wheel('Teal', 6000), corona: 'Streamers', tilt: 18, tip: 10, knobs: { activity: 0.9, reach: 1.1, contrast: 0.7, cover: 0 } }, { first: 'chunky' }),
    invented('Witch\'s Cauldron', 'Simmer for ten trillion years.', 13, { kind: 'brownDwarf', kelvin: 1700, colors: wheel('Lime', 2300), tilt: -14, tip: 18, knobs: { cover: 0.66, threads: 0.9, contrast: 1.15, reach: 0.2, strength: 0.6, activity: 0.3 } }),
    invented('Lava Lamp', 'Groovy, and slightly too close to the carpet.', 48, {
        kelvin: 3300, luminosity: 1, colors: paint('#fff3a8 #ffc246 #ff7d3a #e8384f #a01f6a #5b1a72 #2a1152', '#ff9a4a #d8347a #5a2398', '#ffe066 #e0503a'), corona: 'Bubbly', tilt: 0, tip: 0,
        knobs: { scale: 0.8, outline: 0.24, contrast: 1, threads: 0, patches: 0.5, warmth: -0.06, rotation: 0.4, churn: 1, reach: 0.45, activity: 0.2, detail: -1 },
    }, { first: 'chunky' }),
    invented('The Loopiest Lady', 'She contains multitudes, and most of them are loops.', 48, {
        kelvin: 45000, luminosity: 1, colors: paint('#ffffff #dfebfc #adc2fd #878efd #6f5bf8 #5539cc #342183', '#c3d4fd #888ffe #563cd7', '#dd9dfe #8a44e0'), corona: 'Wind',
        tilt: 1, tip: -10.068760983897732, pivot: 259.5230937363559,
        knobs: {
            scale: 0.6, detail: 3, cover: 0, threads: -0.28, contrast: 0.36, patches: 0.96, limb: 0.41, warmth: -0.13, hatch: 1, outline: 0.245,
            squash: 1, poles: 1, reach: 0.63, strength: 1, activity: 0.9, flares: 3, rotation: 1.181870640348643, churn: 7.7, pulse: 0.62,
        },
    }, { first: 'curls' }),
]
