import { beforeAll, describe, expect, it } from 'vitest'
import { Color } from '../palette'
import { PLANETS, type PlanetTypeId } from '../tsl/values'
import {
    ISLANDS_ATMOSPHERE_COLORS, RIM_FLOORS, atmosphereColorsFor, canHaveAtmosphere, rimContrast,
} from '../tsl/atmosphereSpec'
import { toLch } from '../tsl/oklch'
import { createPlanet, loadPlanet } from '../tsl/registry'
import { DEFAULT_DITHER, DEFAULT_KNOBS, DEFAULT_LOOK, defaultLight } from '../tsl/settings'
import { SEEDED_STAR, settingsOf } from '../tsl/star/choice'
import { PRESETS } from '../tsl/star/presets'
import { resolveStar } from '../tsl/star/spec'
import { FACTS, SHARE_TYPES, abilitiesOf, defaultColors, layerNames, randomPalettes, seededCover, standingLight } from './planets'

beforeAll(async () => { await Promise.all([loadPlanet('star'), loadPlanet('deadStar'), loadPlanet('fungal'), loadPlanet('pulsar'), loadPlanet('blackHole'), loadPlanet('legacyBlackHole')]) })

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`

const FROZEN: [PlanetTypeId, [number, number] | null, string, string][] = [
    ['islands', [-1100, -1100], '#92e8c0#4fa4b8#2c354d#c8d45d#63ab3f#2f5753#283540#dfe0e8#a3a7c2#686f99#404973#add8e6#007fff#000080',
        '#743d3d#5d3e31#463924#5e9ac2#475d92#2f2f61#1f1831#f0eef3#e3dde6#daccda#cebbc8#ac8b8a#735554#432c2b'],
    ['terranWet', [-1100, -1100], '#63ab3f#3b7d4f#2f5753#283540#4fa4b8#404973#f5ffe8#dfe0e8#686f99#404973',
        '#5e9ac2#475d92#2f2f61#1f1831#743d3d#3a2f1e#f0eef3#e3dde6#daccda#cebbc8'],
    ['terranDry', [-1000, -2000], '#ff8933#e64539#ad2f45#52333f#3d2936#ffd9ad#f0a373#b35c52#5e3b40',
        '#3be734#2c9435#3b4b3a#461d38#330a27#a7f4a4#6ced67#4f5d4e#461d38'],
    ['noAtmosphere', [-2500, -2500], '#a3a7c2#4c6885#3a3f5e#4c6885#3a3f5e',
        '#57cf52#5b4e55#532046#5b4e55#532046'],
    ['gasGiant1', [-3400, -3200], '#ffe9dc#f0ceab#c4a974#8a7e4e#575636#313323#85ccff#4eb5cc',
        '#e6ffd7#adf0a2#69c46f#458a59#315744#21332e#ff85fe#a44ecc'],
    ['legacyGasGiant', [-2500, -2500], '#3b2027#3b2027#000000#21181b#f0b541#cf752b#ab5130#7d3833',
        '#034300#002e03#041a06#090c08#b892aa#b06397#924079#562348'],
    ['legacyRingedGasGiant', [-6000, -2000], '#eec39a#d9a066#8f563b#663931#45283c#222034#eec39a#b37a50#8f563b#553036#322337#222034',
        '#32ff2a#20be2b#2b7433#44373b#54103e#4d0035#32ff2a#20be2b#2b7433#44373b#54103e#4d0035'],
    ['iceWorld', [-2000, -2000], '#faffff#c7d4e1#928fb8#4fa4b8#4c6885#3a3f5e#e1f2ff#c0e3ff#5e70a5#404973',
        '#5e9ac2#3f5382#201f41#743d3d#4d3828#272314#f0eef3#e3dde6#daccda#cebbc8'],
    ['lavaWorld', [-2000, -2000], '#8f4d57#52333f#3d2936#52333f#3d2936#ff8933#e64539#ad2f45',
        '#4ea6e2#345197#1a1a4b#345197#1a1a4b#cfbadf#947c95#4a3e46'],
    ['asteroid', [-4200, -4200], '#a3a7c2#4c6885#3a3f5e',
        '#57cf52#5b4e55#532046'],
    ['legacyAsteroid', [-5000, -5000], '#a3a7c2#4c6885#3a3f5e',
        '#57cf52#5b4e55#532046'],
    ['legacyBlackHole', null, '#272736#ffffeb#ed7b39#ffffeb#fff540#ffb84a#ed7b39#bd4035',
        '#272736#dbffd9#a93383#dbffd9#9de1a4#908b8a#a93383#ad047c'],
    ['galaxy', null, '#ffffeb#ffe98d#b5e066#65a566#395d64#32394d#322947',
        '#859694#85ac7a#afc7bb#c1c4c6#949665#404d0f#322947'],
    ['legacyStar', null, '#ffffe4#f5ffe8#ffd832#ff823b#7c191a#ffd832#f5ffe8',
        '#f0f2f2#f0f2f2#85ac78#88ab8a#7d888c#85ac78#f0f2f2'],
    ['evaporite', [-1600, -1800], '#ffeee6#e0b8b4#75587a#fae49a#c8b67b#c8ebd6#a0bcab#d7b1ad#b89794#f5d283#cc9549#a87339#654230#33263a#e5b084#a0b3ae#ab8897#ffeee6#ffe45a#eea12c#a9531f#86ead0#2aa9a4#17596f#2b2031',
        '#ffeee6#e0b8b4#75587a#9aa2fa#7b82c8#e6ebc8#b8bca0#d7b1ad#b89794#f58385#cc495a#a8394e#653044#26273a#a198c8#adb384#ab8897#ffeee6#5a5dff#2c5dee#1f61a9#b9ea86#4ea92a#176f17#202131'],
    ['fungal', [-1800, -1600], '#4d4281#282b64#12163b#7f497c#552c62#261238#a35961#763449#371025#b3722b#894307#401101#145276#012439#010e18#a7dddc#65a8a8#013c4d#b5fefd#20dfdf#0d8392#10b3c3#fde1fa#edb413#3dbd4c#0bb0fb#feecd3#f5d5b0',
        '#442f84#211a6b#101044#0e539d#182e7b#121347#0e7381#024c5f#022231#af4a93#792679#340643#035a52#002824#010f0d#bfdab8#84a67d#063f30#cefec4#7fe06a#1e8a50#58b575#dfedff#f3549c#ed7e0c#0fd4b7#feecd3#f5d5b0'],
]

// Layers, then the cover seed 42 gives
const FROZEN_REST: Record<PlanetTypeId, readonly [string, number | null]> = {
    islands: ['Water Land Cloud', 45],
    terranWet: ['Land Cloud', 64],
    terranDry: ['Land Dust', 33],
    noAtmosphere: ['Ground Craters', 47],
    gasGiant1: ['Clouds', 39],
    legacyGasGiant: ['Cloud Cloud2', 71],
    legacyRingedGasGiant: ['GasLayers Ring', 61],
    iceWorld: ['Land Lakes Clouds', 45],
    lavaWorld: ['Land Craters LavaRivers', 26],
    asteroid: ['Asteroid', 50],
    legacyAsteroid: ['Asteroid', 58],
    legacyBlackHole: ['BlackHole Disk', 76],
    galaxy: ['Galaxy', 45],
    star: ['Surface Corona Prominences CoronaBack', 0],
    legacyStar: ['Blobs Star StarFlares', 61],
    deadStar: ['Surface Glow Field', 0],
    evaporite: ['SaltFlats Cracks Terraces Brine', 26],
    fungal: ['Ground Pools Mycelia Caps', 51],
    pulsar: ['Pulsar', null],
    blackHole: ['Shadow Disk PhotonRing Jets', null],
}

const withFrozenAtmosphere = (type: PlanetTypeId, joined: string): string => {
    if (!canHaveAtmosphere(type) || type === 'islands') return joined
    return joined + atmosphereColorsFor(type, joined.match(/#[0-9a-f]{6}/g)!).join('')
}

describe('share tables', () => {
    it('keeps the type order that links number', () => {
        expect(SHARE_TYPES).toEqual([
            'islands', 'terranWet', 'terranDry', 'noAtmosphere', 'gasGiant1', 'legacyRingedGasGiant', 'iceWorld', 'lavaWorld',
            'asteroid', 'legacyAsteroid', 'legacyBlackHole', 'galaxy', 'star', 'evaporite', 'pulsar', 'legacyGasGiant', 'legacyStar', 'deadStar', 'fungal', 'blackHole',
        ])
        expect(new Set(SHARE_TYPES).size).toBe(SHARE_TYPES.length)
    })

    it.each(FROZEN)('still gives %s its colors and light', (type, light, colors, random) => {
        expect(standingLight(type)).toEqual(light)
        expect(defaultColors(type, 42).map(hex).join('')).toBe(withFrozenAtmosphere(type, colors))
        expect(randomPalettes(type, 42, 2)[1]!.map(hex).join('')).toBe(withFrozenAtmosphere(type, random))
        expect([layerNames(type).join(' '), seededCover(type, 42)]).toEqual(FROZEN_REST[type])
    })

    it('derives rim colors from each planet palette and keeps Archipelago blue', () => {
        expect(defaultColors('islands', 1).slice(-3).map(hex)).toEqual([...ISLANDS_ATMOSPHERE_COLORS])
        const lavaRim = toLch(defaultColors('lavaWorld', 1).at(-2) ? hex(defaultColors('lavaWorld', 1).at(-2)!) : '#000000')
        const iceRim = toLch(hex(defaultColors('iceWorld', 1).at(-3)!))
        expect(lavaRim[2] < 70 || lavaRim[2] > 320).toBe(true)
        expect(iceRim[0]).toBeGreaterThan(0.84)
        expect(iceRim[2]).toBeGreaterThan(190)
        expect(iceRim[2]).toBeLessThan(310)
        for (const swatch of atmosphereColorsFor('terranWet', ['#ffffff', '#888888', '#222222'])) {
            expect(toLch(swatch)[1]).toBeLessThan(0.01)
        }
    })

    it('keeps a readable rim and moves a weak one until it stands out', () => {
        expect(defaultColors('gasGiant1', 1).slice(-3).map(hex)).toEqual(['#bbd6fe', '#448bff', '#012081'])
        expect(hex(defaultColors('evaporite', 1).at(-2)!)).not.toBe('#d1825e')
        for (const type of SHARE_TYPES.filter(canHaveAtmosphere)) {
            for (let seed = 1; seed <= 40; seed += 1) {
                for (const [press, palette] of [defaultColors(type, seed), ...randomPalettes(type, seed, 1)].entries()) {
                    const surface = palette.slice(0, -3).map(hex)
                    const rim = atmosphereColorsFor(type, surface)
                    expect(atmosphereColorsFor(type, [...surface])).toEqual(rim)
                    const contrast = rimContrast(type, surface)
                    // A near-grey palette keeps a near-grey rim, which may fall short
                    const chromas = surface.map((color) => toLch(color)[1]).sort((a, b) => b - a)
                    if (chromas[Math.floor(chromas.length / 4)]! < 0.05) continue
                    rim.forEach((color, index) => {
                        expect(contrast(index, color), `${type} ${seed} ${press} ${color}`).toBeGreaterThanOrEqual(RIM_FLOORS[index]!)
                    })
                }
            }
        }
    })

    it('still reads a left-out setting as the same value', () => {
        expect([DEFAULT_KNOBS, DEFAULT_LOOK, DEFAULT_DITHER, defaultLight([0, 0])]).toEqual([
            { scale: 1, detail: 0, cover: null, ringRoll: 0, ringPitch: 10, tip: 0, pivot: 0 },
            { drama: 0.5, tintStrength: 0.89, highlight: 0.18 }, 'bayer4',
            { position: [0, 0], color: '#ffffff', intensity: 1, focus: 20, falloff: 0.5, on: true },
        ])
    })

    it.each(SHARE_TYPES)('matches the real %s', (type) => {
        for (const seed of [1, 149_804, 2 ** 40 + 7]) {
            const planet = createPlanet(PLANETS[type].name, seed)
            const colors = (): string[] => planet.palette.colors().map((color) => color.toHex())
            expect(defaultColors(type, seed).map(hex)).toEqual(colors())
            expect(standingLight(type)?.map((value) => value / 1e4)).toEqual(planet.lights?.get()[0]!.position)
            const cover = seededCover(type, seed)
            expect(cover === null ? null : cover / 100).toBe(planet.cover())
            expect(abilitiesOf(type)).toMatchObject({ ring: planet.hasRing, solid: planet.solid !== undefined })
            expect(layerNames(type).length).toBeLessThanOrEqual(planet.group.children.length)
            for (const palette of randomPalettes(type, seed, 3)) {
                planet.palette.randomize()
                expect(palette.map(hex)).toEqual(colors())
            }
            planet.dispose()
        }
    })

    it("follows a star's class, which its palette takes through a rebase", () => {
        const planet = createPlanet('Star', 1)
        const colors = (): string[] => planet.palette.colors().map((color) => color.toHex())
        for (const { seed, star } of [
            ...PRESETS.map(({ id, settings: { seed } }) => ({ seed, star: { ...SEEDED_STAR, preset: id } })),
            { seed: 5, star: { ...SEEDED_STAR, kind: 'carbon' as const } }, { seed: 6, star: { ...SEEDED_STAR, kind: 'normal' as const, kelvin: 3000, trueColor: true } },
        ]) {
            const { tilt, tip, pivot, standing: { scale, detail, cover }, colors: standing } = resolveStar(settingsOf(seed, star))
            expect(FACTS.startingKnobs('star', seed, star)).toMatchObject({ tip, scale, detail, pivot: (360 - pivot) % 360, speed: -0.1 })
            expect([FACTS.standingTilt('star', seed, star), seededCover('star', seed, star)]).toEqual([(tilt + 360) % 360, Math.round(cover * 100)])
            planet.palette.setSeed(seed)
            planet.palette.reset()
            planet.palette.rebase(standing.map((color) => Color.fromHex(color)))
            expect(defaultColors('star', seed, star).map(hex)).toEqual(colors())
            for (const palette of randomPalettes('star', seed, 3, star)) {
                planet.palette.randomize()
                expect(palette.map(hex)).toEqual(colors())
            }
            const edited = colors()
            planet.palette.rebase(planet.palette.defaults().reverse())
            expect(colors()).toEqual(edited)
            planet.palette.reset()
            expect(colors()).toEqual([...standing].reverse())
        }
        planet.dispose()
    })
})
