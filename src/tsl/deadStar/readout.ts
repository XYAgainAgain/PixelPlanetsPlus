import { createRng, deriveSeed } from '../../rng'
import { BUDDIES, SUN_KM } from '../star/buddy'
import type { Preset } from './presets'
import { radiusOf, type DeadStar } from './spec'

// Solar radii
const EARTH = BUDDIES.earth.wide / 2 / SUN_KM
const MILE_KM = 1.609344

// Kelvin: neutral helium shows lines between the first two, hydrogen above the third
const [HELIUM, IONIZED, HYDROGEN] = [11_000, 45_000, 5000]
const SURFACES = {
    DA: 'White dwarf with a hydrogen surface', DB: 'White dwarf with a helium surface',
    DQ: 'White dwarf with carbon in its helium', DZ: 'White dwarf dusted with metal from shredded planets',
} as const
const NAMES = {
    neutronStar: ['Neutron star', 'The crushed core of a much bigger star'],
    magnetar: ['Magnetar', 'A neutron star with the strongest kind of magnetic field there is'],
} as const

const surfaceOf = ({ seed, kelvin, knobs: { twoFaced } }: DeadStar, cover: number, published?: string | null): keyof typeof SURFACES => {
    if (cover > 0 && kelvin < HELIUM) return 'DZ'
    if (twoFaced > 0) return 'DA'
    const known = (Object.keys(SURFACES) as (keyof typeof SURFACES)[]).find((code) => published?.startsWith(code))
    if (known) return known
    // About four in five are DA
    const hydrogen = kelvin > IONIZED || createRng(deriveSeed(seed, 158)).next() < 0.8
    return hydrogen && kelvin >= HYDROGEN ? 'DA' : kelvin >= HELIUM ? 'DB' : 'DQ'
}
/* Sion et al. 1983 */
const indexOf = (kelvin: number): string => { const index = 50_400 / kelvin; return index < 1 ? index.toFixed(1) : String(Math.round(index)) }
const widthOf = (radius: number, unit: 'Earth' | 'mile', about: boolean): string => {
    const text = unit === 'Earth' ? String(Number((radius / EARTH).toFixed(1))) : String(Math.round(2 * radius * SUN_KM / MILE_KM))
    return `${about ? 'about ' : ''}${text} ${unit}${text === '1' ? '' : 's'} wide`
}

export const readoutOf = (star: DeadStar, preset: Preset | null, cover: number): { line: string, about: string } => {
    const { kind, kelvin, impossible } = star
    const real = preset?.real
    const surface = surfaceOf(star, cover, real?.spectralType)
    const [name, blurb] = kind === 'whiteDwarf' ? [real?.spectralType?.startsWith(surface) ? real.spectralType : `${surface}${indexOf(kelvin)}`, SURFACES[surface]] : NAMES[kind]
    const size = widthOf(real?.radius ?? radiusOf(star), kind === 'whiteDwarf' ? 'Earth' : 'mile', !real?.radius)
    const far = real?.lightYears ? `${real.lightYears.toLocaleString('en-US')} light-years away in ${real.constellation}. ` : ''
    return {
        line: `${name}, ${kelvin.toLocaleString('en-US')} K, ${size}`,
        about: preset ? `${far}${preset.note}` : `${blurb}${impossible ? ', in a color no real star wears' : ''}.`,
    }
}
