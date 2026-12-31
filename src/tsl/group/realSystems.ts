/* Sizes and distances on screen are squeezed */
import { bodyOf, deadChoice, starChoice, type Part } from './cast'
import { center, settleLaps, type Opening } from './stories'
import { settle, type Center, type Pose, type RealId, type System } from './system'

const SUN_AU = 215.032
/* True widths up to 2.2, then squeezed in order toward 4 */
const squeezeDistance = (widths: number): number => widths <= 2.2 ? widths : 2.2 + 1.8 * (1 - (2.2 / widths) ** 0.25)

// A pair's most drawn eccentricity; more would shrink the picture
const ROUNDER = 0.45
interface Orbit {
    // Astronomical units
    readonly au: number
    readonly eccentricity: number
}
type Known = Omit<Part, 'id' | 'circles'> & { readonly radius: number, readonly mass: number }
interface Plan {
    readonly id: RealId
    readonly stars: readonly Known[]
    readonly orbits: readonly Orbit[]
    readonly pose: Pose
    readonly stream?: number
    readonly swing?: number
    readonly start?: number
}
const castReal = ({ id, stars, orbits, pose, stream, swing = 0, start = 0 }: Plan): Opening => {
    const triple = stars.length > 2
    const widest = 2 * Math.max(...stars.map(({ radius }) => radius))
    const drawn = ({ au, eccentricity }: Orbit, most: number, part: Partial<Center>): Center =>
        center({ ...part, eccentricity: settle('eccentricity', Math.min(most, eccentricity)), distance: settle('distance', squeezeDistance(au * SUN_AU / widest)) })
    const system: System = {
        from: id, stream: stream ?? null,
        bodies: stars.map((star, i) => bodyOf({ ...star, id: 'abc'[i]!, circles: i === 2 ? 'abc' : 'ab' })),
        // A third star's orbit has to clear the pair's, so both are drawn rounder
        centers: triple ? [{ ...drawn(orbits[1]!, 0.15, { id: 'abc', start: 0.1 }), distance: 0 }, { ...drawn(orbits[0]!, 0.2, { circles: 'abc', swing, start }), distance: 1.6 }]
            : [drawn(orbits[0]!, ROUNDER, { swing, start })],
    }
    return { system: triple ? settleLaps(system) : system, pose }
}

const PLANS: readonly Plan[] = [
    {
        id: 'algol', pose: { tilt: -14, tip: 9, pivot: 58 },
        stars: [
            { type: 'star', seed: 5, radius: 2.73, mass: 3.17, choice: starChoice({ kind: 'normal', kelvin: 13_000, luminosity: 0.02, look: 'mommyship', corona: 'Glow', held: { activity: 0, reach: 0.42, outline: 0 } }) },
            { type: 'star', seed: 11, radius: 3.48, mass: 0.7, choice: starChoice({ kind: 'normal', kelvin: 4500, luminosity: 0.2, look: 'mommyship', corona: 'Glow', held: { activity: 0.22, reach: 0.3, outline: 0.015 } }) },
        ],
        orbits: [{ au: 0.062, eccentricity: 0 }],
    },
    {
        id: 'sirius', pose: { tilt: 18, tip: 34, pivot: 20 }, stream: 0,
        stars: [
            { type: 'star', seed: 3, radius: 1.7144, mass: 2.063, choice: starChoice({ preset: 'sirius' }) },
            { type: 'deadStar', seed: 3, radius: 0.008098, mass: 1.018, choice: deadChoice({ preset: 'siriusB' }) },
        ],
        orbits: [{ au: 19.8, eccentricity: 0.59142 }], swing: 60, start: 0.2,
    },
    {
        id: 'alphaCentauri', pose: { tilt: -10, tip: 20, pivot: 0 }, stream: 0,
        stars: [
            { type: 'star', seed: 4, radius: 1.223, mass: 1.0788, choice: starChoice({ kind: 'normal', kelvin: 5748, luminosity: 0.02, look: 'mommyship', corona: 'Streamers', held: { activity: 0.15 } }) },
            { type: 'star', seed: 9, radius: 0.864, mass: 0.9092, choice: starChoice({ kind: 'normal', kelvin: 5154, luminosity: 0.02, look: 'marble', held: { activity: 0.15 } }) },
            { type: 'star', seed: 12, radius: 0.162, mass: 0.1221, choice: starChoice({ preset: 'proxima' }) },
        ],
        orbits: [{ au: 23.299, eccentricity: 0.51947 }, { au: 8700, eccentricity: 0.5 }],
    },
    {
        id: 'albireo', pose: { tilt: 12, tip: 24, pivot: 30 },
        stars: [
            { type: 'star', seed: 8, radius: 58.69, mass: 5.2, choice: starChoice({ kind: 'normal', kelvin: 4358, luminosity: 0.6, look: 'curls', corona: 'Glow', held: { activity: 0.12 } }) },
            { type: 'star', seed: 6, radius: 2.59, mass: 3.7, size: 0.42, choice: starChoice({ kind: 'normal', kelvin: 13_200, luminosity: 0.02, corona: 'Glow', held: { activity: 0 } }) },
        ],
        orbits: [{ au: 4200, eccentricity: 0 }],
    },
    {
        id: 'antares', pose: { tilt: -18, tip: 12, pivot: 40 },
        stars: [
            { type: 'star', seed: 9, radius: 680, mass: 13, choice: starChoice({ kind: 'normal', kelvin: 3660, luminosity: 0.9, look: 'cyclone', corona: 'Bubbly', held: { activity: 0.15, reach: 0.35, outline: 0.1 } }) },
            { type: 'star', seed: 14, radius: 4.8, mass: 6.7, choice: starChoice({ kind: 'normal', kelvin: 18_200, luminosity: 0.02, corona: 'Glow', held: { activity: 0 } }) },
        ],
        orbits: [{ au: 529, eccentricity: 0 }],
    },
    {
        id: 'mira', pose: { tilt: 14, tip: 22, pivot: 300 }, stream: 0.3,
        stars: [
            { type: 'star', seed: 26, radius: 332, mass: 1, choice: starChoice({ preset: 'mira', held: { pulse: 0.5 } }) },
            { type: 'deadStar', seed: 17, radius: 0.015, mass: 0.42, choice: deadChoice({ kind: 'whiteDwarf', kelvin: 14_000 }) },
        ],
        orbits: [{ au: 49, eccentricity: 0.665 }],
    },
    {
        id: 'polaris', pose: { tilt: 10, tip: 26, pivot: 0 },
        stars: [
            { type: 'star', seed: 23, radius: 46.27, mass: 5.13, choice: starChoice({ preset: 'polaris', held: { activity: 0.1 } }) },
            { type: 'star', seed: 31, radius: 1.04, mass: 1.316, choice: starChoice({ kind: 'normal', kelvin: 6350, luminosity: 0.02, held: { activity: 0.1 } }) },
            { type: 'star', seed: 37, radius: 1.38, mass: 1.39, choice: starChoice({ kind: 'normal', kelvin: 6900, luminosity: 0.02, held: { activity: 0.1 } }) },
        ],
        orbits: [{ au: 6.2 / (1 - 0.6354), eccentricity: 0.6354 }, { au: 2400, eccentricity: 0 }],
    },
    {
        id: 'etaCarinae', pose: { tilt: -24, tip: 30, pivot: 70 },
        stars: [
            { type: 'star', seed: 11, radius: 742, mass: 100, choice: starChoice({ preset: 'etaCarinae', held: { reach: 0.9, activity: 0.4 } }) },
            { type: 'star', seed: 45, radius: 19, mass: 55, choice: starChoice({ kind: 'normal', kelvin: 37_200, luminosity: 0.4, corona: 'Glow', held: { activity: 0 } }) },
        ],
        orbits: [{ au: 15.4, eccentricity: 0.9 }], swing: 20, start: 0.15,
    },
]

const cast = new Map<RealId, Opening>()
export const realSystem = (id: RealId): Opening => {
    const known = cast.get(id) ?? castReal(PLANS.find((plan) => plan.id === id)!)
    cast.set(id, known)
    return known
}
