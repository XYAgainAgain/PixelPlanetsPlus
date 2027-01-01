import { beforeAll, describe, expect, it } from 'vitest'
import { createPlanet, holdWhileBuilding, loadPlanet } from '../registry'
import { DEFAULT_KNOBS } from '../settings'
import { SEEDED_DEAD } from '../deadStar/choice'
import { SEEDED_STAR } from '../star/choice'
import { createStarCore } from '../star/core'
import { Mesh, type BufferGeometry, type Material } from 'three/webgpu'
import { groupFrame } from './systems'
import { REAL_NAMES } from './realNames'
import { realSystem } from './realSystems'
import { rollGroup } from './roll'
import { center } from './stories'
import { REAL_IDS, type Body, type Center, type System } from './system'

const body = (id: string, part: Partial<Body> = {}): Body => ({ id, type: 'star', seed: id.charCodeAt(0), choice: SEEDED_STAR, radius: 1, mass: 1, size: null, circles: 'ab', ...part })
const system = (bodies: readonly Body[], centers: readonly Center[]): System => ({ from: 'twins', bodies, centers, stream: 0 })
const [a, b] = [body('a'), body('b', { radius: 0.3 })]
const pair = system([a, b], [center()])
const triple = system([a, b, body('c', { circles: 'abc' })], [center({ id: 'abc', distance: 0 }), center({ circles: 'abc', laps: 3 })])

beforeAll(() => loadPlanet('star', [], triple))

const meshesOf = (planet: ReturnType<typeof createPlanet>): Mesh[] => {
    const meshes: Mesh[] = []
    planet.group.traverse((object) => { if (object instanceof Mesh) meshes.push(object) })
    return meshes
}

const arrived = async (...files: readonly Promise<unknown>[]): Promise<void> => {
    await Promise.all(files)
    await new Promise((resolve) => { setTimeout(resolve) })
}

describe('a group of stars', () => {
    it('comes with about 1 seed in 8 and 3 stars with 1 in 40, but not with an opening seed', () => {
        const rolled = Array.from({ length: 40_000 }, (_, seed) => rollGroup(seed)).filter((each) => each !== null)
        const share = (count: number): number => count / 40_000
        expect(share(rolled.length)).toBeCloseTo(1 / 8, 2)
        expect(share(rolled.filter(({ shape }) => shape !== 'pair').length)).toBeCloseTo(1 / 40, 2)
        // Mirrors OPENING_SEEDS in main.ts
        expect([6942069, 21].map(rollGroup)).toEqual([null, null])
    })

    it('names each real system after the seed of its first star', () => {
        for (const id of REAL_IDS) expect(realSystem(id).system.bodies[0]).toMatchObject({ type: 'star', seed: REAL_NAMES[id].seed })
    })

    it('gives every star a frame in steps of 16, inside a picture that is one too', () => {
        for (const each of [pair, triple, system([a, b, body('c')], [center({ shape: 'eight', distance: 1.4 })])]) for (const pixels of [13, 128, 333, 1024]) {
            const { cells, stars } = groupFrame(each, pixels)
            expect([cells, ...stars.map((star) => star.cells)].map((size) => size % 16)).toEqual([cells, ...stars].map(() => 0))
        }
    })

    it('frees a star that leaves only after its shader builds, and keeps the others', async () => {
        const planet = createPlanet('Star', a.seed, { ...DEFAULT_KNOBS, group: triple })
        for (const mesh of planet.star!.hidden!()) mesh.visible = false
        const before = meshesOf(planet)
        let finish = (): void => {}
        for (const mesh of before) holdWhileBuilding(mesh, new Promise((resolve) => { finish = ((next) => () => { next(); resolve() })(finish) }))
        const partsOf = (meshes: readonly Mesh[]) => new Set(meshes.flatMap(({ geometry, material }) => [geometry, material as Material]))
        const freed: (BufferGeometry | Material)[] = []
        for (const part of partsOf(before)) (part as Material).addEventListener('dispose', () => { freed.push(part) })
        planet.setKnobs({ ...DEFAULT_KNOBS, group: { ...triple, bodies: pair.bodies, centers: pair.centers } })
        const gone = before.filter((mesh) => !meshesOf(planet).includes(mesh))
        expect(gone.length).toBeGreaterThan(0)
        await Promise.resolve()
        expect(freed).toEqual([])
        finish()
        await new Promise((resolve) => { setTimeout(resolve) })
        expect(freed.length).toBe(partsOf(gone).size)
        expect(new Set(freed)).toEqual(partsOf(gone))
        planet.dispose()
    })

    it('swaps the look of its gas whole, and attaches nothing once it is disposed', async () => {
        const dwarf = body('b', { type: 'deadStar', choice: { ...SEEDED_DEAD, kind: 'whiteDwarf' }, radius: 0.01 })
        const feeder: System = { ...system([a, dwarf], [center({ distance: 1.2 })]), stream: 0.5 }
        await loadPlanet('star', [], feeder)
        expect(groupFrame(feeder, 64).burster).toBe(1)
        const planet = createPlanet('Star', a.seed, { ...DEFAULT_KNOBS, group: feeder })
        planet.updateTime(0.1)
        planet.star!.arrange!()
        await arrived(import('./novas/blast'))
        planet.star!.arrange!()
        expect(meshesOf(planet).length).toBeGreaterThan(20)
        const built = new Set(meshesOf(planet))
        const shown = (): Mesh[] => meshesOf(planet).filter(({ visible }) => visible)
        const before = shown()
        planet.setKnobs({ ...DEFAULT_KNOBS, group: { ...feeder, streamLook: 'braid', novaLook: 'plain' } })
        await arrived(import('./streams/braid'), import('./novas/plain'))
        expect(meshesOf(planet).filter((mesh) => !built.has(mesh)).length).toBeGreaterThan(4)
        planet.star!.arrange!((mesh) => built.has(mesh))
        expect(shown()).toEqual(before)
        planet.star!.arrange!()
        expect(shown()).not.toEqual(before)

        let finish = (): void => {}
        holdWhileBuilding(before[0]!, new Promise((resolve) => { finish = resolve }))
        planet.setKnobs({ ...DEFAULT_KNOBS, group: { ...feeder, novaLook: 'petals' } })
        planet.dispose()
        const left = meshesOf(planet).length
        await arrived(import('./novas/petals'))
        expect(meshesOf(planet).length).toBe(left)
        finish()
    })

    it('holds a star still through a live edit, and as its partner locks it and lets it go, but never moves it for an export', () => {
        const core = createStarCore('star', 5)
        const knobs = (churn: number) => ({ ...DEFAULT_KNOBS, star: { ...SEEDED_STAR, held: { churn, rotation: 2 } } })
        core.setLoop(30, { phase: 0, live: true, fresh: true })
        core.setKnobs(knobs(4), { phase: 0, live: true, fresh: true })
        core.setKnobs(knobs(9), { phase: 0.37, live: false, fresh: false })
        expect(core.place()).toEqual({ phase: 0, spin: 0 })
        core.setKnobs(knobs(4), { phase: 0.37, live: true, fresh: false })
        expect(core.place().phase).not.toBe(0)

        const clock = { phase: 0.37, live: true, fresh: false }
        const turn = (held?: number): number => { const { star, phase } = core.picture(clock, { dither: 'off', tilt: 0, held }); return (star.pivot / 360 + phase + 9) % 1 }
        const free = turn()
        core.setLock(null, 0.81, clock)
        expect(turn(0.81)).toBeCloseTo(free, 6)
        core.setKnobs({ ...DEFAULT_KNOBS, star: { ...SEEDED_STAR, held: { rotation: 6 } } }, clock)
        expect(turn(0.81)).toBeCloseTo(free, 6)
        core.setLock(0.81, null, clock)
        expect(turn()).toBeCloseTo(free, 6)
    })

    it('fits a pair whose laps line up with the samples of its frame', () => {
        const fast = (laps: number, swing: number) => groupFrame(system(triple.bodies, [triple.centers[0]!, center({ circles: 'abc', eccentricity: 0.5, distance: 3, laps, swing })]), 100).span
        const spans = [0, 90, 180, 270].map((swing) => fast(360, swing))
        expect(Math.max(...spans) - Math.min(...spans)).toBeLessThan(1e-4)
        expect(spans[0]).toBeGreaterThanOrEqual(fast(7, 0) * 0.99)
        // No sample of the loop lands on this pair's closest pass
        const passes = [0, 1 / 18].map((start) => groupFrame(system(triple.bodies, [triple.centers[0]!, center({ circles: 'abc', eccentricity: 0.6, distance: 0, laps: 10, start })]), 100).stars[0]!.length)
        expect(passes[1]).toBeCloseTo(passes[0]!, 1)
    })
})
