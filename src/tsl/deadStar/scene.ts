import { Group, type Mesh, type Vector4 } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { DITHER_MODES } from '../lightRig'
import { diskColors, type Disk } from '../disk/spec'
import { UNDER, createStarDisk } from '../disk/view'
import { writePalette } from '../ring/common'
import { createBand, createCoronaKnobs, flatten, HOT } from '../star/corona/parts'
import { ballOf } from '../star/frame'
import { createKept, type Free } from '../star/kept'
import type { StarColors } from '../star/palettes'
import { saltOf } from '../star/pose'
import type { Picture } from '../star/runtime'
import { starFace } from '../star/shape'
import { loopOf, octavesFor } from '../star/spec'
import { createField } from './field'
import type { LookPart } from './looks/spec'
import type { Looks } from './looks/contract'
import { faceRamp, slot } from './palettes'
import { anglesOf, levelToStar } from './pose'
import { MOST_EVENTS, seededQuakes, type Quake } from './quakes'
import { CELLS, type DeadStar } from './spec'
import { createSurface } from './surface'
import { createTables } from './tables'
import { createDeadShared, createHostKnobs, createLookKnobs } from './uniforms'

export interface Draw extends Pick<Picture<DeadStar>, 'star' | 'disk' | 'pixels' | 'dither' | 'phase'> {
    readonly looks: Readonly<Record<LookPart, string>>
    // Absent means the star's loop
    readonly seconds?: number
    // Clicked only; `prepare` adds the seeded ones
    readonly events: readonly Quake[]
    // 0–1
    readonly quakes?: number
    readonly show: 'all' | 'star'
}

const GLOW_HATCH = 0.65
const DWARF_GLOW = 0.6

export const createDeadScene = (looks: { readonly [Part in LookPart]: Readonly<Record<string, Looks[Part]>> }, free?: Free) => {
    const u = createDeadShared()
    const k = createLookKnobs()
    const h = createHostKnobs()
    const g = createCoronaKnobs()
    const glowGain = uniform(1)
    const field = createField(u)
    const disk = createStarDisk({ frame: u.frame, pixels: u.pixels, ditherMode: u.ditherMode, cropOffset: u.ditherCropOffset, depth: u.depth.div(u.size), face: (flat) => starFace(u, flat) })
    const kept = createKept([field.mesh], free)

    const layer = (order: number): Group => Object.assign(new Group(), { renderOrder: order })
    // After the ring system's depth reset, before its rings; `far` and `glow` blend under what is there
    const [near, far, glow] = [layer(1002), layer(1004), layer(1005)]
    const [surfaces, glows, fields] = [layer(0), new Group().add(glow), layer(1200).add(field.mesh)]

    const surfaceOf = ({ star: { kind }, looks: { ripples, crystal, neutron, crust } }: Draw): readonly Mesh[] =>
        kept.keep(`${kind} ${kind === 'whiteDwarf' ? `${ripples}+${crystal}` : kind === 'neutronStar' ? neutron : crust}`, () => [null, [createSurface(u, k, h,
            kind === 'whiteDwarf' ? { kind, ripples: looks.ripples[ripples]!, crystal: looks.crystal[crystal]! }
                : kind === 'neutronStar' ? { kind, neutron: looks.neutron[neutron]! } : { kind, crust: looks.crust[crust]! }), surfaces]]).meshes
    const glowOf = (id: string): readonly Mesh[] => kept.keep(`glow ${id}`, () => {
        const { table, refresh } = createTables()
        const heat = looks.glow[id]!(u, g, table)
        const mesh = createBand(u, g, () => ({ paint: (place) => flatten(u, heat(place).mul(glowGain), place.rank, HOT, GLOW_HATCH) }), false, null, null)
        const before = mesh.onBeforeRender
        mesh.onBeforeRender = (...draw) => { before(...draw); refresh() }
        Object.assign(mesh.material, UNDER)
        return [null, [mesh, glow]]
    }).meshes
    const diskOf = ({ look }: Disk): readonly Mesh[] => kept.keep(`disk ${look}`, () => {
        const halves = disk.meshes(look)
        return [null, [halves.far, far], [halves.near, near]]
    }).meshes
    const wear = (draw: Draw): void => {
        const { star: { kind, knobs }, show } = draw
        const surface = surfaceOf(draw)
        const all = show === 'all'
        field.mesh.visible = all && kind === 'magnetar' && knobs.field > 0
        kept.wear([...surface, ...(knobs.strength > 0 ? glowOf(draw.looks.glow) : []), ...(draw.disk ? diskOf(draw.disk.shape) : [])], (mesh) => all || surface.includes(mesh))
    }

    let painted: DeadStar['colors'] | null = null
    const paint = (colors: DeadStar['colors']): void => {
        if (painted === colors) return
        painted = colors
        writePalette(u.colors, colors.slice(0, 12))
        const tones = (h.tones.array as Vector4[]).map((value) => ({ value })) as unknown as Parameters<typeof writePalette>[0]
        writePalette(tones, [...colors.slice(0, 6), ...faceRamp(colors), colors[slot('Scar')]!, colors[slot('Crack')]!])
        disk.paint(diskColors(colors.slice(0, 12) as unknown as StarColors))
    }
    const prepare = (draw: Draw, cells: number, cropOffset = 0): void => {
        const { star, phase, pixels } = draw
        const { knobs } = star
        const ball = ballOf(knobs.size, pixels)
        const angles = anglesOf(star, phase)
        const loop = loopOf(knobs)
        paint(star.colors)
        u.pixels.value = ball
        u.size.value = ball / pixels
        // A ring system on the star overwrites this
        u.depth.value = Math.max(10, draw.disk?.shape.outer ?? 0) * ball / pixels
        u.frame.value = cells
        u.tilt.value = angles.tilt
        u.tip.value = angles.tip
        u.turn.value = angles.turn
        u.phase.value = phase
        u.churns.value = loop.churns
        u.seconds.value = draw.seconds ?? loop.seconds
        u.salt.value = saltOf(star)
        u.ditherMode.value = DITHER_MODES.indexOf(draw.dither)
        u.ditherCropOffset.value = cropOffset
        u.viewer.value.set(...levelToStar(angles, [0, 0, 1]))

        const cellCount = CELLS[star.kind]
        k.cells.value = cellCount / knobs.scale
        k.octaves.value = octavesFor(cellCount, knobs.scale, knobs.detail, ball)
        k.hot.value = knobs.cover
        k.grown.value = knobs.crystal
        k.open.value = knobs.cracks
        for (const id of ['contrast', 'hatch', 'limb', 'warmth', 'ripples', 'twoFaced'] as const) h[id].value = knobs[id]
        h.scars.value = knobs.cover
        h.bend.value = 1 / (1 - knobs.bend)

        const events = [...draw.events, ...(star.kind === 'magnetar' ? seededQuakes(star.seed, knobs.quakes, u.seconds.value, phase).map((quake) => ({ ...quake, power: quake.power * (draw.quakes ?? 1) })) : [])].slice(0, MOST_EVENTS)
        u.eventCount.value = events.length
        events.forEach(({ at, age, power }, i) => {
            ;(u.events.array![i] as Vector4).set(...at, age)
            ;(u.powers.array![i] as Vector4).set(power, 0, 0, 0)
        })

        glowGain.value = (star.kind === 'whiteDwarf' ? DWARF_GLOW : 1) * Math.min(1, knobs.strength * 5)
        // The band counts in star radii
        g.reach.value = knobs.reach * pixels / ball
        g.strength.value = knobs.strength
        if (field.mesh.visible) field.write(star, pixels, cells, phase)
        if (draw.disk) disk.write(draw.disk.shape, draw.disk, ball, draw.disk.phase)
    }
    return { u, layers: [surfaces, glows, fields], disk: [far, near] as const, wear, prepare, dispose: kept.dispose }
}
