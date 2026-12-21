import { createRng, deriveSeed, type Rng } from '../../rng'
import { easeRockNoise } from './noise'

/* Only integer math, the four operations, and Math.sqrt: browsers round those alike, unlike Math.sin, Math.pow, Math.hypot, and **. */

// Lengths are quad units: the frame is 1 wide and the rock turns inside a sphere of radius 0.5

const KINDS = ['lump', 'potato', 'twin', 'boulder', 'cratered'] as const
export type RockKind = typeof KINDS[number]

export interface RockSpec {
    seed: number
    // Size of bumps and craters, not of the rock
    scale: number
    // Extra octaves
    detail: number
    // Multiplier on the seed's crater count; above 1 they may overlap
    craters?: number
}

type Vec3 = readonly [number, number, number]
type Crater = readonly [number, number, number, number]

// rock space = (noise space - center) × zoom
interface Placed {
    size: number
    octaves: number
    hashSeed: number
    offset: Vec3
    zoom: number
    center: Vec3
}

export interface Rock extends Placed {
    kind: RockKind
    // Noise depth relative to the plain body
    amplitude: number
    // Max dig into the plain body, so a long one keeps a thick middle; null is no limit
    dig: number | null
    // Rows map noise space to the body's axes
    frame: readonly [Vec3, Vec3, Vec3]
    // Ellipsoids: center on the first axis, then three radii
    lobes: readonly (readonly [number, number, number, number])[]
    // Flat faces: a unit normal in the body's axes and its distance out
    facets: readonly (readonly [number, number, number, number])[]
    // x, y, z, radius in rock space
    craters: readonly Crater[]
    axis: Vec3
}

// Rock reach on screen
export const FILL = 0.485
// Rock reach inside the sampled cube, per the coarse grid
export const GRID_FILL = 0.42
// Noise push-out, in noise space
const NOISE_REACH = 0.09
const COARSE_GRID = 48
const MAX_OCTAVES = 6
// Field units per quad unit, near the field's slope at the surface
const SLOPE = 1.6

const latticeHash = (x: number, y: number, z: number, seed: number): number => {
    let h = Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0x85EBCA77) ^ Math.imul(z, 0xC2B2AE3D) ^ seed
    h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D)
    h = Math.imul(h ^ h >>> 12, 0x297A2D39)
    return ((h ^ h >>> 15) >>> 8) / 16777216
}
const OCTAVE_SALT = 0x27D4EB2F

const unit = (rng: Rng): Vec3 => {
    for (;;) {
        const [x, y, z] = [rng.next() * 2 - 1, rng.next() * 2 - 1, rng.next() * 2 - 1]
        const square = x * x + y * y + z * z
        if (square > 1 || square < 0.01) continue
        const length = Math.sqrt(square)
        return [x / length, y / length, z / length]
    }
}

const cross = (a: Vec3, b: Vec3): Vec3 =>
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

const randomFrame = (rng: Rng): readonly [Vec3, Vec3, Vec3] => {
    const first = unit(rng)
    for (;;) {
        const [x, y, z] = cross(first, unit(rng))
        const length = Math.sqrt(x * x + y * y + z * z)
        if (length < 0.1) continue
        const second: Vec3 = [x / length, y / length, z / length]
        return [first, second, cross(first, second)]
    }
}

const sampleNoise = (rock: Placed, n: number, lo: number, step: number): Float32Array => {
    const out = new Float32Array(n * n * n)
    const coord = (axis: number, i: number): number => (lo + i * step) / rock.zoom + rock.center[axis]
    for (let octave = 0; octave < rock.octaves; octave += 1) {
        const frequency = rock.size * (1 << octave)
        const amplitude = 0.5 / (1 << octave)
        // Cells under two points wide can't be sampled, so only their average goes in
        if (frequency * step / rock.zoom > 0.5) {
            for (let i = 0; i < out.length; i += 1) out[i] += amplitude / 2
            continue
        }
        const seed = rock.hashSeed + Math.imul(octave, OCTAVE_SALT) | 0
        const axes = [0, 1, 2].map((axis) => {
            const cell = new Int32Array(n)
            const weight = new Float32Array(n)
            for (let i = 0; i < n; i += 1) {
                const at = (coord(axis, i) + rock.offset[axis]) * frequency
                cell[i] = Math.floor(at)
                const f = at - cell[i]
                weight[i] = easeRockNoise(f)
            }
            const first = cell[0]
            for (let i = 0; i < n; i += 1) cell[i] -= first
            return { cell, weight, first, count: cell[n - 1] + 2 }
        })
        const [ax, ay, az] = axes
        const lattice = new Float32Array(ax.count * ay.count * az.count)
        for (let z = 0, at = 0; z < az.count; z += 1) {
            for (let y = 0; y < ay.count; y += 1) {
                for (let x = 0; x < ax.count; x += 1, at += 1) {
                    lattice[at] = latticeHash(x + ax.first, y + ay.first, z + az.first, seed) * amplitude
                }
            }
        }
        const row = new Float32Array(ax.count)
        for (let z = 0, at = 0; z < n; z += 1) {
            const wz = az.weight[z]
            for (let y = 0; y < n; y += 1) {
                const wy = ay.weight[y]
                const base = (az.cell[z] * ay.count + ay.cell[y]) * ax.count
                const up = ay.count * ax.count
                for (let x = 0; x < ax.count; x += 1) {
                    const i = base + x
                    const a = lattice[i] + (lattice[i + ax.count] - lattice[i]) * wy
                    const b = lattice[i + up] + (lattice[i + up + ax.count] - lattice[i + up]) * wy
                    row[x] = a + (b - a) * wz
                }
                for (let x = 0; x < n; x += 1, at += 1) {
                    const c = ax.cell[x]
                    out[at] += row[c] + (row[c + 1] - row[c]) * ax.weight[x]
                }
            }
        }
    }
    return out
}

const join = (a: number, b: number, k: number): number => {
    const h = Math.max(0, 1 - Math.abs(a - b) / k)
    return Math.max(a, b) + h * h * k / 4
}

const FILLET = 0.07
const BEVEL = 0.03

const bodyDepth = (rock: Rock, x: number, y: number, z: number): number => {
    const [u, v, w] = rock.frame
    const a = x * u[0] + y * u[1] + z * u[2]
    const b = x * v[0] + y * v[1] + z * v[2]
    const c = x * w[0] + y * w[1] + z * w[2]
    let depth = -1
    for (let i = 0; i < rock.lobes.length; i += 1) {
        const lobe = rock.lobes[i]
        const [p, q, r] = [(a - lobe[0]) / lobe[1], b / lobe[2], c / lobe[3]]
        const near = Math.sqrt(p * p + q * q + r * r)
        const [s, t, o] = [p / lobe[1], q / lobe[2], r / lobe[3]]
        const steep = Math.sqrt(s * s + t * t + o * o)
        const inside = steep > 1e-6 ? near * (1 - near) / steep : Math.min(lobe[1], lobe[2], lobe[3])
        depth = i ? join(depth, inside, FILLET) : inside
    }
    for (let i = 0; i < rock.facets.length; i += 1) {
        const f = rock.facets[i]
        depth = -join(-depth, a * f[0] + b * f[1] + c * f[2] - f[3], BEVEL)
    }
    return depth
}

/* Before craters and wear */
const sampleRock = (rock: Rock, n: number): Float32Array => {
    const step = 1 / (n - 1)
    const field = sampleNoise(rock, n, -0.5, step)
    // Subtracting the noise's average keeps the body's size steady across Detail
    const average = 0.5 - 0.5 / (1 << rock.octaves)
    // The body is smooth, so a half grid holds it
    const m = n >> 1
    const at = (i: number, axis: number): number => ((i * 2 + 1) * step - 0.5) / rock.zoom + rock.center[axis]
    const coarse = new Float32Array(m * m * m)
    for (let z = 0, i = 0; z < m; z += 1) {
        for (let y = 0; y < m; y += 1) {
            for (let x = 0; x < m; x += 1, i += 1) coarse[i] = bodyDepth(rock, at(x, 0), at(y, 1), at(z, 2))
        }
    }
    const body = refine(coarse, m, n)
    const { amplitude, dig } = rock
    for (let i = 0; i < field.length; i += 1) {
        const bump = (field[i] - average) * amplitude
        field[i] = body[i] + (dig !== null && bump < 0 ? bump * dig / (dig - bump) : bump)
    }
    return field
}

/* Keeps one solid piece and fills sealed pockets, so the surface is one skin. Returns the solid point count. */
const makeWhole = (field: Float32Array, n: number): number => {
    const steps = Int32Array.of(-1, 1, -n, n, -n * n, n * n)
    const label = new Int32Array(field.length)
    const stack = new Int32Array(field.length)
    let best = 0
    let most = 0
    let id = 0
    for (let start = 0; start < field.length; start += 1) {
        if (field[start] <= 0 || label[start]) continue
        id += 1
        let top = 0
        let count = 0
        stack[top++] = start
        label[start] = id
        while (top) {
            const at = stack[--top]
            count += 1
            // The rock never touches the cube's faces, so neighbors stay in range
            for (let side = 0; side < 6; side += 1) {
                const next = at + steps[side]
                if (field[next] > 0 && !label[next]) { label[next] = id; stack[top++] = next }
            }
        }
        if (count > most) { most = count; best = id }
    }
    for (let at = 0; at < field.length; at += 1) if (label[at] && label[at] !== best) field[at] = -0.02

    // Open space is whatever a corner reaches; -1 marks it, and a marked shell keeps neighbors in range.
    const last = n - 1
    for (let z = 0, at = 0; z < n; z += 1) {
        for (let y = 0; y < n; y += 1) {
            const shell = z === 0 || z === last || y === 0 || y === last
            for (let x = 0; x < n; x += 1, at += 1) if (shell || x === 0 || x === last) label[at] = -1
        }
    }
    let top = 0
    stack[top++] = n * n + n + 1
    label[n * n + n + 1] = -1
    while (top) {
        const at = stack[--top]
        for (let side = 0; side < 6; side += 1) {
            const next = at + steps[side]
            if (field[next] <= 0 && label[next] !== -1) { label[next] = -1; stack[top++] = next }
        }
    }
    for (let at = 0; at < field.length; at += 1) {
        if (field[at] <= 0 && label[at] !== -1) { field[at] = 0.02; most += 1 }
    }
    return most
}

// Neighbors a forward pass has visited, with their 3-4-5 chamfer distances in cells
const chamferSteps = (m: number): [number, number][] => {
    const steps: [number, number][] = []
    for (let z = -1; z <= 0; z += 1) {
        for (let y = -1; y <= 1; y += 1) {
            for (let x = -1; x <= 1; x += 1) {
                const at = (z * m + y) * m + x
                if (at < 0) steps.push([at, [0, 3, 4, 5][Math.abs(x) + Math.abs(y) + Math.abs(z)] / 3])
            }
        }
    }
    return steps
}

/* Turns zeros into distance-to-zero in cells; the outer shell is untouched. */
const spreadDistance = (data: Float32Array, m: number): void => {
    const steps = chamferSteps(m)
    for (const sign of [1, -1]) {
        for (let z = 1; z < m - 1; z += 1) {
            for (let y = 1; y < m - 1; y += 1) {
                for (let x = 1; x < m - 1; x += 1) {
                    const forward = (z * m + y) * m + x
                    const at = sign > 0 ? forward : data.length - 1 - forward
                    let nearest = data[at]
                    for (let i = 0; i < steps.length; i += 1) {
                        const next = data[at + steps[i][0] * sign] + steps[i][1]
                        if (next < nearest) nearest = next
                    }
                    data[at] = nearest
                }
            }
        }
    }
}

// Half the thinnest neck or spike, about 2 px across at Pixels 32
const THINNEST = 0.035

const trimThin = (field: Float32Array, n: number): void => {
    const m = n >> 1
    const cell = 2 / (n - 1)
    const depth = new Float32Array(m * m * m)
    for (let z = 0, at = 0; z < m; z += 1) {
        for (let y = 0; y < m; y += 1) {
            for (let x = 0; x < m; x += 1, at += 1) depth[at] = field[((z * 2 + 1) * n + y * 2 + 1) * n + x * 2 + 1] > 0 ? 1e3 : 0
        }
    }
    spreadDistance(depth, m)
    const core = depth.map((cells) => cells * cell - THINNEST)
    if (!makeWhole(core, m)) return
    const away = core.map((value) => (value > 0 ? 0 : 1e3))
    spreadDistance(away, m)
    const keep = refine(away.map((cells) => Math.min(0.2, THINNEST + cell * 1.2 - Math.min(cells, 1e3) * cell) * SLOPE), m, n)
    for (let at = 0; at < field.length; at += 1) if (keep[at] < field[at]) field[at] = keep[at]
}

const COUNTS: Record<RockKind, readonly [number, number]> =
    { lump: [5, 11], potato: [5, 10], twin: [4, 9], boulder: [2, 6], cratered: [20, 32] }

const placeCraters = (rock: Rock, rng: Rng, scale: number, times: number): Crater[] => {
    const n = COARSE_GRID
    const step = 1 / (n - 1)
    const field = sampleRock(rock, n)
    makeWhole(field, n)
    const at = (x: number, y: number, z: number): number => {
        const [i, j, k] = [Math.round((x + 0.5) / step), Math.round((y + 0.5) / step), Math.round((z + 0.5) / step)]
        return i < 0 || j < 0 || k < 0 || i >= n || j >= n || k >= n ? -1 : field[(k * n + j) * n + i]
    }
    const craters: Crater[] = []
    const [fewest, limit] = COUNTS[rock.kind]
    const spread = Math.sqrt(scale)
    const wanted = Math.round((fewest + rng.next() * (limit - fewest)) / spread * times)
    const crowding = (rock.kind === 'cratered' ? 0.55 : 0.8) / Math.max(1, Math.sqrt(times))
    const [along] = rock.frame
    for (let attempt = 0; attempt < wanted * 12 && craters.length < wanted; attempt += 1) {
        const [x, y, z] = unit(rng)
        const pick = rng.next()
        // Craters around a twin's neck would saw it through
        if (rock.kind === 'twin' && Math.abs(x * along[0] + y * along[1] + z * along[2]) < 0.4) continue
        let surface = 0.5
        while (surface > 0 && at(x * surface, y * surface, z * surface) <= 0) surface -= step / 2
        if (surface <= 0.04) continue
        let inner = surface
        while (inner > -0.5 && at(x * inner, y * inner, z * inner) > 0) inner -= step
        const radius = Math.min((0.035 + 0.095 * pick * pick) * spread, (surface - inner) * 0.45)
        if (radius < 0.026) continue
        // Centering the sphere above the surface makes a shallow bowl
        const lift = surface + radius * 0.55
        const reach = radius * 1.15
        const crowded = craters.some((c) => {
            const [dx, dy, dz, apart] = [c[0] - x * lift, c[1] - y * lift, c[2] - z * lift, (c[3] + reach) * crowding]
            return dx * dx + dy * dy + dz * dz < apart * apart
        })
        if (!crowded) craters.push([x * lift, y * lift, z * lift, reach])
    }
    return craters
}

const createBody = (kind: RockKind, rng: Rng): Pick<Rock, 'lobes' | 'facets' | 'amplitude' | 'dig' | 'size'> => {
    const range = (from: number, to: number): number => from + (to - from) * rng.next()
    switch (kind) {
        case 'lump': return {
            lobes: [[0, 0.31, range(0.25, 0.31), range(0.21, 0.28)]], facets: [], amplitude: range(0.55, 0.85), dig: null, size: range(2.2, 3.2),
        }
        case 'potato': return {
            lobes: [[0, 0.4, range(0.23, 0.29), range(0.2, 0.25)]], facets: [], amplitude: range(0.4, 0.55), dig: 0.1, size: range(2.4, 3.4),
        }
        case 'twin': {
            const [big, small] = [range(0.22, 0.26), range(0.2, 0.24)]
            const apart = (big * 1.12 + small * 1.1) * range(0.6, 0.72)
            return {
                lobes: [[-apart / 2, big * 1.12, big, big * range(0.85, 1)], [apart / 2, small * 1.1, small, small * range(0.85, 1)]],
                facets: [], amplitude: range(0.4, 0.55), dig: 0.07, size: range(3, 4.5),
            }
        }
        case 'boulder': return {
            lobes: [[0, 0.36, range(0.29, 0.35), range(0.26, 0.33)]],
            facets: Array.from({ length: 8 + Math.floor(rng.next() * 6) }, () => [...unit(rng), range(0.19, 0.28)] as const),
            amplitude: range(0.4, 0.6), dig: null, size: range(3, 5),
        }
        case 'cratered': return {
            lobes: [[0, 0.31, range(0.27, 0.31), range(0.25, 0.3)]], facets: [], amplitude: range(0.4, 0.6), dig: null, size: range(2, 3),
        }
    }
}

export const createRock = ({ seed, scale, detail, craters = 1 }: RockSpec): Rock => {
    const rng = createRng(deriveSeed(seed, 5))
    const kind = KINDS[Math.floor(rng.next() * KINDS.length)]
    const axis = unit(rng)
    const frame = randomFrame(rng)
    const body = createBody(kind, rng)
    const octaves = Math.max(1, Math.min(MAX_OCTAVES, (kind === 'boulder' ? 4 : 3) + detail))
    const loose: Rock = {
        ...body, kind, axis, frame, octaves,
        size: body.size / scale,
        hashSeed: deriveSeed(seed, 11),
        offset: [8 + rng.next() * 4, 8 + rng.next() * 4, 8 + rng.next() * 4],
        zoom: GRID_FILL / (NOISE_REACH + Math.max(...body.lobes.map(([x, reach]) => Math.abs(x) + reach))), center: [0, 0, 0], craters: [],
    }
    return centered({ ...loose, craters: placeCraters(loose, createRng(deriveSeed(seed, 7)), scale, craters) })
}

const centered = (rock: Rock): Rock => {
    const n = COARSE_GRID
    const step = 1 / (n - 1)
    const field = bakeField(rock, n)
    const sum = [0, 0, 0]
    const visit = (use: (x: number, y: number, z: number) => void): void => {
        for (let z = 0, at = 0; z < n; z += 1) {
            for (let y = 0; y < n; y += 1) {
                for (let x = 0; x < n; x += 1, at += 1) if (field[at] > 0) use(x * step - 0.5, y * step - 0.5, z * step - 0.5)
            }
        }
    }
    let count = 0
    visit((x, y, z) => { sum[0] += x; sum[1] += y; sum[2] += z; count += 1 })
    const [x, y, z] = [sum[0] / count, sum[1] / count, sum[2] / count]
    let furthest = 0
    visit((px, py, pz) => { furthest = Math.max(furthest, (px - x) * (px - x) + (py - y) * (py - y) + (pz - z) * (pz - z)) })
    return resize({
        ...rock,
        center: [rock.center[0] + x / rock.zoom, rock.center[1] + y / rock.zoom, rock.center[2] + z / rock.zoom],
        craters: rock.craters.map((c) => [c[0] - x, c[1] - y, c[2] - z, c[3]] as const),
    }, GRID_FILL / (Math.sqrt(furthest) + step * 0.5))
}

export const resize = (rock: Rock, by: number): Rock => ({
    ...rock,
    zoom: rock.zoom * by,
    craters: rock.craters.map(([x, y, z, radius]) => [x * by, y * by, z * by, radius * by] as const),
})

/* Half grid to full (point i → 2i + 1) with quadratic B-spline weights; linear blending creases the surface. */
const refine = (data: Float32Array, m: number, n: number): Float32Array => {
    let from = data
    // x, then y, then z, each m → n: `inner` values sit together, `outer` blocks repeat
    for (const [inner, outer] of [[1, m * m], [n, m], [n * n, 1]]) {
        const to = new Float32Array(inner * n * outer)
        for (let block = 0, at = 0; block < outer; block += 1) {
            for (let i = 0; i < n; i += 1) {
                const j = Math.min(m - 1, Math.max(0, (i - 1) >> 1))
                const here = (block * m + j) * inner
                const next = j < m - 1 ? here + inner : here
                const before = j > 0 ? here - inner : here
                if (i & 1) {
                    for (let k = 0; k < inner; k += 1, at += 1) to[at] = from[here + k] * 0.75 + (from[before + k] + from[next + k]) * 0.125
                } else {
                    for (let k = 0; k < inner; k += 1, at += 1) to[at] = (from[here + k] + from[next + k]) * 0.5
                }
            }
        }
        from = to
    }
    return from
}

export const CAVITY_RADIUS = 0.055

const clampIndex = (i: number, n: number): number => (i < 0 ? 0 : i >= n ? n - 1 : i)

/* Rock share around each point, 0–1 (over 0.5 at the surface is a hollow); `radius` counts half-grid cells. */
export const bakeCavity = (field: Float32Array, n: number, radius: number, step: number): Float32Array => {
    const m = n >> 1
    const data = new Float32Array(m * m * m)
    const soften = 0.3 / step
    for (let z = 0, at = 0; z < m; z += 1) {
        for (let y = 0; y < m; y += 1) {
            for (let x = 0; x < m; x += 1, at += 1) {
                const value = field[((z * 2 + 1) * n + y * 2 + 1) * n + x * 2 + 1] * soften + 0.5
                data[at] = value < 0 ? 0 : value > 1 ? 1 : value
            }
        }
    }
    const r = Math.max(1, Math.round(radius))
    const line = new Float32Array(m)
    for (let pass = 0; pass < 2; pass += 1) {
        for (const stride of [1, m, m * m]) {
            for (let a = 0; a < m; a += 1) {
                for (let b = 0; b < m; b += 1) {
                    const start = stride === 1 ? (a * m + b) * m : stride === m ? a * m * m + b : a * m + b
                    let sum = 0
                    for (let i = 0; i < m; i += 1) line[i] = data[start + i * stride]
                    for (let i = -r; i <= r; i += 1) sum += line[clampIndex(i, m)]
                    for (let i = 0; i < m; i += 1) {
                        data[start + i * stride] = sum / (2 * r + 1)
                        sum += line[clampIndex(i + r + 1, m)] - line[clampIndex(i - r, m)]
                    }
                }
            }
        }
    }
    return refine(data, m, n)
}

/* Trilinear; x, y, z in grid points */
export const sample = (data: Float32Array, n: number, x: number, y: number, z: number): number => {
    const limit = n - 1.001
    x = x < 0 ? 0 : x > limit ? limit : x
    y = y < 0 ? 0 : y > limit ? limit : y
    z = z < 0 ? 0 : z > limit ? limit : z
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
    const u = x - i, v = y - j, w = z - k
    const at = (k * n + j) * n + i
    const up = at + n * n
    const a = data[at] + (data[at + 1] - data[at]) * u
    const b = data[at + n] + (data[at + n + 1] - data[at + n]) * u
    const c = data[up] + (data[up + 1] - data[up]) * u
    const d = data[up + n] + (data[up + n + 1] - data[up + n]) * u
    const near = a + (b - a) * v
    return near + (c + (d - c) * v - near) * w
}

// Edges wear where the solid share is under THIN, at rate WEAR
const THIN = 0.32
const WEAR = 1.5
const WEAR_RADIUS = 0.055

const wearEdges = (field: Float32Array, n: number): void => {
    const solid = bakeCavity(field, n, WEAR_RADIUS * n / 2, 1 / n)
    for (let at = 0; at < field.length; at += 1) {
        if (field[at] > -0.1 && solid[at] < THIN) field[at] -= (THIN - solid[at]) * WEAR
    }
}

/* n³ points over the unit cube, positive is solid. */
export const bakeField = (rock: Rock, n: number): Float32Array => {
    const step = 1 / (n - 1)
    const field = sampleRock(rock, n)
    for (const [cx, cy, cz, radius] of rock.craters) {
        const reach = radius * 1.6
        const range = (c: number): [number, number] =>
            [Math.max(0, Math.floor((c - reach + 0.5) / step)), Math.min(n - 1, Math.ceil((c + reach + 0.5) / step))]
        const [x0, x1] = range(cx)
        const [y0, y1] = range(cy)
        const [z0, z1] = range(cz)
        for (let z = z0; z <= z1; z += 1) {
            const dz = z * step - 0.5 - cz
            for (let y = y0; y <= y1; y += 1) {
                const dy = y * step - 0.5 - cy
                for (let x = x0; x <= x1; x += 1) {
                    const at = (z * n + y) * n + x
                    const dx = x * step - 0.5 - cx
                    field[at] = carve(field[at], Math.sqrt(dx * dx + dy * dy + dz * dz) / radius - 1, radius)
                }
            }
        }
    }
    // A sphere just inside the cube caps the field, so no solid point reaches a face
    const edge = 0.5 - 2.5 * step
    for (let z = 0, at = 0; z < n; z += 1) {
        for (let y = 0; y < n; y += 1) {
            const [py, pz] = [y * step - 0.5, z * step - 0.5]
            for (let x = 0; x < n; x += 1, at += 1) {
                const px = x * step - 0.5
                const inside = edge - Math.sqrt(px * px + py * py + pz * pz)
                if (field[at] > inside) field[at] = inside
            }
        }
    }
    wearEdges(field, n)
    trimThin(field, n)
    makeWhole(field, n)
    return field
}

const FILLED = 0.002

/* A face with solid points only on one diagonal would join four quads on an edge; filling its shallower open point leaves two. */
export const fillCrossedFaces = (field: Float32Array, n: number): void => {
    const steps = [1, n, n * n]
    for (let filled = true; filled;) {
        filled = false
        for (let at = 0; at < field.length - n * n - n - 1; at += 1) {
            for (let axis = 0; axis < 3; axis += 1) {
                const right = at + steps[axis]
                const solid = field[at] > 0
                if (field[right] > 0 === solid) continue
                const up = at + steps[(axis + 1) % 3]
                const far = right + up - at
                if (field[up] > 0 === solid || field[far] > 0 !== solid) continue
                const [a, b] = solid ? [right, up] : [at, far]
                field[field[a] >= field[b] ? a : b] = FILLED
                filled = true
            }
        }
        // A fill can seal a pocket, and filling that can cross another face
        if (filled) makeWhole(field, n)
    }
}

const RIM_HEIGHT = 0.12
const RIM_BLEND = 0.2

/* `out` is 0 on the carved sphere and 1 a radius beyond it. */
const carve = (value: number, out: number, radius: number): number => {
    const rim = Math.max(0, 1 - Math.abs(out - 0.18) / 0.3)
    const raised = value + rim * rim * RIM_HEIGHT * radius * SLOPE
    const bowl = out * radius * SLOPE
    const blend = Math.max(0, 1 - Math.abs(raised - bowl) / (radius * RIM_BLEND))
    return Math.min(raised, bowl) - blend * blend * radius * RIM_BLEND / 4
}
