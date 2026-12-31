import { fiveDigits } from '../../share/fields'
import { SEEDED_DEAD, type DeadChoice } from '../deadStar/choice'
import type { DeadStar } from '../deadStar/spec'
import type { StarTypeId } from '../settings'
import { SEEDED_STAR, type AnyStar, type StarChoice } from '../star/choice'
import { modelOf } from '../star/family'
import type { Star } from '../star/spec'
import type { Body } from './system'

/* The last `most` answers, by key */
export const remember = <K, V>(kept: Map<K, V>, most: number, key: K, make: () => V): V => {
    const value = kept.get(key) ?? make()
    kept.delete(key)
    kept.set(key, value)
    if (kept.size > most) kept.delete(kept.keys().next().value!)
    return value
}

const stars = new WeakMap<Body, AnyStar>()
/* With its hand edits, but without painted colors */
export const starFor = (body: Body): AnyStar => {
    const { type, seed, choice, hand } = body
    let known = stars.get(body)
    if (!known) {
        const star = modelOf(type).rest(seed, choice)
        known = !hand ? star : {
            ...star, standing: { ...star.standing, scale: hand.scale ?? star.standing.scale, detail: hand.detail ?? star.standing.detail, cover: hand.cover ?? star.standing.cover },
            tilt: hand.tilt ?? star.tilt, tip: hand.tip ?? star.tip, pivot: hand.pivot === undefined ? star.pivot : -hand.pivot,
        }
        stars.set(body, known)
    }
    return known
}

const KIND_MASS = { wolfRayet: 15, carbon: 1.5, baby: 0.8, fastSpinner: 8, brownDwarf: 0.05 } as const
/* Solar masses, roughly, from the star's light; a flatter law for the brighter ones */
const massFor = (type: StarTypeId, star: AnyStar, radius: number): number => {
    if (type === 'deadStar') return (star as DeadStar).kind === 'whiteDwarf' ? 0.7 : 1.4
    const { kind, kelvin, luminosity } = star as Star
    if (kind !== 'normal') return KIND_MASS[kind]
    return Math.max(0.08, (radius * radius * (kelvin / 5772) ** 4) ** (luminosity < 0.3 ? 1 / 3.5 : 1 / 5))
}

export type Part = Pick<Body, 'id' | 'type' | 'seed' | 'circles'> & Partial<Body>
export const bodyOf = (part: Part): Body => {
    const { type, seed } = part
    const { rest, radius: radiusOf, seeded } = modelOf(type)
    const choice = part.choice ?? seeded
    const star = rest(seed, choice)
    const radius = fiveDigits(part.radius ?? radiusOf(star, choice))
    return { size: null, ...part, choice, radius, mass: fiveDigits(part.mass ?? massFor(type, star, radius)) }
}

type Classed = Pick<Body, 'type' | 'seed' | 'choice'>
const classOf = ({ type, seed, choice }: Classed): string => {
    const { preset, kind, kelvin } = choice
    return JSON.stringify([type, seed, preset, kind, kelvin, 'luminosity' in choice ? choice.luminosity : null])
}
export const sameClass = (one: Classed, other: Classed): boolean => classOf(one) === classOf(other)
/* Solar radius and mass before any hand edit: a system's cast may set them, until the star's class changes */
export const standingSize = (body: Classed & Pick<Body, 'id' | 'circles'>, cast: Body | undefined): Pick<Body, 'radius' | 'mass'> => {
    if (cast && sameClass(body, cast)) return cast
    const { id, type, seed, choice, circles } = body
    return bodyOf({ id, type, seed, choice, circles })
}

// A companion's few eruptions, for the phone's sake
export const CALM = { activity: 0.1 } as const
export const starChoice = (part: Partial<StarChoice>): StarChoice => ({ ...SEEDED_STAR, ...part })
export const deadChoice = (part: Partial<DeadChoice>): DeadChoice => ({ ...SEEDED_DEAD, ...part })
