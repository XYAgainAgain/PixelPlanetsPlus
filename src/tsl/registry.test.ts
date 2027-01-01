import { BoxGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu'
import { beforeAll, describe, expect, it } from 'vitest'
import { Color } from '../palette'
import { seededAsh } from './ashSpec'
import { projectVent } from './layers/ventAsh'
import { ATMOSPHERE_ALPHAS, ATMOSPHERE_ODDS, canHaveAtmosphere, seededAtmosphere } from './atmosphereSpec'
import { DEFAULT_KNOBS, KNOB_LIMITS, coverThreshold, createLayerTuning, shownCover } from './knobs'
import { createPlanet, holdWhileBuilding, loadPlanet, stillPhaseAt, stillSpan, stillTurn } from './registry'
import { seededBody } from './seededBody'
import { STAR_MODEL } from './star/model'
import { SEEDED_STAR } from './star/choice'
import { LOOKS } from './star/looks/spec'
import { CORONAS, loopOf, type Loop } from './star/spec'
import type { Place } from './star/motion'
import { PLANETS, type LayerValues, type PlanetTypeId, type PlanetValues } from './values'
import { BONE_DRY, brineLevel } from './layers/playaField'
import { CLEAR } from './planets/terranDry'
import { createNoAtmosphereUniforms } from './planets/noAtmosphere'
import { createLavaWorldUniforms } from './planets/lavaWorld'
import { createIceWorldUniforms } from './planets/iceWorld'
import { createLegacyStarUniforms, setLegacyStarCustomTime, updateLegacyStarTime } from './planets/legacyStar'
import { createIslandsUniforms, setIslandsCustomTime, updateIslandsTime } from './planets/islands'
import { createLegacyBlackHoleUniforms, setLegacyBlackHoleCustomTime, updateLegacyBlackHoleTime } from './planets/legacyBlackHole'
import { createGalaxyUniforms, setGalaxyCustomTime, updateGalaxyTime } from './planets/galaxy'
import { createLegacyRingedGasGiantUniforms, setLegacyRingedGasGiantCustomTime, updateLegacyRingedGasGiantTime } from './planets/legacyRingedGasGiant'
import { createFungal } from './planets/fungal'
import { createGasGiantUniforms, setGasGiantCustomTime, updateGasGiantTime } from './planets/gasGiant'
import { loadModel, modelOf } from './star/family'
import { createStar } from './planets/star'
import { createDeadStar } from './planets/deadStar'

beforeAll(async () => { await Promise.all([loadPlanet('star'), loadPlanet('fungal'), loadModel('deadStar'), loadPlanet('blackHole'), loadPlanet('legacyBlackHole')]) })

describe('planet runtime', () => {
    it('keeps the ash mesh between lava and atmosphere, updates it in place, and removes it when off', () => {
        const knobs = { ...DEFAULT_KNOBS, atmosphere: true, ash: { on: true } }
        const planet = createPlanet('Lava World', 42, knobs)
        const find = (name: string) => planet.group.children.find((child) => child.name === name)!
        const ash = find('Ash & Smoke')
        expect(ash.renderOrder).toBeGreaterThan(4)
        expect(ash.renderOrder).toBeLessThan(find('Atmosphere').renderOrder)
        planet.setKnobs({ ...knobs, ash: { on: true, amount: 0.5, hidden: true } })
        expect(find('Ash & Smoke')).toBe(ash)
        expect(planet.ashLayer()?.visible).toBe(false)
        planet.setKnobs({ ...knobs, ash: { on: false } })
        expect(planet.ashLayer()).toBeNull()
        expect(ash.parent).toBeNull()
        planet.dispose()
    })

    it('keeps the existing ash mesh on reseed even when the new seed has ash off', () => {
        let offSeed = 1
        while (seededAsh('lavaWorld', offSeed).on) offSeed += 1
        const planet = createPlanet('Lava World', 42, { ...DEFAULT_KNOBS, ash: { on: true } })
        const ash = planet.group.children.find((child) => child.name === 'Ash & Smoke')!
        expect(ash).toBeDefined()
        planet.reseed(offSeed)
        expect(planet.group.children.find((child) => child.name === 'Ash & Smoke')).toBe(ash)
        planet.setKnobs(DEFAULT_KNOBS)
        expect(planet.ashLayer()).toBeNull()
        expect(ash.parent).toBeNull()
        planet.dispose()
    })

    it('draws a layer at its order, and gives a following layer the eye it names', () => {
        for (const { name, layers } of Object.values(PLANETS) as PlanetValues[]) {
            for (const { colors, darkColors, follows } of layers.filter((layer) => layer.follows !== undefined)) {
                expect(layers.some(({ node, follows: next }) => node === follows && (next === undefined || next === follows)), `${name}: ${follows}`).toBe(true)
                expect(colors.length + (darkColors?.length ?? 0), name).toBe(0)
            }
        }
        const layers = PLANETS.islands.layers as unknown as LayerValues[]
        const original = [...layers]
        layers[0] = { ...original[0]!, order: 2 }
        layers[2] = { ...original[2]!, order: 0, follows: original[1]!.node }
        try {
            const planet = createPlanet('Archipelago World', 1)
            const [water, land, clouds] = planet.group.children
            expect([water, land, clouds].map((layer) => layer!.renderOrder)).toEqual([4, 2, 0])
            planet.setLayerVisible(1, false)
            planet.setLayerVisible(2, true)
            expect([water, land, clouds].map((layer) => layer!.visible)).toEqual([true, false, false])
            planet.setLayerVisible(1, true)
            expect(clouds!.visible).toBe(true)
            planet.dispose()
        } finally {
            layers.splice(0, layers.length, ...original)
        }
    })

    it('frees a mesh added after the planet was made, once its shader build ends', async () => {
        const planet = createPlanet('Archipelago World', 1)
        const late = new Mesh(new BoxGeometry(), new MeshBasicNodeMaterial())
        planet.group.children[0]!.add(late)
        let freed = 0
        late.geometry.addEventListener('dispose', () => { freed += 1 })
        let finish = (): void => {}
        holdWhileBuilding(late, new Promise((resolve) => { finish = resolve }))
        planet.dispose()
        await Promise.resolve()
        expect(freed).toBe(0)
        finish()
        await new Promise((resolve) => { setTimeout(resolve) })
        expect(freed).toBe(1)
    })

    it.each(['Star', 'Dead Star'])('holds the surface, rings, and Disk of a %s still under Rotation and Churn drags, and in its link', (name) => {
        const dead = name === 'Dead Star'
        const model = modelOf(dead ? 'deadStar' : 'star')
        const make = dead ? createDeadStar : createStar
        const knobsWith = (held: object, more: object = {}) => ({ ...DEFAULT_KNOBS, [dead ? 'dead' : 'star']: { ...model.seeded, held }, ...more })
        const body = make(1, (_, drop) => { drop() })
        const { star, ringStar } = body
        const { place, ringClock } = star
        const pictureOf = ({ ringStar: { clocks } }: Pick<typeof body, 'ringStar'>, { phase, spin }: Place, { turns, churns }: Loop, at: number): number[] =>
            [turns * (at + phase) + spin, churns * (at + phase), ...clocks(at).map((clock) => clock / 20)]
        const expectSame = (now: readonly number[], was: readonly number[]): void => { now.forEach((value, i) => { expect(Math.cos((value - was[i]!) * 2 * Math.PI)).toBeCloseTo(1, 9) }) }
        body.reseed(null, 1)
        const drags = [{ churn: 9, rotation: -3 }, { churn: 9, rotation: 0 }, { churn: 2, rotation: 0.8 }, { churn: 3, rotation: -5 }, { churn: 0, rotation: 2 }]
        let held: object = { churn: 4, rotation: 1.5 }
        body.onKnobs(knobsWith(held))
        star.setRingClock([3.25, 7.5])
        drags.forEach((next, i) => {
            const at = 0.4 + i * 143.21
            body.updateTime(null, at)
            const loopNow = () => loopOf(model.rest(1, { ...model.seeded, held } as never).knobs)
            const was = pictureOf(body, place(), loopNow(), at)
            body.onKnobs(knobsWith(held = next))
            const now = pictureOf(body, place(), loopNow(), at)
            // A star that stops churning has no churn to hold
            if (!loopNow().churns) now[1] = was[1]!
            expectSame(now, was)
            const opened = make(1, (_, drop) => { drop() })
            opened.reseed(null, 1)
            opened.onKnobs(knobsWith(held))
            opened.star.setRingClock(ringClock())
            const saved = at + place().phase
            const there = pictureOf(opened, { phase: 0, spin: place().spin }, loopNow(), saved)
            expectSame(there, pictureOf(body, place(), loopNow(), at))
            opened.dispose()
        })
        expect(ringStar.clocks(5)[0]).toBe(8.25)
        body.dispose()
    })

    it('frees the looks a star wore long ago', () => {
        const planet = createPlanet('Star', 1)
        const meshes = (): number => {
            let count = 0
            planet.group.traverse((object) => { if (object instanceof Mesh) count += 1 })
            return count
        }
        for (const { id } of LOOKS) for (const corona of CORONAS) planet.setKnobs({ ...DEFAULT_KNOBS, star: { ...SEEDED_STAR, look: id, corona }, rings: [STAR_MODEL.disk(1)] })
        // The star's 16, its rings' depth quad, and the scale buddy
        expect(meshes()).toBeLessThanOrEqual(18)
        planet.dispose()
    })

    it('projects vents onto the radius-0.5 sphere across tip angles', () => {
        const samples = [
            { x: 0, y: 0.1, phase: 0.25 },
            { x: 0.35, y: -0.14, phase: 0.5 },
            { x: -0.8, y: 0.12, phase: 0.75 },
        ]
        for (const degrees of [0, 45, 90]) {
            for (const vent of samples) {
                for (const cycle of [0, 0.3, 0.7]) {
                    const [x, y, z, phase] = projectVent(vent, cycle, degrees)
                    expect(x * x + y * y + z * z).toBeCloseTo(0.25, 12)
                    expect(phase).toBe(vent.phase)
                }
            }
        }
    })

    it('keeps translucent palette slots translucent when a hex palette is applied', () => {
        for (const name of ['Archipelago World', 'Evaporite World', 'Gas Giant'] as const) {
            const planet = createPlanet(name, 1)
            const alphas = planet.palette.colors().map((color) => color.a)
            expect(alphas.slice(-3)).toEqual([...ATMOSPHERE_ALPHAS])
            planet.palette.setColors(planet.palette.colors().map((color) => Color.fromHex(color.toHex())))
            expect(planet.palette.colors().map((color) => color.a)).toEqual(alphas)
            planet.palette.randomize()
            expect(planet.palette.colors().map((color) => color.a)).toEqual(alphas)
            planet.reseed(2)
            expect(planet.palette.colors().map((color) => color.a)).toEqual(alphas)
            planet.dispose()
        }
    })

    it('builds the atmosphere mesh only when on and draws presence from each type\'s odds', () => {
        const wet = createPlanet('Temperate World', 1)
        expect(wet.group.children.some((child) => child.name === 'Atmosphere')).toBe(false)
        wet.setKnobs({ ...DEFAULT_KNOBS, atmosphere: true })
        expect(wet.group.children.some((child) => child.name === 'Atmosphere')).toBe(true)
        wet.setKnobs(DEFAULT_KNOBS)
        expect(wet.group.children.some((child) => child.name === 'Atmosphere')).toBe(false)
        wet.dispose()

        const islands = createPlanet('Archipelago World', 1)
        expect(islands.group.children.some((child) => child.name === 'Atmosphere')).toBe(true)
        islands.setKnobs({ ...DEFAULT_KNOBS, atmosphere: false })
        expect(islands.group.children.some((child) => child.name === 'Atmosphere')).toBe(false)
        islands.dispose()

        for (const type of Object.keys(PLANETS) as PlanetTypeId[]) {
            let hits = 0
            for (let seed = 1; seed <= 2000; seed += 1) {
                const present = seededAtmosphere(type, seed)
                if (seed <= 20) expect(seededBody(type, seed).atmosphere).toBe(present)
                if (present) hits += 1
            }
            if (!canHaveAtmosphere(type)) expect(hits).toBe(0)
            else if (type === 'islands') expect(hits).toBe(2000)
            else expect(hits / 2000).toBeCloseTo(ATMOSPHERE_ODDS[type]!, 1)
        }
    })

    it('keeps a pinned cover across rerolls and hands it back to the seed when released', () => {
        const planet = createPlanet('Archipelago World', 1)
        const seeded = planet.cover()
        planet.setKnobs({ ...DEFAULT_KNOBS, cover: 0.9 })
        planet.reseed(2)
        expect(planet.cover()).toBe(0.9)
        planet.setKnobs(DEFAULT_KNOBS)
        expect(planet.cover()).toBe(createPlanet('Archipelago World', 2).cover())
        expect(planet.cover()).not.toBe(seeded)
    })

    it('recolors a world whose seed picks its colors on a reroll, unless the colors were edited', () => {
        const planet = createPlanet('Evaporite World', 1)
        const colors = () => planet.palette.colors().map((color) => color.toHex())
        const first = colors()
        planet.reseed(2)
        const second = colors()
        expect(second).not.toEqual(first)
        const rimEdited = [...planet.palette.colors().slice(0, -3), Color.fromHex('#ff00ff'), ...planet.palette.colors().slice(-2)]
        planet.palette.setColors(rimEdited)
        planet.reseed(1)
        expect(colors().slice(0, -3)).toEqual(first.slice(0, -3))
        expect(colors().slice(-3)).toEqual(['#ff00ff', ...second.slice(-2)])
        planet.palette.reset()
        expect(colors()).toEqual(first)
        planet.reseed(2)
        planet.palette.setColors([Color.fromHex('#123456'), ...planet.palette.colors().slice(1)])
        const edited = colors()
        planet.reseed(1)
        expect(colors()).toEqual(edited)
        planet.palette.reset()
        expect(colors()).toEqual(first)
        planet.dispose()
    })

    it('renders the seeded threshold exactly when its shown cover is pinned', () => {
        for (const threshold of [0.546, 0.47123456, 0.3549999]) {
            expect(coverThreshold(shownCover(threshold), threshold)).toBe(threshold)
            expect(coverThreshold(null, threshold)).toBe(threshold)
        }
        expect(coverThreshold(1, 0.5)).toBe(0)
        expect(coverThreshold(0.25, 0.5)).toBe(0.75)
    })

    it('makes features bigger with scale and keeps every noise lattice at one cell or more', () => {
        for (const planet of Object.values(PLANETS)) {
            const layers: readonly LayerValues[] = planet.layers
            const tuning = createLayerTuning(layers)
            tuning.set({ ...DEFAULT_KNOBS, scale: 2 }, true)
            tuning.layers.forEach(({ size }, index) => { if (size !== undefined) expect(size).toBeCloseTo(layers[index]!.size! / 2, 3) })
            tuning.set({ ...DEFAULT_KNOBS, scale: KNOB_LIMITS.scale[1] }, true)
            for (const { size } of tuning.layers) if (size !== undefined) expect(Math.round(size)).toBeGreaterThanOrEqual(1)
        }
    })

    it.each([-2, -1, 1, 3])('keeps every fbm layer at its default mean at detail %i', detail => {
        const mean = (octaves: number): number => (1 - 2 ** -octaves) / 2
        for (const planet of Object.values(PLANETS)) {
            const layers: readonly LayerValues[] = planet.layers
            const tuning = createLayerTuning(layers)
            tuning.set({ ...DEFAULT_KNOBS, detail }, true)
            tuning.layers.forEach(({ octaves, noise }, index) => {
                if (octaves !== undefined && noise) expect(mean(octaves) + noise.octaveBias!.value).toBeCloseTo(mean(layers[index]!.octaves!), 10)
            })
        }
    })

    it('clears the field at Cover 0 even at the most Detail', () => {
        const detail = KNOB_LIMITS.detail[1]
        const terranDry: readonly LayerValues[] = PLANETS.terranDry.layers
        const dry = createLayerTuning(terranDry)
        dry.set({ ...DEFAULT_KNOBS, detail }, true)
        const dust = dry.layers[1]
        expect(CLEAR).toBeGreaterThan(1 - 2 ** -dust.octaves! + dust.noise!.octaveBias!.value)
        // evaporite.ts sets swing from the base octaves, but the shader divides by the tuned ones
        const base = PLANETS.evaporite.layers[0].octaves
        const spread = (roughness: number, octaves: number): number => {
            const weights = Array.from({ length: octaves }, (_, octave) => roughness ** octave)
            return weights.reduce((sum, weight) => sum + weight) / Math.hypot(...weights)
        }
        for (let roughness = 0.35; roughness <= 0.68; roughness += 0.01) {
            expect(brineLevel(BONE_DRY)).toBeLessThan(-0.5 * spread(roughness, base + detail) / spread(roughness, base))
        }
    })

    it('keeps layers on one surface locked together and flares looping across the whole Scale range', () => {
        const pairs = [[createNoAtmosphereUniforms(1).tuning, 2], [createLavaWorldUniforms(1).tuning, 3], [createIceWorldUniforms(1).tuning, 2]] as const
        const star = createLegacyStarUniforms(1)
        const [low, high] = KNOB_LIMITS.scale
        for (let hundredths = Math.round(low * 100); hundredths <= high * 100; hundredths++) {
            const knobs = { ...DEFAULT_KNOBS, scale: hundredths / 100 }
            for (const [tuning, count] of pairs) {
                tuning.set(knobs, true)
                const ratios = tuning.layers.slice(0, count).map(({ size }) => Math.round(size!) / size!)
                for (const ratio of ratios) expect(ratio).toBeCloseTo(ratios[0]!, 12)
            }
            star.tuning.set(knobs, true)
            setLegacyStarCustomTime(star, 1)
            const flares = star.tuning.layers[2]
            const period = Math.max(Math.round(flares.size), 2)
            const periods = star.flares.time.value * flares.timeSpeed * 1.5 / period
            expect(periods).toBeCloseTo(Math.round(periods), 9)
        }
    })

    it('rebuilds shaders once per drag and returns to the constant ones when it settles at the defaults', () => {
        const planet = createPlanet('Archipelago World', 1)
        const material = () => (planet.group.children[1] as unknown as { material: unknown }).material
        const original = material()
        planet.setKnobs({ ...DEFAULT_KNOBS, scale: 2 }, false)
        const live = material()
        expect(live).not.toBe(original)
        planet.setKnobs(DEFAULT_KNOBS, false)
        planet.setKnobs({ ...DEFAULT_KNOBS, detail: 3 }, false)
        expect(material()).toBe(live)
        planet.setKnobs(DEFAULT_KNOBS)
        expect(material()).not.toBe(live)
    })

    it('rebuilds shaders only when a reroll crosses seed 1,000', () => {
        const planet = createPlanet('Legacy Star', 999)
        const material = () => (planet.group.children[1] as unknown as { material: unknown }).material
        const godot = material()
        planet.reseed(1)
        expect(material()).toBe(godot)
        planet.reseed(1000)
        const seeded = material()
        expect(seeded).not.toBe(godot)
        planet.reseed(999_999)
        expect(material()).toBe(seeded)
        const hexes = () => planet.palette.colors().map((color) => color.toHex())
        planet.reseed(2)
        planet.palette.setColors([Color.fromHex('#123456'), ...planet.palette.colors().slice(1)])
        const edited = hexes()
        planet.reseed(3)
        expect(hexes()).toEqual(edited)
        planet.palette.reset()
        expect(hexes()).toEqual(createPlanet('Legacy Star', 3).palette.colors().map((color) => color.toHex()))
        expect(hexes()).not.toEqual(createPlanet('Legacy Star', 2).palette.colors().map((color) => color.toHex()))
    })

    it('spans one export loop of the main motion with each still turn, a whole number of times in 1,000', () => {
        const islands = createIslandsUniforms(1)
        const star = createLegacyStarUniforms(1)
        const blackHole = createLegacyBlackHoleUniforms(1)
        const galaxy = createGalaxyUniforms(1)
        const ringed = createLegacyRingedGasGiantUniforms(1)
        const gas = createGasGiantUniforms()
        const fungal = createFungal(1)
        const cases = [
            ['islands', (t: number) => updateIslandsTime(islands, t), (p: number) => setIslandsCustomTime(islands, p), () => islands.land.time.value],
            ['legacyStar', (t: number) => updateLegacyStarTime(star, t), (p: number) => setLegacyStarCustomTime(star, p), () => star.surface.time.value],
            ['legacyBlackHole', (t: number) => updateLegacyBlackHoleTime(blackHole, t), (p: number) => setLegacyBlackHoleCustomTime(blackHole, p), () => blackHole.disk.time.value],
            ['galaxy', (t: number) => updateGalaxyTime(galaxy, t), (p: number) => setGalaxyCustomTime(galaxy, p), () => galaxy.galaxy.time.value],
            ['legacyRingedGasGiant', (t: number) => updateLegacyRingedGasGiantTime(ringed, t), (p: number) => setLegacyRingedGasGiantCustomTime(ringed, p), () => ringed.gasLayers.time.value],
            ['gasGiant1', (t: number) => updateGasGiantTime(gas, t), (p: number) => setGasGiantCustomTime(gas, p), () => gas.turn.value],
            ['fungal', (t: number) => fungal.updateTime(0, t, 0.3), (p: number) => fungal.setCustomTime(0, p, 0.3), () => fungal.uniforms.turn.value],
        ] as const
        for (const [type, live, loop, time] of cases) {
            live(stillSpan(type))
            const atSpan = time()
            loop(1)
            expect(atSpan).toBeCloseTo(time(), 9)
        }
        for (const type of Object.keys(PLANETS) as PlanetTypeId[]) expect(1000 / stillSpan(type) % 1).toBeCloseTo(0, 9)
    })

    it('runs a Fungal World\'s pulse head first either way, on at rest, and still through a change of way', () => {
        const planet = createFungal(1)
        const pulse = () => planet.uniforms.phase.value
        const before = planet.revision()
        planet.pulse(false, 10)
        planet.updateTime(0, 0)
        expect(pulse()).toBeCloseTo(0.25, 9)
        expect(planet.uniforms.turn.value).toBe(0)
        expect(planet.revision()).toBeGreaterThan(before)
        planet.updateTime(0, 7)
        const shown = pulse()
        planet.pulse(true, 2 * 7)
        planet.updateTime(0, 7)
        expect(pulse()).toBeCloseTo(shown, 9)
        planet.updateTime(0, 6)
        expect(pulse()).toBeCloseTo(shown + 1 / 40, 9)
        planet.setCustomTime(0, 1)
        expect([pulse(), planet.uniforms.turn.value]).toEqual([0, 0])
        planet.setCustomTime(0, 0.9)
        expect(pulse()).toBeCloseTo(0.1, 9)
        planet.dispose()
    })

    it('keeps a still phase in its turn through the slider and back, up to the top end', () => {
        for (const span of [1, 50, 250, 1000 / 89]) {
            for (const phase of [0, 7.3, 7.3333, 22.4719, 22.472, 999.9999, span, 3 * span]) {
                const exact = Math.round(phase * 1e4) / 1e4
                const { turn, position } = stillTurn(exact, span)
                expect(position).toBeGreaterThanOrEqual(0)
                expect(position).toBeLessThan(1)
                expect(stillPhaseAt(turn, position, span)).toBe(exact)
                const top = stillPhaseAt(turn, 1, span)
                expect(top).toBeGreaterThanOrEqual(exact)
                expect(stillTurn(top, span).turn).toBe(turn)
            }
            expect(stillTurn(1000, span)).toEqual({ turn: 0, position: 0 })
        }
    })
})
