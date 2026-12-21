import { BufferAttribute, BufferGeometry, Data3DTexture, LinearFilter, RGBAFormat, RepeatWrapping } from 'three/webgpu'
import { createRng } from '../../rng'
import { easeRockNoise } from '../rock/noise'
import { SHARD_LENGTH } from './spec'

export const NOISE_SIDE = 32
export const NOISE_CELLS = 8

/* A tiling 3D noise: its slope in x, y, and z, then its height, each 0–1. Every rock reads it at another offset. */
export const bakeRockNoise = (seed: number): Data3DTexture => {
    const { next } = createRng(seed)
    const n = NOISE_SIDE
    const octave = (cells: number): Float32Array => {
        const lattice = Float32Array.from({ length: cells ** 3 }, next)
        const out = new Float32Array(n ** 3)
        for (let z = 0, at = 0; z < n; z += 1) {
            for (let y = 0; y < n; y += 1) {
                for (let x = 0; x < n; x += 1, at += 1) {
                    const p = [x, y, z].map((v) => v / n * cells)
                    const [i, j, k] = p.map(Math.floor)
                    const [u, v, w] = p.map((value) => easeRockNoise(value % 1))
                    const corner = (a: number, b: number, c: number): number =>
                        lattice[((k + c) % cells * cells + (j + b) % cells) * cells + (i + a) % cells]
                    const row = (b: number, c: number): number => corner(0, b, c) + (corner(1, b, c) - corner(0, b, c)) * u
                    const near = row(0, 0) + (row(1, 0) - row(0, 0)) * v
                    out[at] = near + (row(0, 1) + (row(1, 1) - row(0, 1)) * v - near) * w
                }
            }
        }
        return out
    }
    const coarse = octave(NOISE_CELLS)
    const fine = octave(NOISE_CELLS * 2)
    const height = coarse.map((value, i) => value * 0.75 + fine[i] * 0.25)
    const data = new Uint8Array(n ** 3 * 4)
    const wrap = (i: number): number => (i + n) % n
    for (let z = 0, at = 0; z < n; z += 1) {
        for (let y = 0; y < n; y += 1) {
            for (let x = 0; x < n; x += 1, at += 1) {
                const read = (i: number, j: number, k: number): number => height[(wrap(k) * n + wrap(j)) * n + wrap(i)]
                const slopes = [read(x + 1, y, z) - read(x - 1, y, z), read(x, y + 1, z) - read(x, y - 1, z), read(x, y, z + 1) - read(x, y, z - 1)]
                slopes.forEach((slope, i) => { data[at * 4 + i] = Math.round(Math.min(1, Math.max(0, slope * 0.5 / SLOPE_RANGE + 0.5)) * 255) })
                data[at * 4 + 3] = Math.round(height[at] * 255)
            }
        }
    }
    const texture = new Data3DTexture(data, n, n, n)
    texture.format = RGBAFormat
    texture.minFilter = texture.magFilter = LinearFilter
    texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping
    texture.needsUpdate = true
    return texture
}

// Steepest change in height over two texels that the texture's slope can hold
export const SLOPE_RANGE = 0.5
// Noise cells across one unit of the ball's radius
export const CELLS_PER_RADIUS = 1.15

/* An icosahedron with each edge cut into `cuts`, pushed out to a unit ball, with shared corners. */
export const createBall = (cuts: number): BufferGeometry => {
    const g = (1 + Math.sqrt(5)) / 2
    const corners = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]]
    const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
        [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    const positions: number[] = []
    const shards: number[] = []
    const index: number[] = []
    const known = new Map<string, number>()
    const corner = (p: number[]): number => {
        const length = Math.hypot(...p)
        const unit = p.map((v) => v / length)
        const key = unit.map((v) => Math.round(v * 1e5)).join()
        const found = known.get(key)
        if (found !== undefined) return found
        known.set(key, positions.length / 3)
        return positions.push(...unit) / 3 - 1
    }
    const shardCorners = corners.map((p, i) => {
        const size = Math.hypot(...p)
        const taper = i % 3 === 0 ? 0.85 : 1
        return [p[0] * SHARD_LENGTH, p[1] * 0.88, p[2] * 0.84].map((v) => v * taper / size)
    })
    for (const face of faces) {
        const [a, b, c] = face.map((i) => corners[i])
        const [l, m, n] = face.map((i) => shardCorners[i])
        const at = (i: number, j: number): number => {
            const k = cuts - i - j
            const index = corner([0, 1, 2].map((axis) => a[axis] * k + b[axis] * i + c[axis] * j))
            // Keep the subdivided vertices coplanar on each shard face.
            for (let axis = 0; axis < 3; axis += 1) {
                shards[index * 3 + axis] = (l[axis] * k + m[axis] * i + n[axis] * j) / cuts
            }
            return index
        }
        for (let i = 0; i < cuts; i += 1) {
            for (let j = 0; j < cuts - i; j += 1) {
                index.push(at(i, j), at(i + 1, j), at(i, j + 1))
                if (i + j < cuts - 1) index.push(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1))
            }
        }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    geometry.setAttribute('shardPosition', new BufferAttribute(new Float32Array(shards), 3))
    geometry.setIndex(index)
    return geometry
}

/* A detail level: drawn for rocks whose radius on screen is under `below` pixels. */
export interface BallLevel {
    geometry: BufferGeometry
    below: number
}

// Cuts per icosahedron edge, then the radius in pixels that each level serves
const BALL_LEVELS = [[1, 2.5], [2, 9], [3, 20], [6, 60], [10, 160], [14, Infinity]] as const
export const createBallLevels = (): BallLevel[] => BALL_LEVELS.map(([cuts, below]) => ({ geometry: createBall(cuts), below }))
