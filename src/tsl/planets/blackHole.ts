import { Group, Vector4, type Camera, type WebGPURenderer } from 'three/webgpu'
import { uniform } from 'three/tsl'
import { bodyFrameCells } from '../../export/layout'
import { Color } from '../../palette'
import { createHoleSkin, type HoleParts, type HoleSkin } from '../blackHole/body'
import { SLOTS, holeOf, loopSeconds, paletteFrom, seededHole, specFor, type HoleKnobs } from '../blackHole/choice'
import { createDiscMesh } from '../discMesh'
import { createHoleRings } from '../blackHole/rings'
import { DEFAULT_KNOBS, type LayerTuning, type PlanetKnobs } from '../knobs'
import { createDitherMode } from '../lightRig'
import type { FrameTiming } from '../registry'
import { PLANETS } from '../values'

const TUNING: LayerTuning = { layers: PLANETS.blackHole.layers, setSeed: () => false, set: () => false }

export const createBlackHole = (rootSeed: number) => {
    const uniforms = { pixels: { value: 100 }, rotation: { value: 0 }, ditherMode: createDitherMode(), tuning: TUNING }
    const colors = SLOTS.map(() => new Vector4())
    const skins = new Map<string, HoleSkin>()
    let seed = rootSeed
    let knobs: PlanetKnobs = DEFAULT_KNOBS
    let phase = 0
    // Only switches: `disc` draws them all
    const layers = PLANETS.blackHole.layers.map(() => new Group())
    const worn = layers.map(() => true)

    const shownHole = (): HoleKnobs => {
        const hole = holeOf(seed, knobs)
        return { ...hole, look: worn[1] ? hole.look : null, ring: worn[2] ? hole.ring : 0, jetsOn: hole.jetsOn && worn[3]! }
    }
    const half = uniform(10)
    const rings = createHoleRings(() => holeOf(seed, knobs), () => hexes()[shownHole().look ? 4 : 8]!, half)
    const hexes = (): string[] => colors.map(({ x, y, z }) => new Color(x, y, z, 1).toHex())
    const sorted = { half, scale: rings.host.lens!.scale }
    const skinOf = ({ look, jetsOn, bend }: HoleKnobs, only: HoleParts['only'] = null): HoleSkin => {
        const parts: HoleParts = only === 'shadow' ? { look: null, jets: false, bend: false, only } : { look, jets: jetsOn && (!only || only === 'jets'), bend, only }
        const ringed = !only && !!knobs.rings?.some(({ on }) => on)
        const key = Object.values(parts).join() + (ringed ? ' ringed' : '')
        const skin = skins.get(key) ?? createHoleSkin(parts, uniforms.ditherMode, ringed ? sorted : null)
        skins.set(key, skin)
        return skin
    }
    const disc = createDiscMesh(skinOf(shownHole()).material)
    disc.name = 'Hole'
    const wear = (): void => {
        const hole = shownHole()
        disc.material = skinOf(hole).material
        layers.forEach((layer, index) => { layer.userData['empty'] = [false, hole.look === null, hole.ring === 0, !hole.jetsOn][index] })
    }
    wear()

    return {
        uniforms, colors, ringStar: rings.host,
        buildLayers: () => layers,
        extras: [disc],
        stillOnCustomTime: true,
        get phaseRate() { return 1 / loopSeconds(holeOf(seed, knobs)) },
        spinsRigid: true,
        byPivot: true,
        phasePerTurn: () => 360,
        // The middle of a body half a planet width in radius travels π quad widths per turn
        phasePerQuad: () => -360 / Math.PI,
        paletteForSeed: (next: number) => seededHole(next).colors.map((hex) => Color.fromHex(hex)),
        onKnobs: (next: PlanetKnobs): void => {
            knobs = next
            wear()
        },
        wear: (index: number, visible: boolean): void => {
            worn[index] = visible
            wear()
        },
        prepareFrame: (_renderer: WebGPURenderer, _camera: Camera, side: number, _timing?: FrameTiming, _live?: boolean, windowCells?: number): void => {
            const pixels = Math.max(1, uniforms.pixels.value)
            const frame = bodyFrameCells(PLANETS.blackHole, pixels, knobs, seed)
            // With fewer texels than cells, a cell is as large as a texel
            const coarse = Math.max(1, (windowCells ?? frame) / side)
            disc.scale.setScalar(frame / pixels)
            const hole = shownHole()
            const pass = layers.some(({ visible, userData }, index) => visible !== worn[index] && !userData['empty']) ? (['shadow', 'disk', 'ring', 'jets'] as const)[layers.findIndex(({ visible }) => visible)] ?? null : null
            const skin = skinOf(hole, pass)
            disc.material = skin.material
            // A ring's pass needs only the hole's depth
            skin.material.colorWrite = layers[0]!.visible || pass !== null
            // The gas winds the way that it turns, whichever way the phase runs
            const way = hole.back ? -1 : 1
            const pose = { tilt: uniforms.rotation.value * 180 / Math.PI, tip: knobs.tip, pivot: -knobs.pivot }
            rings.aim(hole, pose, -way)
            skin.write({
                // A rising phase turns clockwise, seen from the pole
                spec: specFor(pass === 'disk' ? { ...hole, ring: 0 } : hole, seed), spin: -way, phase: way * phase,
                pose,
                cells: frame / coarse, pixels: pixels / coarse,
            }, paletteFrom(hexes(), hole))
        },
        reseed: (_: unknown, next: number): void => {
            seed = next
            wear()
        },
        updateTime: (_: unknown, time: number): void => { phase = time },
        setCustomTime: (_: unknown, time: number): void => { phase = time },
        dispose: (): void => { for (const { material } of skins.values()) material.dispose() },
    }
}
