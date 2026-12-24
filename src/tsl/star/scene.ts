import { Group, type Vector2, type Vector4 } from 'three/webgpu'
import { DITHER_MODES } from '../lightRig'
import { diskColors } from '../disk/spec'
import { createStarDisk } from '../disk/view'
import { writePalette } from '../ring/common'
import { createCorona } from './corona'
import { SWELL } from './frame'
import { createKept, type Free } from './kept'
import { tuningFor } from './looks/spec'
import { DEGREE, beatOf, saltOf, turnOf } from './pose'
import { createProminences } from './prominences'
import type { Picture } from './runtime'
import { starFace } from './shape'
import { loopOf, octavesFor, type Star } from './spec'
import { createSpots, reseedSpots } from './spots'
import { createSurface, type Field } from './surface'
import { createStarShared, createSurfaceKnobs } from './uniforms'

// Heat gained at Pulse 100%
const FLUSH = 0.12

export interface Draw extends Pick<Picture<Star>, 'star' | 'disk' | 'pixels' | 'dither' | 'phase'>, Partial<Pick<Picture, 'grip'>> {
    readonly first: string
    readonly second: string | null
    readonly mix: number
    // Clicked eruptions, 0–1; anything else is off
    readonly clocks: readonly number[]
    readonly fades?: readonly number[]
    readonly sway: readonly [number, number]
    readonly show: 'all' | 'star'
}

export const createScene = (fields: Readonly<Record<string, Field>>, free?: Free) => {
    const u = createStarShared()
    const k = createSurfaceKnobs()
    const spots = createSpots()
    const prominences = createProminences(u)
    const disk = createStarDisk({ frame: u.frame, pixels: u.pixels, ditherMode: u.ditherMode, cropOffset: u.ditherCropOffset, depth: u.depth, face: (flat) => starFace(u, flat) })

    // three.js sorts by a group's order before a mesh's
    const layer = (order: number): Group => Object.assign(new Group(), { renderOrder: order * 2 })
    // The Disk goes between the ring system's depth reset and its rings
    const groups = { behind: layer(0), surface: layer(1), prominences: layer(2), front: layer(3), nearDisk: layer(501), farDisk: layer(502) }
    groups.prominences.add(...prominences.meshes)

    const { keep, ...kept } = createKept(prominences.meshes, free)
    const keyOf = ({ first, second, star, disk: worn }: Draw): string => `${first}+${second ?? ''}|${star.corona}|${worn?.shape.look ?? ''}`
    const build = ({ first, second, star, disk: worn }: Draw) => {
        const surface = keep(`${first}+${second ?? ''}`, () => {
            // On the Cloud Deck, Cover is cloud, so it wears no spots
            const made = createSurface(u, k, fields[first]!, second ? fields[second]! : null, first === 'cloudDeck' ? null : spots)
            return [made, [made.mesh, groups.surface]]
        })
        const corona = keep(star.corona, () => {
            const made = createCorona(u, star.corona)
            return [made, [made.behind, groups.behind], [made.front, groups.front]]
        })
        const halves = worn ? keep(worn.shape.look, () => {
            const { far, near } = disk.meshes(worn.shape.look)
            return [null, [far, groups.farDisk], [near, groups.nearDisk]]
        }).meshes : []
        return { surface: surface.part, corona: corona.part, meshes: [...surface.meshes, ...corona.meshes, ...halves] }
    }
    let worn: ReturnType<typeof build> | null = null
    /* Can start a shader build */
    const wear = (draw: Draw): void => {
        worn = build(draw)
        const all = draw.show === 'all'
        kept.wear(worn.meshes, (mesh) => all || mesh === worn!.surface.mesh)
        for (const mesh of prominences.meshes) mesh.visible = all
    }

    let painted: Star['colors'] | null = null
    let spotted = ''
    let flared = ''
    /* Never builds; call `wear` first */
    const prepare = (draw: Draw, cells: number, cropOffset = 0): void => {
        const { star, phase } = draw
        const { knobs } = star
        const loop = loopOf(knobs)
        const beat = beatOf(star, phase)
        const { surface, corona } = worn!
        u.pixels.value = draw.pixels * (1 + SWELL * beat)
        u.frame.value = cells
        u.tilt.value = -star.tilt * DEGREE
        u.tip.value = star.tip * DEGREE
        u.turn.value = turnOf(star, phase)
        u.grip.value = (draw.grip ?? 0) * DEGREE
        u.phase.value = phase
        u.churns.value = loop.churns
        u.salt.value = saltOf(star)
        u.ditherMode.value = DITHER_MODES.indexOf(draw.dither)
        u.ditherCropOffset.value = cropOffset
        u.outline.value = knobs.outline
        u.squash.value = knobs.squash
        if (painted !== star.colors) { painted = star.colors; writePalette(u.colors, painted); disk.paint(diskColors(painted)) }
        const tuning = tuningFor(draw.first, draw.second, draw.mix, star.cells)
        const count = star.cells * tuning.cells
        k.cells.value = count / knobs.scale
        k.octaves.value = octavesFor(count, knobs.scale, knobs.detail, draw.pixels)
        for (const id of ['threads', 'contrast', 'patches', 'hatch', 'limb', 'poles'] as const) k[id].value = knobs[id]
        k.limbFloor.value = star.floor
        k.warmth.value = knobs.warmth + tuning.heat + FLUSH * beat
        const marked = `${star.seed} ${star.marks}`
        if (spotted !== marked) {
            spotted = marked
            reseedSpots(spots, star.seed)
            for (const size of spots.sizes.array as Vector4[]) size.set(size.x * star.marks, size.y * star.marks ** 2, size.z, size.w)
        }
        spots.cover.value = k.cover.value = knobs.cover

        if (draw.disk) disk.write(draw.disk.shape, draw.disk, draw.pixels, draw.disk.phase)
        surface.blend.value = draw.mix
        corona.write(knobs)
        corona.knobs.pulse.value = 0.5 + 0.5 * beat
        ;(corona.knobs.sway.value as Vector2).set(...draw.sway)
        if (draw.show === 'all' && groups.prominences.visible) {
            const flare = `${star.seed} ${knobs.activity} ${knobs.flares}`
            if (flared !== flare) { flared = flare; prominences.write({ seed: star.seed, activity: knobs.activity, scale: knobs.flares }) }
            prominences.update(phase, draw.clocks, draw.fades)
        }
    }

    return { u, groups, prominences, keyOf, build, wear, prepare, dispose: kept.dispose }
}
