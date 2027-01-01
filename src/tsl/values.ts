import { evaporitePalette } from './planets/evaporitePalette'
import { SLOT_NAMES, fungalPalette } from './planets/fungalPalette'
import { COLOR_SETS } from './pulsar/spec'
import { SEEDED_STAR, standingStar } from './star/choice'
import { GAS_PALETTES } from './planets/gasGiantSpec'
import type { NoiseSpec, UF, UI } from './common'
import type { StarTypeId } from './settings'

/* Deep-Fold's Godot values, from the .tscn and .gd files; a deviation carries its reason. Scene 'none' is not Godot's. */

export type Vec2Tuple = readonly [number, number]
export type Vec4Tuple = readonly [number, number, number, number]

export interface LayerValues {
    node: string
    shader: string
    // Scales the mesh and the shared pixels
    quadScale: number
    pixels: number
    colors: readonly Vec4Tuple[]
    // Palette slots; absent means the next ones in order, colors before dark colors
    slots?: readonly number[]
    // Drawing order; the layer's index when absent
    order?: number
    // The node whose eye also rules this layer, or this one's for no switch at all; such a layer must have no colors
    follows?: string
    darkColors?: readonly Vec4Tuple[]
    // The layer adds this to the tilt; recipes pass bare tilt
    rotationOffset?: number
    lightOrigin?: Vec2Tuple
    timeSpeed?: number
    // update_time scalar routed through get_multiplier; 0 = frozen or self-driven
    timeK?: number
    // Time is t·RING_TIME_MULT, bypassing get_multiplier
    ringTime?: boolean
    size?: number
    sizeRange?: Vec2Tuple
    octaves?: number
    noise?: NoiseSpec
    ditherSize?: number
    shouldDither?: boolean
    lightBorder1?: number
    lightBorder2?: number
    lightBorder?: number
    cloudCover?: number
    cloudCoverRange?: Vec2Tuple
    // Share of texels a thin layer keeps, picked by the dither pattern
    veil?: number
    stretch?: number
    cloudCurve?: number
    landCutoff?: number
    riverCutoff?: number
    lakeCutoff?: number
    lightDistance1?: number
    lightDistance2?: number
    nColors?: number
    bands?: number
    ringWidth?: number
    ringPerspective?: number
    scaleRelToPlanet?: number
    diskWidth?: number
    radius?: number
    lightWidth?: number
    tilt?: number
    nLayers?: number
    layerHeight?: number
    zoom?: number
    swirl?: number
    tiles?: number
    circleAmount?: number
    circleSize?: number
    circleScale?: number
    stormWidth?: number
    stormDitherWidth?: number
    scale?: number
    // Set only by knobs.ts: live uniforms for size and octaves
    nodes?: { scale: UF, size: UF, octaves: UI, bias: UF }
    // Set only by knobs.ts while Tip is nonzero: radians; its presence compiles the tipped shaders
    tip?: UF
}

export interface PlanetValues {
    // Keys the registry and palettes
    name: string
    scene: string
    relativeScale: number
    guiZoom: number
    // Empty when a visibility toggle is useless
    layerMenu?: readonly number[]
    // Content past the largest layer's quad, in base-quad units per side
    frameOverhang?: number
    // A 3D mesh that reads Scale and Detail through rock/field.ts
    solid?: boolean
    depthBuffer?: boolean
    reachFrame?: 'beams' | 'hole'
    starType?: StarTypeId
    // Bytes a texel: both beams' targets up to largestSide, and the light in pulsar/flow.ts at any side
    beamBake?: { largestSide: number, texelBytes: number, flowBytes: number }
    ringHost?: boolean
    // Passes sort by depth, so each is drawn cut by the ones below it
    cutPasses?: boolean
    legacy?: boolean
    slotNames?: readonly string[]
    layers: readonly LayerValues[]
}

const MAIN = { hash: 15.5453 } as const
const DRY = { hash: 43758.5453 } as const

const tupleOf = (hex: string): Vec4Tuple => {
    const value = Number.parseInt(hex.slice(1), 16)
    return [(value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255, 1]
}
const PULSAR_COLORS = COLOR_SETS.lighthouse.colors.map(tupleOf)
const STAR_COLORS = standingStar(1, SEEDED_STAR).colors.map(tupleOf)
// Only their count matters: the model colors every seed
const DEAD_COLORS = Array.from({ length: 14 }, (): Vec4Tuple => [1, 1, 1, 1])
const EVAPORITE_COLORS = evaporitePalette(1).map(({ r, g, b, a }): Vec4Tuple => [r, g, b, a])
const FUNGAL_COLORS = fungalPalette(1).map(tupleOf)
const GAS_COLORS = GAS_PALETTES.sand.map(tupleOf)
// The four layers read one elevation field
const PLAYA = {
    shader: 'none', quadScale: 1, pixels: 100.0, lightOrigin: [0.34, 0.32],
    timeSpeed: 0.2, timeK: 0.02, size: 5.0, octaves: 3,
} as const

export const PLANETS = {
    terranWet: {
        name: 'Temperate World',
        ringHost: true,
        scene: 'Rivers/Rivers.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Land', shader: 'Rivers/LandRivers.gdshader', quadScale: 1,
                pixels: 100.0, rotationOffset: 0.2, lightOrigin: [0.39, 0.39],
                timeSpeed: 0.1, timeK: 0.02, ditherSize: 3.951, shouldDither: true,
                lightBorder1: 0.287, lightBorder2: 0.476, riverCutoff: 0.368,
                size: 4.6, octaves: 6, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [0.388235, 0.670588, 0.247059, 1], [0.231373, 0.490196, 0.309804, 1],
                    [0.184314, 0.341176, 0.32549, 1], [0.156863, 0.207843, 0.25098, 1],
                    [0.309804, 0.643137, 0.721569, 1], [0.25098, 0.286275, 0.45098, 1],
                ],
            },
            {
                node: 'Cloud', shader: 'LandMasses/Clouds.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.39, 0.39],
                timeSpeed: 0.1, timeK: 0.01,
                cloudCover: 0.47, cloudCoverRange: [0.35, 0.6], stretch: 2.0, cloudCurve: 1.3,
                lightBorder1: 0.52, lightBorder2: 0.62,
                size: 7.315, octaves: 2, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.960784, 1, 0.909804, 1], [0.87451, 0.878431, 0.909804, 1],
                    [0.407843, 0.435294, 0.6, 1], [0.25098, 0.286275, 0.45098, 1],
                ],
            },
        ],
    },
    terranDry: {
        name: 'Desert World',
        ringHost: true,
        scene: 'DryTerran/DryTerran.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Land', shader: 'DryTerran/DryTerran.tscn (inline)', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.4, 0.3],
                timeSpeed: 0.1, timeK: 0.02, ditherSize: 2.0, shouldDither: true,
                lightDistance1: 0.362, lightDistance2: 0.525, nColors: 5,
                size: 8.0, octaves: 3, noise: { ...DRY, tiling: 'planet' },
                colors: [
                    [1, 0.537255, 0.2, 1], [0.901961, 0.270588, 0.223529, 1],
                    [0.678431, 0.184314, 0.270588, 1], [0.321569, 0.2, 0.247059, 1],
                    [0.239216, 0.160784, 0.211765, 1],
                ],
            },
            {
                // Not Godot's: its colors are the ground's, lightened
                node: 'Dust', shader: 'LandMasses/Clouds.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.4, 0.3],
                timeSpeed: 0.25, timeK: 0.01,
                cloudCover: 0.72, veil: 0.6, stretch: 5.0, cloudCurve: 1.3,
                lightBorder1: 0.42, lightBorder2: 0.58,
                size: 6.0, octaves: 3, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [1, 0.85, 0.68, 1], [0.94, 0.64, 0.45, 1],
                    [0.7, 0.36, 0.32, 1], [0.37, 0.23, 0.25, 1],
                ],
            },
        ],
    },
    islands: {
        name: 'Archipelago World',
        ringHost: true,
        scene: 'LandMasses/LandMasses.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Water', shader: 'LandMasses/PlanetUnder.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.39, 0.39],
                timeSpeed: 0.1, timeK: 0.02, ditherSize: 2.0, shouldDither: true,
                lightBorder1: 0.4, lightBorder2: 0.6,
                size: 5.228, octaves: 3, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [0.572549, 0.909804, 0.752941, 1], [0.309804, 0.643137, 0.721569, 1],
                    [0.172549, 0.207843, 0.301961, 1],
                ],
            },
            {
                node: 'Land', shader: 'LandMasses/PlanetLandmass.gdshader', quadScale: 1,
                pixels: 100.0, rotationOffset: 0.2, lightOrigin: [0.39, 0.39],
                timeSpeed: 0.2, timeK: 0.02,
                lightBorder1: 0.32, lightBorder2: 0.534, landCutoff: 0.633,
                size: 4.292, octaves: 6, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [0.784314, 0.831373, 0.364706, 1], [0.388235, 0.670588, 0.247059, 1],
                    [0.184314, 0.341176, 0.32549, 1], [0.156863, 0.207843, 0.25098, 1],
                ],
            },
            {
                node: 'Cloud', shader: 'LandMasses/Clouds.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.39, 0.39],
                timeSpeed: 0.47, timeK: 0.01,
                cloudCover: 0.415, cloudCoverRange: [0.35, 0.6], stretch: 2.0, cloudCurve: 1.3,
                lightBorder1: 0.52, lightBorder2: 0.62,
                size: 7.745, octaves: 2, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.87451, 0.878431, 0.909804, 1], [0.639216, 0.654902, 0.760784, 1],
                    [0.407843, 0.435294, 0.6, 1], [0.25098, 0.286275, 0.45098, 1],
                ],
            },
        ],
    },
    noAtmosphere: {
        name: 'Barren',
        ringHost: true,
        scene: 'NoAtmosphere/NoAtmosphere.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Ground', shader: 'NoAtmosphere/NoAtmosphere.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.25, 0.25],
                timeSpeed: 0.4, timeK: 0.02, ditherSize: 2.0, shouldDither: true,
                lightBorder1: 0.615, lightBorder2: 0.729,
                size: 8.0, octaves: 4, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.639216, 0.654902, 0.760784, 1], [0.298039, 0.407843, 0.521569, 1],
                    [0.227451, 0.247059, 0.368627, 1],
                ],
            },
            {
                // Coarser than the ground on purpose
                node: 'Craters', shader: 'NoAtmosphere/Craters.gdshader', quadScale: 1,
                pixels: 87.419, lightOrigin: [0.25, 0.25],
                timeSpeed: 0.001, timeK: 0.02, lightBorder: 0.465,
                size: 5.0, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.298039, 0.407843, 0.521569, 1], [0.227451, 0.247059, 0.368627, 1],
                ],
            },
        ],
    },
    gasGiant1: {
        name: 'Gas Giant',
        ringHost: true,
        scene: 'none',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layerMenu: [],
        layers: [
            {
                // Size and octaves only mark Scale and Detail as live; the layer reads both knobs as uniforms.
                node: 'Clouds', shader: 'none', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.16, 0.18], size: 2.7, octaves: 3,
                colors: GAS_COLORS,
            },
        ],
    },
    legacyGasGiant: {
        name: 'Legacy Gas Giant',
        legacy: true,
        ringHost: true,
        scene: 'GasPlanet/GasPlanet.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Cloud', shader: 'GasPlanet/GasPlanet.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.25, 0.25],
                timeSpeed: 0.7, timeK: 0.005,
                cloudCover: 0.0, stretch: 1.0, cloudCurve: 1.3,
                // Inverted terminator on purpose
                lightBorder1: 0.692, lightBorder2: 0.666,
                size: 9.0, octaves: 5, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.231373, 0.12549, 0.152941, 1], [0.231373, 0.12549, 0.152941, 1],
                    [0, 0, 0, 1], [0.129412, 0.0941176, 0.105882, 1],
                ],
            },
            {
                node: 'Cloud2', shader: 'GasPlanet/GasPlanet.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.25, 0.25],
                timeSpeed: 0.47, timeK: 0.005,
                cloudCover: 0.538, cloudCoverRange: [0.28, 0.5], stretch: 1.0, cloudCurve: 1.3,
                lightBorder1: 0.439, lightBorder2: 0.746,
                size: 9.0, octaves: 5, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.941176, 0.709804, 0.254902, 1], [0.811765, 0.458824, 0.168627, 1],
                    [0.670588, 0.317647, 0.188235, 1], [0.490196, 0.219608, 0.2, 1],
                ],
            },
        ],
    },
    legacyRingedGasGiant: {
        name: 'Legacy Ringed Gas Giant',
        legacy: true,
        ringHost: true,
        scene: 'GasPlanetLayers/GasPlanetLayers.tscn',
        relativeScale: 3.0,
        guiZoom: 2.5,
        layers: [
            {
                node: 'GasLayers', shader: 'GasPlanetLayers/GasLayers.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [-0.1, 0.3],
                timeSpeed: 0.05, timeK: 0.004,
                cloudCover: 0.61, stretch: 2.204, cloudCurve: 1.376,
                lightBorder1: 0.52, lightBorder2: 0.62, bands: 0.892,
                shouldDither: true, nColors: 3,
                size: 10.107, octaves: 3, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [0.933333, 0.764706, 0.603922, 1], [0.85098, 0.627451, 0.4, 1],
                    [0.560784, 0.337255, 0.231373, 1],
                ],
                darkColors: [
                    [0.4, 0.223529, 0.192157, 1], [0.270588, 0.156863, 0.235294, 1],
                    [0.133333, 0.12549, 0.203922, 1],
                ],
            },
            {
                node: 'Ring', shader: 'GasPlanetLayers/Ring.gdshader', quadScale: 3,
                pixels: 300.0, rotationOffset: 0.7, lightOrigin: [-0.1, 0.3],
                timeSpeed: 0.2, ringTime: true,
                lightBorder1: 0.52, lightBorder2: 0.62,
                ringWidth: 0.127, ringPerspective: 6.0, scaleRelToPlanet: 6.0, nColors: 3,
                size: 15.0, octaves: 4, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [0.933333, 0.764706, 0.603922, 1], [0.701961, 0.478431, 0.313726, 1],
                    [0.560784, 0.337255, 0.231373, 1],
                ],
                darkColors: [
                    [0.333333, 0.188235, 0.211765, 1], [0.196078, 0.137255, 0.215686, 1],
                    [0.133333, 0.12549, 0.203922, 1],
                ],
            },
        ],
    },
    iceWorld: {
        name: 'Ice World',
        ringHost: true,
        scene: 'IceWorld/IceWorld.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Land', shader: 'LandMasses/PlanetUnder.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.3, 0.3],
                timeSpeed: 0.25, timeK: 0.02, ditherSize: 2.0, shouldDither: true,
                lightBorder1: 0.48, lightBorder2: 0.632,
                size: 8.0, octaves: 2, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [0.980392, 1, 1, 1], [0.780392, 0.831373, 0.882353, 1],
                    [0.572549, 0.560784, 0.721569, 1],
                ],
            },
            {
                // Near-zero light borders on purpose
                node: 'Lakes', shader: 'IceWorld/IceWorld.tscn (inline)', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.3, 0.3],
                timeSpeed: 0.2, timeK: 0.02,
                lightBorder1: 0.024, lightBorder2: 0.047, lakeCutoff: 0.55,
                size: 10.0, octaves: 3, noise: { ...DRY, tiling: 'planet' },
                colors: [
                    [0.309804, 0.643137, 0.721569, 1], [0.298039, 0.407843, 0.521569, 1],
                    [0.227451, 0.247059, 0.368627, 1],
                ],
            },
            {
                node: 'Clouds', shader: 'LandMasses/Clouds.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.3, 0.3],
                timeSpeed: 0.1, timeK: 0.01,
                cloudCover: 0.546, stretch: 2.5, cloudCurve: 1.3,
                lightBorder1: 0.566, lightBorder2: 0.781,
                size: 4.0, octaves: 4, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.882353, 0.94902, 1, 1], [0.752941, 0.890196, 1, 1],
                    [0.368627, 0.439216, 0.647059, 1], [0.25098, 0.286275, 0.45098, 1],
                ],
            },
        ],
    },
    lavaWorld: {
        name: 'Lava World',
        ringHost: true,
        scene: 'LavaWorld/LavaWorld.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                node: 'Land', shader: 'NoAtmosphere/NoAtmosphere.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.3, 0.3],
                timeSpeed: 0.2, timeK: 0.02, ditherSize: 2.0, shouldDither: true,
                lightBorder1: 0.4, lightBorder2: 0.6,
                size: 10.0, octaves: 3, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.560784, 0.301961, 0.341176, 1], [0.321569, 0.2, 0.247059, 1],
                    [0.239216, 0.160784, 0.211765, 1],
                ],
            },
            {
                node: 'Craters', shader: 'NoAtmosphere/Craters.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.3, 0.3],
                timeSpeed: 0.2, timeK: 0.02, lightBorder: 0.4,
                // Godot's 3.5 rounds up for the loop, so its craters slide 14% faster than the lava.
                size: 4.0, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.321569, 0.2, 0.247059, 1], [0.239216, 0.160784, 0.211765, 1],
                ],
            },
            {
                // Near-zero light borders on purpose: lava self-illuminates. lavaWorld.ts replaces riverCutoff for each seed.
                node: 'LavaRivers', shader: 'LavaWorld/Rivers.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.3, 0.3],
                timeSpeed: 0.2, timeK: 0.02,
                lightBorder1: 0.019, lightBorder2: 0.036, riverCutoff: 0.579,
                size: 10.0, octaves: 4, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [1, 0.537255, 0.2, 1], [0.901961, 0.270588, 0.223529, 1],
                    [0.678431, 0.184314, 0.270588, 1],
                ],
            },
        ],
    },
    asteroid: {
        name: 'Asteroid',
        scene: 'none',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layerMenu: [],
        solid: true,
        layers: [
            {
                node: 'Asteroid', shader: 'none', quadScale: 1,
                pixels: 100.0, lightOrigin: [0.08, 0.08],
                colors: [
                    [0.639216, 0.654902, 0.760784, 1], [0.298039, 0.407843, 0.521569, 1],
                    [0.227451, 0.247059, 0.368627, 1],
                ],
            },
        ],
    },
    legacyBlackHole: {
        name: 'Legacy Black Hole',
        legacy: true,
        scene: 'BlackHole/BlackHole.tscn',
        relativeScale: 2.0,
        guiZoom: 2.0,
        layers: [
            {
                node: 'BlackHole', shader: 'BlackHole/BlackHole.gdshader', quadScale: 1,
                pixels: 100.0, radius: 0.247, lightWidth: 0.028,
                colors: [
                    [0.152941, 0.152941, 0.211765, 1], [1, 1, 0.921569, 1],
                    [0.929412, 0.482353, 0.223529, 1],
                ],
            },
            {
                node: 'Disk', shader: 'BlackHole/BlackHoleRing.gdshader', quadScale: 3,
                // The scene's 0.766 is dead; the .gd runtime adds 0.7
                pixels: 300.0, rotationOffset: 0.7, lightOrigin: [0.607, 0.444],
                timeSpeed: 0.2, ringTime: true, shouldDither: true,
                diskWidth: 0.065, ringPerspective: 14.0, nColors: 5,
                size: 6.598, octaves: 3, noise: { ...MAIN, tiling: 'planet' },
                colors: [
                    [1, 1, 0.921569, 1], [1, 0.960784, 0.25098, 1], [1, 0.721569, 0.290196, 1],
                    [0.929412, 0.482353, 0.223529, 1], [0.741176, 0.25098, 0.207843, 1],
                ],
            },
        ],
    },
    galaxy: {
        name: 'Galaxy',
        scene: 'Galaxy/Galaxy.tscn',
        relativeScale: 1.0,
        guiZoom: 2.5,
        layerMenu: [],
        layers: [
            {
                // colors[6] is a deliberate headroom slot beyond n_colors, reachable via the clamp
                node: 'Galaxy', shader: 'Galaxy/Galaxy.gdshader', quadScale: 1,
                pixels: 200.0, rotationOffset: 0.674,
                timeSpeed: 1.0, timeK: 0.04, ditherSize: 2.0, shouldDither: true,
                nColors: 6, tilt: 3.0, nLayers: 4.0, layerHeight: 0.4, zoom: 1.375, swirl: -9.0,
                size: 7.0, octaves: 1, noise: { ...MAIN, tiling: 'none' },
                colors: [
                    [1, 1, 0.921569, 1], [1, 0.913725, 0.552941, 1], [0.709804, 0.878431, 0.4, 1],
                    [0.396078, 0.647059, 0.4, 1], [0.223529, 0.364706, 0.392157, 1],
                    [0.196078, 0.223529, 0.301961, 1], [0.196078, 0.160784, 0.278431, 1],
                ],
            },
        ],
    },
    star: {
        name: 'Star',
        scene: 'none',
        // With guiZoom 1, the disc fills half the stage's shorter side
        relativeScale: 1.3,
        guiZoom: 1.0,
        starType: 'star',
        depthBuffer: true,
        ringHost: true,
        layers: [
            { node: 'Surface', shader: 'none', quadScale: 1, pixels: 100.0, order: 1, size: 5, octaves: 4, colors: STAR_COLORS.slice(0, 7) },
            { node: 'Corona', shader: 'none', quadScale: 1, pixels: 100.0, order: 3, colors: STAR_COLORS.slice(7, 10) },
            { node: 'Prominences', shader: 'none', quadScale: 1, pixels: 100.0, order: 2, colors: STAR_COLORS.slice(10) },
            { node: 'CoronaBack', shader: 'none', quadScale: 1, pixels: 100.0, order: 0, follows: 'Corona', colors: [] },
        ],
    },
    deadStar: {
        name: 'Dead Star',
        scene: 'none',
        relativeScale: 1.3,
        guiZoom: 1.0,
        starType: 'deadStar',
        depthBuffer: true,
        ringHost: true,
        cutPasses: true,
        layers: [
            { node: 'Surface', shader: 'none', quadScale: 1, pixels: 100.0, order: 1, size: 5, octaves: 4, colors: DEAD_COLORS.slice(0, 7), slots: [0, 1, 2, 3, 4, 5, 6, 10, 11] },
            { node: 'Glow', shader: 'none', quadScale: 1, pixels: 100.0, order: -1, colors: DEAD_COLORS.slice(7, 10), slots: [7, 8, 9] },
            { node: 'Field', shader: 'none', quadScale: 1, pixels: 100.0, order: 600, colors: DEAD_COLORS.slice(10), slots: [12, 13] },
        ],
    },
    legacyStar: {
        name: 'Legacy Star',
        legacy: true,
        scene: 'Star/Star.tscn',
        relativeScale: 2.0,
        guiZoom: 2.0,
        layers: [
            {
                node: 'Blobs', shader: 'Star/StarBlobs.gdshader', quadScale: 2,
                pixels: 200.0,
                timeSpeed: 0.05, timeK: 0.01,
                circleAmount: 2.0, circleSize: 1.0,
                size: 4.93, octaves: 4, noise: { ...MAIN, tiling: 'simple' },
                colors: [[1, 1, 0.894118, 1]],
            },
            {
                node: 'Star', shader: 'Star/Star.gdshader', quadScale: 1,
                pixels: 100.0,
                timeSpeed: 0.05, timeK: 0.005, shouldDither: true,
                nColors: 4, tiles: 1.0,
                size: 4.463, octaves: 4, noise: { ...MAIN, tiling: 'simple' },
                colors: [
                    [0.960784, 1, 0.909804, 1], [0.466667, 0.839216, 0.756863, 1],
                    [0.109804, 0.572549, 0.654902, 1], [0.0117647, 0.243137, 0.368627, 1],
                ],
            },
            {
                // storm_dither_width 0.0 deliberately overrides the shader default 0.07
                node: 'StarFlares', shader: 'Star/StarFlares.gdshader', quadScale: 2,
                pixels: 200.0,
                timeSpeed: 0.05, timeK: 0.015, shouldDither: true,
                stormWidth: 0.3, stormDitherWidth: 0.0, scale: 1.0,
                circleAmount: 2.0, circleScale: 1.0,
                size: 1.6, octaves: 4, noise: { ...MAIN, tiling: 'simple' },
                colors: [[0.466667, 0.839216, 0.756863, 1], [1, 1, 0.894118, 1]],
            },
        ],
    },
    legacyAsteroid: {
        name: 'Legacy Asteroid',
        legacy: true,
        scene: 'Asteroids/Asteroid.tscn',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            {
                // update_time is a no-op; set_custom_time spins via rotation = t·2π instead
                node: 'Asteroid', shader: 'Asteroids/Asteroids.gdshader', quadScale: 1,
                pixels: 100.0, lightOrigin: [0, 0],
                timeSpeed: 0.4, timeK: 0, shouldDither: true,
                size: 5.294, sizeRange: [2, 7], octaves: 2, noise: { ...MAIN, tiling: 'none' },
                colors: [
                    [0.639216, 0.654902, 0.760784, 1], [0.298039, 0.407843, 0.521569, 1],
                    [0.227451, 0.247059, 0.368627, 1],
                ],
            },
        ],
    },
    evaporite: {
        name: 'Evaporite World',
        ringHost: true,
        scene: 'none',
        relativeScale: 1.0,
        guiZoom: 1.0,
        layers: [
            { ...PLAYA, node: 'SaltFlats', colors: EVAPORITE_COLORS.slice(0, 7) },
            { ...PLAYA, node: 'Cracks', colors: EVAPORITE_COLORS.slice(7, 9) },
            { ...PLAYA, node: 'Terraces', colors: EVAPORITE_COLORS.slice(9, 17) },
            // 1 − cover
            { ...PLAYA, node: 'Brine', cloudCoverRange: [0.54, 0.75], colors: EVAPORITE_COLORS.slice(17, 25) },
        ],
    },
    fungal: {
        name: 'Fungal World',
        ringHost: true,
        scene: 'none',
        relativeScale: 1.0,
        guiZoom: 1.0,
        depthBuffer: true,
        cutPasses: true,
        slotNames: SLOT_NAMES,
        layers: [
            { node: 'Ground', shader: 'none', quadScale: 1, pixels: 100.0, lightOrigin: [0.32, 0.34], size: 5, octaves: 3, colors: [...FUNGAL_COLORS.slice(0, 12), FUNGAL_COLORS[22]!], slots: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 22] },
            { node: 'Pools', shader: 'none', quadScale: 1, pixels: 100.0, lightOrigin: [0.32, 0.34], colors: FUNGAL_COLORS.slice(12, 16), slots: [12, 13, 14, 21] },
            { node: 'Mycelia', shader: 'none', quadScale: 1, pixels: 100.0, lightOrigin: [0.32, 0.34], colors: FUNGAL_COLORS.slice(16, 22), slots: [15, 16, 17, 18, 19, 20] },
            // After the ring system's depth reset at 1000, and before its rings
            { node: 'Caps', shader: 'none', quadScale: 1, pixels: 100.0, lightOrigin: [0.32, 0.34], order: 500.5, colors: FUNGAL_COLORS.slice(23), slots: [23, 24, 25, 26, 27] },
        ],
    },
    blackHole: {
        name: 'Black Hole',
        scene: 'none',
        relativeScale: 1.0,
        guiZoom: 1.0,
        reachFrame: 'hole',
        ringHost: true,
        cutPasses: true,
        // blackHole/choice.ts names the slots and colors each seed
        layers: ([['Shadow', 0], ['Disk', 8], ['PhotonRing', 1], ['Jets', 5]] as const).map(([node, count]) => ({
            node, shader: 'none', quadScale: 1, pixels: 100.0, colors: Array<Vec4Tuple>(count).fill([1, 1, 1, 1]), ...(count === 0 && { follows: node }),
        })),
    },
    pulsar: {
        name: 'Pulsar',
        scene: 'none',
        // Small: the stage fits the beams' reach
        relativeScale: 0.5,
        guiZoom: 2.0,
        layerMenu: [],
        reachFrame: 'beams',
        depthBuffer: true,
        beamBake: { largestSide: 2048, texelBytes: 32, flowBytes: 8 },
        layers: [{ node: 'Pulsar', shader: 'none', quadScale: 2, pixels: 100.0, colors: PULSAR_COLORS }],
    },
} as const satisfies Record<string, PlanetValues>

export type PlanetTypeId = keyof typeof PLANETS

const SELF_LIT: readonly PlanetTypeId[] = ['blackHole', 'legacyBlackHole', 'galaxy', 'star', 'deadStar', 'legacyStar', 'pulsar']
/* No light rig, so nothing casts a shadow on it or its rings */
export const isSelfLit = (type: PlanetTypeId): boolean => SELF_LIT.includes(type)
