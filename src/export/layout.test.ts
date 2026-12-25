import { Quaternion, Vector3 } from 'three/webgpu'
import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction

import {
    alphaBounds,
    bodyFrameSize,
    canonicalFrameSize,
    createSpritesheetGrid,
    fitCanvasToArt,
    framingScale,
    hostBody,
    liveFramingScale,
    placeBody,
    nudgeNormalizedCenter,
    snapLight,
} from './layout'
import { extraPasses } from './contract'
import { composeBand } from './raster'
import { DEFAULT_PULSAR } from '../tsl/pulsar/spec'
import { SEEDED_DEAD } from '../tsl/deadStar/choice'
import { standingDisk } from '../tsl/ring/seeded'
import { loadModel } from '../tsl/star/family'
import { STAR_MODEL } from '../tsl/star/model'
import { layOutRocks, wrapRockPhase } from '../tsl/ring/rocks'
import { FRAME_MARGIN, MATCH_PLANET_SPEED, PLANET_BODY, STYLE_IDS, farthest, outerEdge, ringsFit, standingRing } from '../tsl/ring/spec'
import { seededFlora, type Growth } from '../tsl/planets/fungalSpec'
import { DEFAULT_KNOBS } from '../tsl/settings'
import { SEEDED_STAR, starOf, type StarChoice } from '../tsl/star/choice'
import { cellsFor, starReach } from '../tsl/star/frame'
import { PLANETS } from '../tsl/values'
import { preflightRenderRequest } from './preflight'
import type { RenderRequest, SceneRecipeV3 } from './types'

const sceneRecipe = (overrides: Partial<SceneRecipeV3> = {}): SceneRecipeV3 => ({
    schema: 'pixelplanetsplus-scene@3',
    celestialType: 'terranWet',
    canvas: { width: 64, height: 48 },
    body: { center: [0.5, 0.5], phase: 0, rotation: 0, light: null },
    seed: 3,
    pixels: 10,
    palette: [],
    layers: [],
    dither: true,
    backdrop: { base: { kind: 'transparent' }, stars: null },
    export: { scale: 4, frameCount: 4, columns: 2, margin: 0, startPhase: 0, endPhase: 1, direction: 'forward', framesPerSecond: 12 },
    effects: [],
    ...overrides,
})

describe('export layout', () => {
    it('derives rows and orders populated cells left-to-right, top-to-bottom', () => {
        const grid = createSpritesheetGrid(5, 3, 10, 8, 2)
        expect(grid.rows).toBe(2)
        expect(grid.frames).toEqual([
            { index: 0, x: 2, y: 2, width: 10, height: 8 },
            { index: 1, x: 14, y: 2, width: 10, height: 8 },
            { index: 2, x: 26, y: 2, width: 10, height: 8 },
            { index: 3, x: 2, y: 12, width: 10, height: 8 },
            { index: 4, x: 14, y: 12, width: 10, height: 8 },
        ])
    })

    it('keeps margins consistent with sheet dimensions and leaves trailing cells empty', () => {
        const grid = createSpritesheetGrid(5, 3, 10, 8, 2)
        expect(grid.width).toBe(38)
        expect(grid.height).toBe(22)
        expect(grid.frames).toHaveLength(5)
        expect(grid.frames.at(-1)).toEqual({ index: 4, x: 14, y: 12, width: 10, height: 8 })
    })

    it('gives a Fungal World room for its caps, by the slider or the seed', () => {
        const flora = (caps: number, growth: Growth = 'mixed') => ({ ...DEFAULT_KNOBS, flora: { caps, growth }, ash: { on: false } })
        const cells = (...grown: Parameters<typeof flora>) => canonicalFrameSize('fungal', 100, flora(...grown), 3)
        expect([cells(0), cells(0.01), cells(1), cells(1, 'meadow'), cells(1, 'groves')]).toEqual([100, 142, 142, 134, 144])
        const seeded = [6, 3].map((seed) => canonicalFrameSize('fungal', 100, { ...DEFAULT_KNOBS, ash: { on: false } }, seed) > 100)
        expect(seeded).toEqual([6, 3].map((seed) => seededFlora(seed).caps > 0))
        expect(liveFramingScale(PLANETS.fungal, 1.5, flora(1), 3)).toBe(liveFramingScale(PLANETS.fungal, 1.5, flora(0), 3))
    })

    it('keeps frame count independent of columns', () => {
        expect(createSpritesheetGrid(7, 2, 4, 4, 0).frames).toHaveLength(7)
        expect(createSpritesheetGrid(7, 5, 4, 4, 0).frames).toHaveLength(7)
    })

    it('measures the tight alpha box of a frame and reports an empty one as null', () => {
        const pixels = new Uint8ClampedArray(6 * 5 * 4)
        pixels[(1 * 6 + 2) * 4 + 3] = 1
        pixels[(3 * 6 + 4) * 4 + 3] = 255
        expect(alphaBounds(pixels, 6, 5)).toEqual({ x: 2, y: 1, width: 3, height: 3 })
        expect(alphaBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull()
    })

    it('falls back to the whole frame when no art box is known', () => {
        expect(placeBody([0.5, 0.5], 64, 48, 10, 4, null)).toEqual({ left: 12, top: 4, size: 40, art: { x: 0, y: 0, width: 10, height: 10 } })
    })

    it('sizes the body in the file as its whole drawn extent × zoom', () => {
        expect(bodyFrameSize('terranWet', 100, 4, undefined, 1)).toBe(400)
        expect(bodyFrameSize('legacyRingedGasGiant', 100, 2, undefined, 1)).toBe(600)
        expect(bodyFrameSize('legacyStar', 33, 8, undefined, 1)).toBe(528)
        // The accretion disk quad is 3× the core
        expect(canonicalFrameSize('blackHole', 12, undefined, 1)).toBe(36)
        expect(canonicalFrameSize('blackHole', 100, undefined, 1)).toBe(300)
        // Twice the reach: 0.98 body widths by default, 1.64 at full beam length
        expect(canonicalFrameSize('pulsar', 100, undefined, 1)).toBe(196)
        expect(canonicalFrameSize('pulsar', 100, { ...DEFAULT_KNOBS, pulsar: { ...DEFAULT_PULSAR, beamLength: 1 } }, 1)).toBe(328)
    })

    it('frames a star with its corona and disk, but shows it live at one size', () => {
        const withDisk = { ...DEFAULT_KNOBS, rings: [STAR_MODEL.disk(7)] }
        const [plain, wide] = [undefined, withDisk].map((knobs) => canonicalFrameSize('star', 100, knobs, 7)) as [number, number]
        expect(plain).toBe(cellsFor(starReach(starOf(7)), 100))
        expect(plain).toBeGreaterThan(104)
        expect(plain % 2).toBe(0)
        expect(wide).toBeGreaterThan(plain)
        expect(liveFramingScale(PLANETS.star, 1, withDisk, 1)).toBe(liveFramingScale(PLANETS.star, 1, undefined, 1))
        const recipe = sceneRecipe({ celestialType: 'star', seed: 7 })
        expect(extraPasses(recipe)).toEqual([])
        expect(extraPasses({ ...recipe, knobs: withDisk })).toEqual(['Disk Far', 'Disk Near'])
    })

    it('widens a star for its rings without moving its dither, and counts them from its widest point', () => {
        const wearing = (star: Partial<StarChoice['held']>) => ({ ...DEFAULT_KNOBS, star: { ...SEEDED_STAR, held: star }, rings: [standingRing()] })
        for (const pixels of [100, 101]) {
            const plain = canonicalFrameSize('star', pixels, undefined, 7)
            const ringed = canonicalFrameSize('star', pixels, wearing({}), 7)
            expect(ringed).toBeGreaterThan(plain)
            expect((ringed - plain) % 16).toBe(0)
        }
        expect(hostBody(PLANETS.star, 100, wearing({ outline: 0.3, pulse: 1, rotation: 0 }), 7)).toMatchObject({ radius: 0.5 * 1.3 * 1.07, turns: 0 })
        expect(hostBody(PLANETS.star, 100, wearing({ rotation: -2 }), 7).turns).toBe(-1)
    })

    it('counts a small dead star in whole art pixels, from its ring host to its frame', async () => {
        await loadModel('deadStar')
        const knobs = { ...DEFAULT_KNOBS, dead: { ...SEEDED_DEAD, kind: 'neutronStar' as const, held: { size: 0.08, reach: 0.05 } } }
        const [disk, ring] = [standingDisk('deadStar', 7, [], knobs.dead), standingRing()]
        for (const [pixels, ball] of [[12, 6], [100, 8], [101, 8], [2048, 164]] as const) {
            const host = hostBody(PLANETS.deadStar, pixels, knobs, 7)
            expect(host).toMatchObject({ size: ball / pixels, radius: ball / pixels / 2 })
            for (const worn of [disk, ring]) {
                expect(canonicalFrameSize('deadStar', pixels, { ...knobs, rings: [worn] }, 7)).toBeGreaterThanOrEqual(2 * pixels * outerEdge(worn, { ...host, pixels }))
            }
        }
    })

    it('pads Islands by whole cells so its atmosphere rim is never cropped', () => {
        // The rim reaches 0.02 quad units past each edge, plus one cell for pixelize's floor
        expect(canonicalFrameSize('islands', 100, undefined, 1)).toBe(106)
        expect(canonicalFrameSize('islands', 12, undefined, 1)).toBe(16)
        expect(canonicalFrameSize('islands', 100, { ...DEFAULT_KNOBS, atmosphere: false }, 1)).toBe(100)
        expect(canonicalFrameSize('terranWet', 100, undefined, 1)).toBe(100)
        expect(canonicalFrameSize('terranWet', 100, { ...DEFAULT_KNOBS, atmosphere: true }, 1)).toBe(106)
        expect(canonicalFrameSize('legacyRingedGasGiant', 100, { ...DEFAULT_KNOBS, atmosphere: true }, 1)).toBe(300)
        expect(canonicalFrameSize('legacyStar', 100, { ...DEFAULT_KNOBS, atmosphere: true }, 1)).toBe(200)
        for (const pixels of [12, 100, 137, 2048]) {
            const margin = (canonicalFrameSize('islands', pixels, undefined, 1) - pixels) / 2
            expect(Number.isInteger(margin)).toBe(true)
            expect(margin).toBeGreaterThanOrEqual(0.02 * pixels + 1)
            expect(canonicalFrameSize('terranWet', pixels, { ...DEFAULT_KNOBS, atmosphere: true }, 1)).toBe(canonicalFrameSize('islands', pixels, undefined, 1))
        }
    })

    it.each(['rubble', 'broken'] as const)('hands off every %s rock at the loop boundary', (style) => {
        const host = { ...PLANET_BODY, pixels: 128, tilt: 0, tip: 0 }
        const turnKey = (turn: number): number => Math.round(wrapRockPhase(turn) * 1e8) % 1e8
        expect(wrapRockPhase(1)).toBe(0)
        for (const speed of [-0.001, 0, 0.95]) {
            const rocks = layOutRocks({ ...standingRing(), style, speed }, host, 1)
            expect(rocks.length).toBeGreaterThan(0)
            const key = (place: readonly number[]) => [place[0], place[1], turnKey(place[2]!), place[3]].join('/')
            const starts = new Map(rocks.map((rock) => [key(rock.from), rock]))
            for (const rock of rocks) {
                const successor = starts.get(key(rock.to))!
                expect(successor.shape).toEqual(rock.nextShape)
                expect(successor.form).toEqual(rock.nextForm)
                expect(successor.laneSize).toBe(rock.laneSize)
                const [x, y, z, angle] = rock.spin
                const spin = new Quaternion().setFromAxisAngle(new Vector3(x, y, z), angle * Math.PI)
                const turned = spin.multiply(new Quaternion(...rock.facing))
                expect(Math.abs(turned.dot(new Quaternion(...successor.facing)))).toBeCloseTo(1, 6)
                starts.delete(key(rock.to))
            }
            expect(starts.size).toBe(0)
        }

        const rounded = { ...standingRing(), style, on: false, scale: 1 }
        const sharp = { ...rounded, shape: 1 }
        const limit = canonicalFrameSize('terranWet', 128, { ...DEFAULT_KNOBS, rings: [rounded] }, 1)
        expect(ringsFit([rounded], 128, limit)).toBe(true)
        expect(ringsFit([sharp], 128, limit)).toBe(false)
    })

    it.each(['rubble', 'broken'] as const)('snaps %s rotation near Matches planet', (style) => {
        const host = { ...PLANET_BODY, pixels: 128, tilt: 0, tip: 0 }
        const ring = { ...standingRing(), style, speed: MATCH_PLANET_SPEED }
        const faster = { ...ring, speed: MATCH_PLANET_SPEED - 0.001 }
        const slower = { ...ring, speed: MATCH_PLANET_SPEED + 0.001 }
        const matched = layOutRocks(ring, host, 100)
        expect(layOutRocks(faster, host, 100)).toEqual(matched)
        expect(layOutRocks(slower, host, 100)).toEqual(matched)
        for (const { from, to, spin } of layOutRocks(ring, { ...host, turns: 0 }, 100)) expect([to, spin[3]]).toEqual([from, 0])
    })

    it('fits rocky framing to the supplied pixel grid', () => {
        const ring = { ...standingRing(), style: 'rubble' as const, scale: 0.004, shape: 1, width: 3 }
        const knobs = { ...DEFAULT_KNOBS, rings: [ring] }
        const metadata = PLANETS.terranWet
        expect(framingScale(metadata, 1, knobs, 12, 1)).toBeLessThan(framingScale(metadata, 1, knobs, 512, 1))
    })

    it('grows the frame by whole cells around a ring, hidden or not, and only on a ring host', () => {
        const ring = standingRing()
        for (const pixels of [12, 100, 137, 2048]) {
            const side = canonicalFrameSize('terranWet', pixels, { ...DEFAULT_KNOBS, rings: [{ ...ring, on: false }] }, 1)
            expect(Number.isInteger((side - pixels) / 2)).toBe(true)
            expect(side).toBeGreaterThanOrEqual(2 * FRAME_MARGIN * farthest(ring, { radius: 0.5, pixels }) * pixels)
            expect(ringsFit([ring], pixels, side)).toBe(true)
            expect(ringsFit([ring], pixels, side - 1)).toBe(false)
        }
        const hiddenOuter = { ...ring, distance: 2, width: 1, on: false }
        expect(canonicalFrameSize('terranWet', 100, { ...DEFAULT_KNOBS, rings: [ring, hiddenOuter] }, 1))
            .toBe(canonicalFrameSize('terranWet', 100, { ...DEFAULT_KNOBS, rings: [hiddenOuter] }, 1))
        expect(canonicalFrameSize('legacyRingedGasGiant', 100, { ...DEFAULT_KNOBS, rings: [ring] }, 1)).toBe(336)
        expect(canonicalFrameSize('legacyStar', 100, { ...DEFAULT_KNOBS, rings: [ring] }, 1)).toBe(canonicalFrameSize('legacyStar', 100, undefined, 1))
        const request: RenderRequest = {
            id: 'ring', format: 'png', includeMetadata: false, includeLayers: false,
            recipe: sceneRecipe({ pixels: 2048, knobs: { ...DEFAULT_KNOBS, rings: [{ ...ring, width: 2 }] } }),
        }
        const result = preflightRenderRequest(request, { maxTextureDimension2D: 8192 })
        expect(result.admitted).toBe(true)
        expect(result.estimate.tileSide).toBe(512)
        expect(preflightRenderRequest({ ...request, format: 'gif' }, { maxTextureDimension2D: 8192 }).reasons.join()).toMatch(/With its ring/)
    })

    it('grows the frame for thick rings across every style but the Disk, whose rim is round', () => {
        for (const style of STYLE_IDS.filter((id) => id !== 'disk')) {
            const flat = { ...standingRing(), style, thickness: 0 }
            const flatSide = canonicalFrameSize('terranWet', 100, { ...DEFAULT_KNOBS, rings: [flat] }, 1)
            const flatScale = framingScale(PLANETS.terranWet, 1, { ...DEFAULT_KNOBS, rings: [flat] }, undefined, 1)
            for (const thickness of [0.05, 0.5, 1]) {
                const thick = { ...flat, thickness }
                for (const pixels of [12, 100, 2048]) {
                    const side = canonicalFrameSize('terranWet', pixels, { ...DEFAULT_KNOBS, rings: [thick] }, 1)
                    expect(Number.isInteger((side - pixels) / 2)).toBe(true)
                    expect(side).toBeGreaterThanOrEqual(2 * FRAME_MARGIN * farthest(thick, { radius: 0.5, pixels }) * pixels)
                    expect(ringsFit([thick], pixels, side)).toBe(true)
                    expect(ringsFit([thick], pixels, side - 1)).toBe(false)
                }
                if (thickness >= 0.5) {
                    expect(canonicalFrameSize('terranWet', 100, { ...DEFAULT_KNOBS, rings: [thick] }, 1)).toBeGreaterThan(flatSide)
                    expect(framingScale(PLANETS.terranWet, 1, { ...DEFAULT_KNOBS, rings: [thick] }, undefined, 1)).toBeLessThan(flatScale)
                }
            }
        }
    })

    it('agrees with preflight and the compositor on the body frame size', () => {
        const recipe = sceneRecipe()
        const request: RenderRequest = { id: 't', recipe, format: 'gif', includeMetadata: false, includeLayers: false }
        expect(preflightRenderRequest(request, { maxTextureDimension2D: 4096 }).estimate.frame.width).toBe(bodyFrameSize('terranWet', 10, 4, undefined, 1))
        const frame = { width: 10, height: 10, pixels: new Uint8ClampedArray(10 * 10 * 4).fill(255) }
        const band = composeBand(recipe, frame, 0, 48, 'mask', null)
        const covered: number[] = []
        for (let index = 0; index < 64 * 48; index += 1) if (band[index * 4 + 3] === 255) covered.push(index)
        expect(covered).toHaveLength(40 * 40)
        expect(covered[0]).toBe(4 * 64 + 12)
        expect(covered.at(-1)).toBe(43 * 64 + 51)
    })

    it('snaps the light to the 4-decimal link grid without leaving the limit or losing a nudge', () => {
        for (const light of [[0.85, 0.0001], [0.8499984, 0.001], [-0.6011, 0.601], [0.3, -0.2], [0, 0]] as [number, number][]) {
            const [x, y] = snapLight(light, 0.85)
            expect(Math.hypot(x, y)).toBeLessThanOrEqual(0.85)
            expect([Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]).toEqual([x, y])
        }
        expect(snapLight([0.85, 0.0001], 0.85)[1]).toBe(0.0001)
    })

    it('nudges the placed art by exactly one canvas pixel, even through 4-decimal fields', () => {
        const center = [0.5, 0.25] as const
        const nudged = nudgeNormalizedCenter(center, 800, 400, 1, -1, [100, 100])
        expect(nudged[0] * 800 - center[0] * 800).toBe(1)
        expect(nudged[1] * 400 - center[1] * 400).toBe(-1)
        const art = { x: 0, y: 0, width: 33, height: 33 }
        const start = placeBody([0.5, 0.5], 1920, 1350, 33, 1, art)
        let moved: [number, number] = [0.5, 0.5]
        for (let press = 0; press < 25; press += 1) {
            const next = nudgeNormalizedCenter(moved, 1920, 1350, 1, 0, [33, 33])
            moved = [Number(next[0].toFixed(4)), Number(next[1].toFixed(4))]
        }
        const end = placeBody(moved, 1920, 1350, 33, 1, art)
        expect([end.left - start.left, end.top - start.top]).toEqual([25, 0])
        expect(moved[1]).toBe(0.5)
    })

    const discFrame = (cells: number, first: number): { width: number, height: number, pixels: Uint8ClampedArray } => {
        const pixels = new Uint8ClampedArray(cells * cells * 4)
        for (let y = first; y < cells; y += 1) for (let x = first; x < cells; x += 1) pixels[(y * cells + x) * 4 + 3] = 255
        return { width: cells, height: cells, pixels }
    }
    const coverage = (recipe: SceneRecipeV3, frame: ReturnType<typeof discFrame>) => {
        const { width, height } = recipe.canvas
        const band = composeBand(recipe, frame, 0, height, 'mask', null)
        let minX = width, minY = height, maxX = -1, maxY = -1
        for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
            if (band[(y * width + x) * 4 + 3] === 0) continue
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
        }
        return { left: minX, top: minY, right: width - 1 - maxX, bottom: height - 1 - maxY }
    }

    it.each([[1, 10], [2, 10], [4, 7], [8, 13], [1, 106]] as const)('fits the canvas to the art with zero margin at %d× zoom (%d cells)', (scale, cells) => {
        const frame = discFrame(cells, 1)
        const art = alphaBounds(frame.pixels, frame.width, frame.height)
        const canvas = fitCanvasToArt(cells, scale, art)
        expect(canvas).toEqual({ width: (cells - 1) * scale, height: (cells - 1) * scale })
        const recipe = sceneRecipe({ canvas, export: { ...sceneRecipe().export, scale } })
        expect(coverage(recipe, frame)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 })
    })

    it('splits leftover evenly when centered, with an odd spare pixel on the right and bottom', () => {
        const frame = discFrame(10, 1)
        const even = coverage(sceneRecipe({ canvas: { width: 40, height: 42 } }), frame)
        expect(even).toEqual({ left: 2, top: 3, right: 2, bottom: 3 })
        const odd = coverage(sceneRecipe({ canvas: { width: 41, height: 43 } }), frame)
        expect(odd).toEqual({ left: 2, top: 3, right: 3, bottom: 4 })
    })
})
