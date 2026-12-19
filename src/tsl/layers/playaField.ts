import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Node } from 'three/webgpu'
import {
    Fn, If, Loop, abs, clamp, cos, dot, float, floor, fract, max, mix, mod, sign, sin, sqrt, step, uint, uniform, vec2, vec3, vec4,
} from 'three/tsl'
import { layerOctaves, layerSize, pixelize, planetUv, tipMap } from '../common'
import { createLighting } from '../lighting'
import type { NF, NV2, NV3, NV4 } from '../common'
import type { LightRig } from '../lightRig'
import type { LayerValues } from '../values'

type NU = Node<'uint'>

const DRIEST = -0.42
const FULLEST = 0.34
export const brineLevel = (dryness: number): number => FULLEST + (DRIEST - FULLEST) * dryness
// Puts the brine under the lowest elevation at any Detail
export const BONE_DRY = 1.31

// Elevation and chemistry units
const BAR_TOP = -0.03
const BAR_WIDTH = 0.05
// Elevation cells
const WAVE_CELLS = 2.5
const WAVE_REACH = 0.2

export const createPlayaUniforms = (rig: LightRig) => ({
    pixels: uniform(100.0),
    rotation: uniform(0.0),
    rig,
    // Elevation cells turned, kept under one period so a loop ends on its start value
    scroll: uniform(0.0),
    hashSeed: uniform(1, 'uint'),
    roughness: uniform(0.5),
    // Radians
    sway: uniform(0.0),
    // Elevation swing, whatever the octave count
    swing: uniform(0.6),
    lightBorder1: uniform(0.42),
    lightBorder2: uniform(0.62),
    // Elevation where the seabed ends and the terraces start
    coast: uniform(0.1),
    stepHeight: uniform(0.06),
    // The old shorelines count up and down from it
    waterline: uniform(-0.1),
    ringHeight: uniform(0.04),
    // Shorelines above the waterline
    ringCount: uniform(2.0),
    // 0 calm to 1 wind-carved ridges
    wind: uniform(0.0),
    // Per elevation cell; a whole number keeps them on the loop
    polygons: uniform(4.0),
    // BONE_DRY at Cover 0 → 0 at Cover 1
    dryness: uniform(0.65),
    // 0 when the layer is hidden, so the cracks run on under it
    terracesShown: uniform(1.0),
    brineShown: uniform(1.0),
})
export type PlayaUniforms = ReturnType<typeof createPlayaUniforms>

/* Two values 0–1 per cell, in integer math so every backend agrees. Cells are at most one period out, so one step wraps them.
   Not mod(): it can round the wrong way, and integer division is slow on Apple GPUs. */
export const hashCell = Fn(([cell, period, salt]: [NV2, NV2, NU]) => {
    const at = cell.add(period.mul(step(cell, vec2(-0.5)))).sub(period.mul(step(period.sub(0.5), cell))).toVar()
    const h = uint(at.x).mul(uint(0x9E3779B1)).bitXor(uint(at.y).mul(uint(0x85EBCA77)))
        .bitXor(salt.mul(uint(0xC2B2AE3D))).toVar()
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2C1B3C6D)))
    h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297A2D39)))
    h.assign(h.bitXor(h.shiftRight(uint(15))))
    return vec2(float(h.shiftRight(uint(16))), float(h.bitAnd(uint(0xFFFF)))).div(65536)
}).setLayout({
    name: 'playaHash', type: 'vec2',
    inputs: [{ name: 'cell', type: 'vec2' }, { name: 'period', type: 'vec2' }, { name: 'salt', type: 'uint' }],
})

const corners = (at: NV2, period: NV2, salt: NU) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const corner = (x: number, y: number): NV2 => hashCell(cell.add(vec2(x, y)), period, salt).toVar()
    const a = corner(0, 0)
    const right = corner(1, 0).sub(a).toVar()
    const down = corner(0, 1).sub(a).toVar()
    const twist = corner(1, 1).sub(a).sub(right).sub(down).toVar()
    const ease = f.mul(f).mul(float(3.0).sub(f.mul(2.0))).toVar()
    const value = a.add(right.mul(ease.x)).add(down.mul(ease.y)).add(twist.mul(ease.x).mul(ease.y)).toVar()
    return { f, right, down, twist, ease, value }
}

/* Two unrelated value noises, 0–1, wrapping at `period` */
export const plainNoises = (at: NV2, period: NV2, salt: NU): NV2 => corners(at, period, salt).value

/* The same noises, each as (value, slope x, slope y). */
const slopedNoises = (at: NV2, period: NV2, salt: NU): { first: NV3, second: NV3 } => {
    const { f, right, down, twist, ease, value } = corners(at, period, salt)
    const slope = f.mul(float(1.0).sub(f)).mul(6.0).toVar()
    const slopeX = right.add(twist.mul(ease.y)).mul(slope.x).toVar()
    const slopeY = down.add(twist.mul(ease.x)).mul(slope.y).toVar()
    return { first: vec3(value.x, slopeX.x, slopeY.x), second: vec3(value.y, slopeX.y, slopeY.y) }
}

/* Screen slopes are per art pixel */
const openPlaya = (v: LayerValues, u: PlayaUniforms, raw: NV2, uv: NV2, flat: NV2) => {
    const size = layerSize(v, 5.0)
    const light = createLighting(uv, raw, u.pixels, u.rig, 'seam')
    const c = cos(u.rotation)
    const s = sin(u.rotation)
    const turned = vec2(flat.x.mul(c).sub(flat.y.mul(s)), flat.x.mul(s).add(flat.y.mul(c))).toVar()
    const z = sqrt(max(float(1.0).sub(dot(flat, flat)), 0.0001)).toVar()
    const bulge = float(1.0).div(z.add(1.0)).toVar()

    const period = vec2(2.0, 1.0).mul(floor(size.add(0.5))).max(2.0).toVar()
    const { tip } = v
    // Elevation units at a disc point, before the scroll
    const tippedAt = (point: NV2): NV2 => tipMap(vec2(point.x.mul(c).sub(point.y.mul(s)), point.x.mul(s).add(point.y.mul(c))).mul(0.5).add(0.5), tip!).mul(size)
    // The hash wraps only one period out, and the tipped far limb reaches several
    const at = (tip ? mod(tippedAt(flat).add(vec2(u.scroll, 0.0)), period) : turned.mul(bulge).mul(0.5).add(0.5).mul(size).add(vec2(u.scroll, 0.0))).toVar()

    // Tipped, the map's slopes per art pixel come from half a pixel either way (flat spans 2 across the disc)
    const half = float(1.0).div(u.pixels)
    const across = tip ? tippedAt(flat.add(vec2(half, 0.0))).sub(tippedAt(flat.sub(vec2(half, 0.0)))).toVar() : null
    const down = tip ? tippedAt(flat.add(vec2(0.0, half))).sub(tippedAt(flat.sub(vec2(0.0, half)))).toVar() : null
    const toScreen = (slope: NV2): NV2 => {
        if (across && down) return vec2(dot(slope, across), dot(slope, down)).toVar()
        const bent = slope.add(turned.mul(dot(turned, slope)).mul(bulge).div(max(z, 0.05))).mul(bulge).mul(size).div(u.pixels).toVar()
        return vec2(bent.x.mul(c).add(bent.y.mul(s)), bent.y.mul(c).sub(bent.x.mul(s))).toVar()
    }
    // At the disc's center
    const cellPixels = u.pixels.mul(2.0).div(size).toVar()

    const mixOctaves = (add: (scale: NF, weight: NF, salt: NU) => void): NF => {
        const amplitude = float(1.0).toVar()
        const scale = float(1.0).toVar()
        const power = float(0.0).toVar()
        Loop(layerOctaves(v, 3), ({ i }) => {
            // Octaves under 2 art pixels a cell fade out
            const weight = amplitude.mul(clamp(cellPixels.div(scale).sub(1.0), 0.0, 1.0)).toVar()
            add(scale, weight, u.hashSeed.add(uint(i)))
            power.addAssign(weight.mul(weight))
            amplitude.mulAssign(u.roughness)
            scale.mulAssign(2.0)
        })
        // Rounded: the last bit of a square root differs between GPUs
        return floor(u.swing.div(sqrt(max(power, 0.0001))).mul(4096.0).add(0.5)).div(4096.0).toVar()
    }

    // Breaks up value noise's boxy basins; a whole number of waves fits the period
    const sway = () => {
        const waves = max(floor(period.div(WAVE_CELLS).add(0.5)), 1.0).mul(2 * Math.PI).div(period).toVar()
        const x = at.y.mul(waves.y).add(u.sway).toVar()
        const y = at.x.mul(waves.x).add(u.sway.mul(1.7)).toVar()
        return { waves, x, y, bent: at.add(vec2(sin(x), sin(y)).mul(WAVE_REACH)).toVar() }
    }

    const surface = (height: NF, chemistry: NF) => {
        const d = light.distance.sub(height.mul(0.18)).toVar()
        return { height, chemistry, shaded: d.greaterThan(u.lightBorder1).toVar(), dark: d.greaterThan(u.lightBorder2).toVar() }
    }

    /* Elevation around 0, and chemistry, whose sign splits the two brines */
    const readHeight = () => {
        const { bent } = sway()
        const sum = vec2(0.0).toVar()
        const gain = mixOctaves((scale, weight, salt) => {
            sum.addAssign(plainNoises(bent.mul(scale), period.mul(scale), salt).sub(0.5).mul(weight))
        })
        const height = sum.x.mul(gain).toVar()
        const chemistry = sum.y.mul(gain).toVar()
        const bar = clamp(float(1.0).sub(abs(chemistry).div(BAR_WIDTH)), 0.0, 1.0)
        height.addAssign(max(float(BAR_TOP).sub(height), 0.0).mul(bar))
        return surface(height, chemistry)
    }

    /* The same, with the screen slope and its run: the elevation one art pixel covers */
    const readRelief = () => {
        const { waves, x, y, bent } = sway()
        const land = vec3(0.0).toVar()
        const brine = vec3(0.0).toVar()
        const gain = mixOctaves((scale, weight, salt) => {
            const { first, second } = slopedNoises(bent.mul(scale), period.mul(scale), salt)
            const weights = vec3(1.0, scale, scale).mul(weight).toVar()
            land.addAssign(first.sub(vec3(0.5, 0.0, 0.0)).mul(weights))
            brine.addAssign(second.sub(vec3(0.5, 0.0, 0.0)).mul(weights))
        })
        const shear = vec2(cos(x).mul(waves.y), cos(y).mul(waves.x)).mul(WAVE_REACH).toVar()
        const straighten = (n: NV3): NV3 => vec3(n.x, n.y.add(n.z.mul(shear.y)), n.z.add(n.y.mul(shear.x)))
        land.assign(straighten(land).mul(gain))
        brine.assign(straighten(brine).mul(gain))

        // Salt bar where two brines would meet in one pool; mirrors readHeight
        const sunk = float(BAR_TOP).sub(land.x).toVar()
        const bar = float(1.0).sub(abs(brine.x).div(BAR_WIDTH)).toVar()
        If(sunk.greaterThan(0.0).and(bar.greaterThan(0.0)), () => {
            const rise = brine.yz.mul(sign(brine.x)).mul(-1 / BAR_WIDTH)
            land.assign(vec3(land.x.add(sunk.mul(bar)), land.yz.mul(float(1.0).sub(bar)).add(rise.mul(sunk))))
        })
        const slope = toScreen(land.yz)
        return { ...surface(land.x, brine.x), slope, run: max(max(abs(slope.x), abs(slope.y)), 0.00001).toVar() }
    }

    return { uv, light, at, period, cellPixels, toScreen, readHeight, readRelief }
}
export type Playa = ReturnType<typeof openPlaya>

const probeHash = (column: number, row: number, cells: number, salt: number): number => {
    const wrap = (value: number, period: number): number => value - Math.floor(value / period) * period
    let h = Math.imul(wrap(column, 2 * cells), 0x9E3779B1) ^ Math.imul(wrap(row, cells), 0x85EBCA77) ^ Math.imul(salt, 0xC2B2AE3D)
    h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D)
    h = Math.imul(h ^ h >>> 12, 0x297A2D39)
    return ((h ^ h >>> 15) >>> 16) / 65536
}

/* readHeight on the CPU, before the gain and without the salt bars. `size` is whole. */
export const probeElevation = (x: number, y: number, size: number, hashSeed: number, sway: number, weights: readonly number[]): number => {
    const wave = (period: number): number => Math.max(Math.round(period / WAVE_CELLS), 1) * 2 * Math.PI / period
    const ease = (f: number): number => f * f * (3 - 2 * f)
    const bentX = x + Math.sin(y * wave(size) + sway) * WAVE_REACH
    const bentY = y + Math.sin(x * wave(2 * size) + sway * 1.7) * WAVE_REACH
    return weights.reduce((sum, weight, octave) => {
        const scale = 2 ** octave
        const [column, row] = [Math.floor(bentX * scale), Math.floor(bentY * scale)]
        const [u, v] = [ease(bentX * scale - column), ease(bentY * scale - row)]
        const at = (right: number, down: number): number => probeHash(column + right, row + down, size * scale, hashSeed + octave)
        const value = (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v
        return sum + (value - 0.5) * weight
    }, 0)
}

export const createPlayaMesh = (v: LayerValues, u: PlayaUniforms, paint: (playa: Playa) => NV4): Mesh => {
    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const flat = uv.mul(2.0).sub(1.0).toVar()
        const out = vec4(0.0).toVar()
        If(dot(flat, flat).lessThan(0.99996), () => { out.assign(paint(openPlaya(v, u, raw, uv, flat))) })
        return out
    })
    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return new Mesh(new PlaneGeometry(1, 1), material)
}

export const brineHeight = (u: PlayaUniforms): NF => mix(float(brineLevel(0)), brineLevel(1), u.dryness)

// Share of ringHeight one shoreline takes
export const RING_WIDTH = 0.26

/* Salt the brine wets or has wet: up to the highest old shoreline, and always a strip around the pools */
export const highWater = (u: PlayaUniforms): NF =>
    max(u.waterline.add(u.ringHeight.mul(u.ringCount.sub(1.0).add(RING_WIDTH))), brineHeight(u).add(0.03))

/* Nearest salt-polygon border, count per elevation cell: distance in polygon widths, screen run, and a value both sides share */
export const readPolygons = ({ at, period, toScreen }: Playa, count: NF, salt: NU) => {
    const spot = at.mul(count).toVar()
    const wrap = period.mul(count).toVar()
    const cell = floor(spot).toVar()
    const f = spot.sub(cell).toVar()
    const near = vec4(0.0, 0.0, 9.0, 0.0).toVar()
    const next = vec4(0.0, 0.0, 9.0, 0.0).toVar()
    Loop(9, ({ i }) => {
        const index = float(i).toVar()
        const row = floor(index.div(3.0).add(0.01)).toVar()
        const offset = vec2(index.sub(row.mul(3.0)), row).sub(1.0).toVar()
        const h = hashCell(cell.add(offset), wrap, salt).toVar()
        const to = offset.add(h.mul(0.64)).add(0.18).sub(f).toVar()
        const point = vec4(to, dot(to, to), fract(h.x.mul(7.0).add(h.y.mul(13.0)))).toVar()
        If(point.z.lessThan(near.z), () => {
            next.assign(near)
            near.assign(point)
        }).ElseIf(point.z.lessThan(next.z), () => { next.assign(point) })
    })
    const across = next.xy.sub(near.xy).normalize().toVar()
    const slope = toScreen(across.mul(count))
    return {
        distance: dot(near.xy.add(next.xy).mul(0.5), across).toVar(),
        run: max(max(abs(slope.x), abs(slope.y)), 0.00001).toVar(),
        shared: fract(near.w.add(next.w)).toVar(),
    }
}
