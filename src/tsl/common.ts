import {
    Fn, If, Loop, float, vec2, vec4, floor, fract, sin, dot, mix, mod, sqrt, step,
    length, smoothstep, cos, min, positionGeometry, uniform,
} from 'three/tsl'
import { Vector3 } from 'three/webgpu'
import type { Node, UniformNode, Vector4 as V4 } from 'three/webgpu'
import { GODOT_DIRECTION, convertSeed } from '../rng'
import type { LayerValues } from './values'

export type NF = Node<'float'>
export type NV2 = Node<'vec2'>
export type NV3 = Node<'vec3'>
export type NV4 = Node<'vec4'>

export type UF = UniformNode<'float', number>
export type UI = UniformNode<'int', number>
export type UV3 = UniformNode<'vec3', Vector3>
export type UV4 = UniformNode<'vec4', V4>

/* Godot's y-down UV, 0–1 across the quad; oversized layers keep it through mesh.scale */
export const planetUv = Fn(() => {
    return vec2(positionGeometry.x.add(0.5), float(0.5).sub(positionGeometry.y))
})

// No +0.5, as in Godot: the grid stays symmetric about the center
export const pixelize = Fn(([uv, pixels]: [NV2, NF]) => {
    return floor(uv.mul(pixels)).div(pixels)
})

export const seedUniform = (rootSeed: number): UV3 => uniform(new Vector3(...convertSeed(rootSeed)))

/* 'planet' wraps 2:1 to fake a far side, 'simple' wraps square, 'none' never tiles. 'doubling' (not Godot's) doubles its square per octave. */
export type NoiseTiling = 'planet' | 'simple' | 'none' | 'doubling'
export interface NoiseSpec {
    // 15.5453, except 43758.5453 for Terran Dry and the Ice World lakes
    hash: number
    tiling: NoiseTiling
    // A one-cell lattice hashes every point alike and flattens the noise; knobs.ts sets 2
    minimumPeriod?: number
    // Mean of the octaves Detail removed (negative when added); live layers only
    octaveBias?: UF
    // Hash direction from the seed; Godot seeds keep a literal, since a uniform rounds a few pixels differently
    seeded?: boolean
}

// floor(size+0.5): WGSL round() is half-even, Godot's is half-up
export const roundedSize = (size: NF): NF => floor(size.add(0.5))

const latticePeriod = (size: NF, { tiling, minimumPeriod }: NoiseSpec): NV2 => {
    const cells = roundedSize(size)
    const period = (tiling === 'planet' ? vec2(2.0, 1.0) : vec2(1.0, 1.0)).mul(cells)
    return minimumPeriod === undefined ? period : period.max(minimumPeriod)
}

export const makeRand = (spec: NoiseSpec) => {
    // float32 sines times 43758 differ visibly between WebGPU and WebGL2, so only Godot seeds keep that hash
    const hash = spec.seeded ? Math.min(spec.hash, 40) : spec.hash
    return Fn(([coord, seed, size]: [NV2, NV3, NF]) => {
        const c = spec.tiling === 'none' ? vec2(coord) : mod(coord, latticePeriod(size, spec))
        return fract(sin(dot(c.xy, spec.seeded ? seed.yz : vec2(...GODOT_DIRECTION))).mul(hash).mul(seed.x))
    })
}

export const makeValueNoise = (spec: NoiseSpec) => {
    const rand = makeRand(spec)
    return Fn(([coord, seed, size]: [NV2, NV3, NF]) => {
        const i = floor(coord)
        const f = fract(coord)
        const a = rand(i, seed, size)
        const b = rand(i.add(vec2(1.0, 0.0)), seed, size)
        const c = rand(i.add(vec2(0.0, 1.0)), seed, size)
        const d = rand(i.add(vec2(1.0, 1.0)), seed, size)
        const cubic = f.mul(f).mul(float(3.0).sub(f.mul(2.0)))
        return mix(a, b, cubic.x)
            .add(c.sub(a).mul(cubic.y).mul(float(1.0).sub(cubic.x)))
            .add(d.sub(b).mul(cubic.x).mul(cubic.y))
    })
}

export const layerSize = (v: LayerValues, fallback: number): NF => v.nodes?.size ?? float(v.size ?? fallback)

export const layerOctaves = (v: LayerValues, fallback: number): number | UI => v.nodes?.octaves ?? v.octaves ?? fallback

export const makeFbm = (octaves: number | UI, spec: NoiseSpec) => {
    const noise = makeValueNoise(spec)
    return Fn(([coord, seed, size]: [NV2, NV3, NF]) => {
        const value = float(0.0).toVar()
        const co = vec2(coord).toVar()
        const scale = float(0.5).toVar()
        const cells = spec.tiling === 'doubling' ? roundedSize(size).toVar() : null
        Loop(octaves, () => {
            value.addAssign(noise(co, seed, cells ?? size).mul(scale))
            cells?.mulAssign(2.0)
            co.mulAssign(2.0)
            scale.mulAssign(0.5)
        })
        // Floored at 0: pow() and palette lookups break on negative noise
        return spec.octaveBias ? value.add(spec.octaveBias).max(0.0) : value
    })
}

/* Leukbaars circle noise */
export const makeCircleNoise = (spec: NoiseSpec) => {
    const rand = makeRand(spec)
    return Fn(([uvIn, seed, size]: [NV2, NV3, NF]) => {
        const uv = vec2(uvIn).toVar()
        const uvY = floor(uv.y).toVar()
        uv.assign(vec2(uv.x.add(uvY.mul(0.31)), uv.y))
        const f = fract(uv)
        const h = rand(vec2(floor(uv.x), uvY), seed, size)
        const m = length(f.sub(0.25).sub(h.mul(0.5)))
        // h is 0 in 1 of size² cells; epsilon dodges WGSL's undefined smoothstep(0,0,x)
        const r = h.mul(0.25).max(0.000001)
        return smoothstep(0.0, r, m.mul(0.75))
    })
}

export const rotateUv = Fn(([coord, angle]: [NV2, NF]) => {
    const c = coord.sub(0.5)
    const x = c.x.mul(cos(angle)).sub(c.y.mul(sin(angle)))
    const y = c.x.mul(sin(angle)).add(c.y.mul(cos(angle)))
    return vec2(x, y).add(0.5)
})

export const spherify = Fn(([uv]: [NV2]) => {
    const centered = uv.mul(2.0).sub(1.0)
    // The radicand goes negative outside the disc, where sqrt is undefined
    const z = sqrt(float(1.0).sub(dot(centered.xy, centered.xy)).max(0.0))
    return centered.div(z.add(1.0)).mul(0.5).add(0.5)
})

/* Leans the north pole `tip` radians toward the viewer, then projects from the body's back pole, so tip 0 is spherify.
   Layers compile this only while Tip is nonzero, so Tip 0 keeps the plain spherify shader. */
export const tipMap = Fn(([uv, tip]: [NV2, NF]) => {
    const c = uv.mul(2.0).sub(1.0).toVar()
    const z = sqrt(float(1.0).sub(dot(c, c)).max(0.0)).toVar()
    const s = sin(tip).toVar()
    const co = cos(tip).toVar()
    // y-down: the top limb shows past the north pole once it leans toward the viewer
    const by = c.y.mul(co).sub(z.mul(s))
    const bz = c.y.mul(s).add(z.mul(co))
    return vec2(c.x, by).div(bz.add(1.0)).mul(0.5).add(0.5)
})

/* Tilt, tip, project, then the layer's offset, so every layer of one body tips about the same axis */
export const tipSphere = (uv: NV2, rotation: NF, tip: NF, offset = 0): NV2 => {
    const projected = tipMap(rotateUv(uv, rotation), tip)
    return offset === 0 ? projected : rotateUv(projected, float(offset))
}

/* Tipped layers: the scroll cut to whole lattice periods with a floor-based remainder, so the guard holds at any time
   and in either direction. 2·round(size) is a whole number of periods for every tiling. */
export const wrapScroll = (scroll: NF, size: NF): NF => {
    const period = roundedSize(size).mul(2.0)
    return scroll.sub(floor(scroll.div(period)).mul(period))
}

/* Whole noise periods (8 each way of a 2:1 or square lattice), so the far limb's negative coordinates stay positive.
   Circle noise shifts its rows by the row number, so it takes only the x guard. */
export const tipGuard = (size: NF): NV2 => vec2(roundedSize(size).mul(16.0), roundedSize(size).mul(8.0))

/* 0.49999, not 0.5: exactly 0.5 makes edge pixels buggy */
export const circleCutout = Fn(([uv]: [NV2]) => {
    return step(length(uv.sub(vec2(0.5))), 0.49999)
})

/* Some compilers round a rare color-edge texel differently inside this branch */
export const whereVisible = (alpha: NF, shade: () => NV4): NV4 => {
    const color = vec4(0.0).toVar()
    If(alpha.greaterThan(0.0), () => { color.assign(shade()) })
    return color
}

export const posterize = Fn(([value, steps]: [NF, NF]) => {
    return floor(value.mul(steps)).div(steps)
})

// Godot clamps these (DryTerran.tscn:118, Ring.gdshader:109); keep the min
export const posterizeClamp = Fn(([value, steps, maxVal]: [NF, NF, NF]) => {
    return min(floor(value.mul(steps)).div(steps), maxVal)
})

// BlackHoleRing.gdshader:150–152: a clamped integer palette index
export const posterizeIndex = Fn(([value, nMinus1]: [NF, NF]) => {
    return min(floor(value.mul(nMinus1)), nMinus1)
})

/* Planet.gd:25–26: time = t·multiplier·k cancels time_speed and loops the noise over one size period */
export const getMultiplier = (size: number, timeSpeed: number): number =>
    (Math.round(size) * 2) / timeSpeed

/* LandMasses.gd:29–32 update_time scalar: scrolls round(size)·2·k per phase second */
export const layerRate = ({ size, timeSpeed, timeK }: { size: number, timeSpeed: number, timeK: number }): number =>
    getMultiplier(size, timeSpeed) * timeK

/* Phase plus Pivot's share of a loop, wrapped to 0–1, so phase 1 draws exactly what phase 0 does */
export const turned = (phase: number, pivot: number): number => phase + pivot - Math.floor(phase + pivot)

const TURN_DEAD_ZONE = 0.03

/* Clockwise turns (y down) between two quad points about the center, in a disc's plane: `rotation` undone as rotateUv
   does, then the axes scaled. 0 for a point within the dead zone, where the angle jumps. */
export const discTurns = (from: { x: number, y: number }, to: { x: number, y: number }, rotation = 0, sx = 1, sy = 1): number => {
    if (Math.min(Math.hypot(from.x - 0.5, from.y - 0.5), Math.hypot(to.x - 0.5, to.y - 0.5)) < TURN_DEAD_ZONE) return 0
    const plane = ({ x, y }: { x: number, y: number }): [number, number] => {
        const [px, py] = [x - 0.5, y - 0.5]
        return [(px * Math.cos(rotation) - py * Math.sin(rotation)) * sx, (px * Math.sin(rotation) + py * Math.cos(rotation)) * sy]
    }
    const [[ax, ay], [bx, by]] = [plane(from), plane(to)]
    return Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (2 * Math.PI)
}

/* CPU copy of tipSphere's x for a quad point, centered spherify units; radians. A point off the disc reads as the rim. */
export const surfaceX = ({ x, y }: { x: number, y: number }, rotation: number, tip: number): number => {
    const [px, py] = [x - 0.5, y - 0.5]
    const c = [2 * (px * Math.cos(rotation) - py * Math.sin(rotation)), 2 * (px * Math.sin(rotation) + py * Math.cos(rotation))]
    const rim = Math.max(1, Math.hypot(c[0], c[1]))
    const [cx, cy] = [c[0] / rim, c[1] / rim]
    const z = Math.sqrt(Math.max(0, 1 - cx * cx - cy * cy))
    return cx / Math.max(0.05, cy * Math.sin(tip) + z * Math.cos(tip) + 1) * 0.5
}

export const SPHERE_CENTER_SLOPE = 0.5

export const layerPhasePerQuad = (layer: { size: number, timeSpeed: number, timeK: number }): number =>
    -layer.size * SPHERE_CENTER_SLOPE / (layerRate(layer) * layer.timeSpeed)

// GasPlanetLayers.gd:38, BlackHole.gd: ring/disk time is t·314.15·0.004; 100π makes the live wrap at 1,000 land on whole turns
export const RING_TIME_MULT = 100 * Math.PI * 0.004
