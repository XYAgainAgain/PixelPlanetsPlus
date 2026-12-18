import type { describe as describeFunction, expect as expectFunction, it as itFunction } from 'vitest'

declare const describe: typeof describeFunction
declare const expect: typeof expectFunction
declare const it: typeof itFunction
import type { RockSpec } from './field'
import { buildRock, type BuiltRock } from './mesh'
import { dragTurn, poseToTurn, roundPose, turnToPose } from './pose'

const DEFAULTS = { scale: 1, detail: 0 }

const inspect = ({ positions, index }: BuiltRock): { pieces: number, badEdges: number } => {
    const count = positions.length / 3
    const parent = Int32Array.from({ length: count }, (_, i) => i)
    const root = (i: number): number => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]]
        return i
    }
    const edges = new Map<number, number>()
    for (let i = 0; i < index.length; i += 3) {
        for (let side = 0; side < 3; side += 1) {
            const [a, b] = [index[i + side], index[i + (side + 1) % 3]]
            parent[root(a)] = root(b)
            // A closed skin crosses every edge once each way
            edges.set(a * count + b, (edges.get(a * count + b) ?? 0) + 1)
        }
    }
    let badEdges = 0
    for (const [key, uses] of edges) {
        if (uses !== 1 || edges.get(key % count * count + Math.floor(key / count)) !== 1) badEdges += 1
    }
    return { pieces: parent.filter((value, i) => value === i).length, badEdges }
}

const checksum = ({ positions, index }: BuiltRock): string => {
    let hash = 0x811C9DC5
    for (const array of [positions, index]) {
        for (const byte of new Uint8Array(array.buffer)) hash = Math.imul(hash ^ byte, 0x01000193)
    }
    return (hash >>> 0).toString(16)
}

describe('3D asteroid', () => {
    const specs: RockSpec[] = [
        ...[0, 1, 3, 6, 47, 999_999, Number.MAX_SAFE_INTEGER].map((seed) => ({ seed, ...DEFAULTS })),
        { seed: 125, scale: 3, detail: 0 },
        { seed: 161, scale: 3, detail: 3 },
        { seed: 1231, scale: 3, detail: -2 },
        { seed: 1231, scale: 0.33, detail: 3 },
        { seed: 8, scale: 0.33, detail: -2 },
    ]
    it.each(specs)('is one closed piece that fits the frame at any angle: %o', { timeout: 30_000 }, (spec) => {
        const rock = buildRock(spec)
        expect(inspect(rock)).toEqual({ pieces: 1, badEdges: 0 })
        expect(rock.reach * rock.fit).toBeCloseTo(0.485, 6)
    })

    it.each([
        [1, '513a3d2f'],
        [3, 'b221f75c'],
        [48_271, '1212247a'],
    ])('keeps the shape of seed %i', { timeout: 30_000 }, (seed, expected) => {
        expect(checksum(buildRock({ seed, ...DEFAULTS }))).toBe(expected)
    })

    it('reads a drag back as the same turn, pole included', () => {
        for (const start of [{ roll: 20, pitch: 40, yaw: 300 }, { roll: 10, pitch: 90, yaw: 50 }, { roll: 0, pitch: 270, yaw: 0 }]) {
            const turn = poseToTurn(start)
            let pose = start
            for (let move = 0; move < 60; move += 1) {
                turn.premultiply(dragTurn(0.01 * Math.sin(move), 0.013)).normalize()
                pose = turnToPose(turn, pose)
                expect(poseToTurn(pose).angleTo(turn)).toBeLessThan(0.03)
            }
            for (const degrees of Object.values(roundPose(pose))) expect(degrees).toBeLessThan(360)
        }
    })
})
