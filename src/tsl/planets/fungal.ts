import { Group, Vector4, type MeshBasicNodeMaterial } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { Color } from '../../palette'
import type { LayerTuning, PlanetKnobs } from '../knobs'
import { DEFAULT_KNOBS } from '../settings'
import { SEEDED_COVERS } from '../covers'
import { createDiscMesh } from '../discMesh'
import { createFungalUniforms, createGroundMaterial } from '../fungal/ground'
import { createHaze } from '../fungal/haze'
import { createSpores } from '../fungal/spores'
import { createSprouts } from '../fungal/sprouts'
import type { AtmosphereUniforms } from '../layers/atmosphereLayer'
import { PLANETS } from '../values'
import { SLOTS } from './fungalPalette'
import { FUNGAL_SPAN, floraOf, groundSeed, seededFungal, type GroundLook } from './fungalSpec'

const fract = (value: number): number => value - Math.floor(value)

export const createFungal = (rootSeed: number) => {
    const tuning: LayerTuning = { layers: PLANETS.fungal.layers, setSeed: () => false, set: () => false }
    const uniforms = { ...createFungalUniforms(), tuning }
    const ringDepth = uniform(10)
    const sprouts = createSprouts(uniforms, ringDepth)
    const skins = new Map<GroundLook, MeshBasicNodeMaterial>()
    /* The live view keeps its last picture until a new material has built */
    const skinOf = (look: GroundLook): MeshBasicNodeMaterial => {
        const skin = skins.get(look) ?? createGroundMaterial(uniforms, sprouts.hooks, look)
        skins.set(look, skin)
        return skin
    }
    const disc = createDiscMesh(skinOf(floraOf(rootSeed).ground))
    disc.name = 'Ground'
    // `disc` draws the first three, whose groups only hold a switch
    const layers = [new Group(), new Group(), new Group(), sprouts.layer]
    const caps = Array.from({ length: 5 }, () => new Vector4())
    const colors = [...uniforms.colors.array as Vector4[], ...caps]
    const hexAt = (slot: number): string => new Color(...colors[slot]!.toArray()).toHex()
    const threshold = { value: 1 }
    let seed = rootSeed
    let knobs: PlanetKnobs = DEFAULT_KNOBS
    // −1 where the phase falls, so a pulse runs head first
    let way = 1
    // The pulse's extra loops
    let drifted = 0
    let drifts = 0
    let haze: ReturnType<typeof createHaze> | null = null

    const settle = (): void => {
        const u = uniforms
        const seeded = seededFungal(seed)
        const cover = threshold.value === SEEDED_COVERS.fungal(seed) ? seeded.cover : 1 - threshold.value
        // Softened, or Scale 0.33 packs more veins than 100 Pixels can hold
        const size = knobs.scale ** 0.75
        u.seed.value = groundSeed(seed)
        u.veinScale.value = seeded.veinScale / size
        u.groundScale.value = 1 / size
        u.veinSpread.value = 0.9 * cover ** 0.75
        const { thickness, ground } = floraOf(seed, knobs)
        u.thickness.value = thickness
        disc.material = skinOf(ground)
        u.warpQuality.value = knobs.detail < -1 ? 0 : knobs.detail > 2 ? 1 : 1 / 3
        u.groundQuality.value = Math.min(3, Math.max(0, knobs.detail + 1)) / 3
        for (const key of ['warp', 'relief', 'pool', 'pulseRings', 'pulseLaps'] as const) u[key].value = seeded[key]
    }
    const pose = (turns: number, pivot: number, pulse: number): void => {
        // Wrapped before the 2π, so phases 0 and 1 match to the bit
        uniforms.turn.value = fract(-fract(turns) - pivot) * 2 * Math.PI
        uniforms.phase.value = fract(pulse)
    }
    return {
        uniforms, colors, ringDepth, settle,
        buildLayers: () => layers,
        extras: [disc],
        createAsh: () => createSpores(uniforms, ringDepth, () => ({ seed, flora: floraOf(seed, knobs) }), hexAt),
        createAir: (air: AtmosphereUniforms) => {
            haze = createHaze(air, uniforms, ringDepth, hexAt)
            return haze.object
        },
        cover: { uniform: threshold, forSeed: SEEDED_COVERS.fungal },
        spinsRigid: true,
        // The disc's middle travels π quad widths per turn
        phasePerQuad: () => -FUNGAL_SPAN / Math.PI,
        onKnobs: (next: PlanetKnobs): void => {
            knobs = next
            uniforms.tip.value = next.tip * Math.PI / 180
        },
        wear: (index: number, visible: boolean): void => {
            if (index === 3) sprouts.setShown(visible)
            else [uniforms.worn.ground, uniforms.worn.pools, uniforms.worn.mycelium][index]!.value = visible ? 1 : 0
        },
        // An export pass hides layers that stay worn, so what shows is read here
        prepareFrame: (): void => {
            const { ground, pools, mycelium } = uniforms.shown
            ;[ground, pools, mycelium].forEach((shown, index) => { shown.value = layers[index]!.visible ? 1 : 0 })
            disc.visible = layers.slice(0, 3).some(({ visible }) => visible)
            sprouts.update(seed, floraOf(seed, knobs), [hexAt(SLOTS.cap), hexAt(SLOTS.second), hexAt(SLOTS.third), hexAt(SLOTS.spots), hexAt(SLOTS.stalk)], hexAt(SLOTS.afterglow))
            // Turning the atmosphere off detaches and frees it
            if (haze?.object.parent) haze.update(seed, floraOf(seed, knobs).haze)
        },
        pulse: (falls: boolean, drift: number): void => {
            const next = falls ? -1 : 1
            if (next === way && drift === 0) return
            way = next
            drifted = fract(drifted + drift / FUNGAL_SPAN)
            drifts += 1
        },
        revision: () => drifts,
        reseed: (_: unknown, next: number): void => {
            seed = next
            drifted = 0
        },
        updateTime: (_: unknown, time: number, pivot = 0): void => { pose(time / FUNGAL_SPAN, pivot, way * time / FUNGAL_SPAN + drifted) },
        setCustomTime: (_: unknown, phase: number, pivot = 0): void => { pose(phase, pivot, way * phase) },
        dispose: (): void => {
            for (const skin of skins.values()) skin.dispose()
            sprouts.dispose()
        },
    }
}
