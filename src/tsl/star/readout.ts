import { REAL_STARS, ROTATION_DAYS } from './classes'
import { BUDDIES, SUN_KM } from './buddy'
import { trueRadius, type Preset } from './presets'
import { STAR_FACTS } from './realStars'
import { classCode, luminosityClassAt, measuredKind, type KindId, type Star } from './spec'

const number = (value: number): string => (value >= 100 ? Math.round(value).toLocaleString('en-US') : String(Number(value.toPrecision(2))))
// Suns; anything smaller is measured in Jupiters
const SMALL = 0.16
// Solar radii
const JUPITER = BUDDIES.jupiter.wide / 2 / SUN_KM
const widthOf = (suns: number, about: boolean): string => {
    const [value, unit] = suns < SMALL ? [suns / JUPITER, 'Jupiter'] : [suns, 'Sun']
    const text = number(value)
    return `${about ? 'about ' : ''}${text} ${unit}${text === '1' ? '' : 's'} wide`
}
const NAMES: Record<Exclude<KindId, 'normal'>, string> = {
    brownDwarf: 'Brown dwarf', wolfRayet: 'Wolf-Rayet star', carbon: 'Carbon star', baby: 'Baby star (T Tauri)', fastSpinner: 'Fast spinner (Be star)',
}
const SIZES = { V: 'dwarf', IV: 'subgiant', III: 'giant', II: 'bright giant', Ib: 'supergiant', Ia: 'bright supergiant' } as const
const hueOf = (kelvin: number): string => (kelvin < 3900 ? 'Red' : kelvin < 5300 ? 'Orange' : kelvin < 6000 ? 'Yellow' : kelvin < 7300 ? 'Yellow-white' : kelvin < 10000 ? 'White' : 'Blue')
const nameOf = ({ kind, kelvin, luminosity }: Star): string => (kind === 'normal' ? `${hueOf(kelvin)} ${SIZES[luminosityClassAt(luminosity)]}` : NAMES[kind])

const daysOf = (star: Star): number | null => {
    const measured = measuredKind(star)
    if (measured) return measured.rotationDays
    return luminosityClassAt(star.luminosity) === 'V' ? ROTATION_DAYS[classCode(star)[0] as keyof typeof ROTATION_DAYS] ?? null : null
}
const turnOf = (days: number | null): string => (days === null ? '' : ` Turns in about ${days < 1 ? `${number(days * 24)} hours` : `${number(days)} days`}.`)
const SPELLED: Readonly<Record<string, string>> = { LBV: 'Luminous blue variable' }

export const readoutOf = (star: Star, preset: Preset | null): { line: string, about: string } => {
    const real = preset?.real ? { ...REAL_STARS[preset.real], ...STAR_FACTS[preset.real] } : null
    const code = real?.spectralType ?? classCode(star)
    // Wind and disks hide Wolf-Rayet and baby stars, and giants vary widely within a class
    const guessed = star.kind === 'wolfRayet' || star.kind === 'baby' || (!real && !(star.kind === 'normal' && luminosityClassAt(star.luminosity) === 'V'))
    const far = real?.constellation ? `${real.lightYears.toLocaleString('en-US')} light-years away in ${real.constellation}. ` : ''
    return {
        line: `${SPELLED[code] ?? code}, ${star.kelvin.toLocaleString('en-US')} K, ${widthOf(trueRadius(star, preset), guessed)}`,
        about: real ? `${far}${real.fact}` : preset?.note ?? `${nameOf(star)}${star.impossible ? ', in a color no real star wears' : ''}.${turnOf(daysOf(star))}`,
    }
}
