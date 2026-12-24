import { DynamicDrawUsage, Vector3, type InstancedBufferAttribute, type InstancedBufferGeometry } from 'three/webgpu'
import { createRng, deriveSeed } from '../../rng'
import { createPulsarUniforms } from '../pulsar/body'
import { buildField, type Lay } from '../pulsar/field'
import { EYE, tubeOf, type PulsarKnobs } from '../pulsar/spec'
import { createStrokes, type Strokes } from '../pulsar/strokes'
import { writePalette } from '../ring/common'
import { strokeColors } from './palettes'
import { STRAY, fieldShape } from './frame'
import { POLE, anglesOf, starToView } from './pose'
import type { Direction } from './quakes'
import type { DeadStar } from './spec'
import { fraction } from '../star/motion'
import { ease } from '../star/prominences/growth'
import { loopOf } from '../star/spec'
import type { DeadShared } from './uniforms'

// 18 loops of 88 pieces
const MOST = 1600
const LOOPS = 18
const THICK = 2.1
const REST = 0.92
// Share of its width a stroke keeps in front of the ball
const SLIM = 0.42
// Seconds along a loop
const SPARK = 3.5
// The magnetic x, y, and z in the star's frame
const AXES: readonly Direction[] = [[POLE[1], -POLE[0], 0], POLE, [0, 0, 1]]

const crowdOf = (field: number, pixels: number): number => field * (0.55 + 0.45 * ease(Math.log2(48), Math.log2(400), Math.log2(pixels)))

/* Loops grow out one by one with `crowd`, so none pops */
const tangled = (strokes: Strokes, { seed, knobs: { tangle } }: DeadStar, { star, size }: PulsarKnobs, crowd: number): Lay => {
    const { next } = createRng(deriveSeed(seed, 170))
    const first = Math.floor(next() * LOOPS)
    let loop = 0
    return (points, sparks, start, width) => {
        const axis = new Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize()
        const swing = (next() < 0.5 ? -1 : 1) * (0.4 + 0.6 * next()) * tangle * 1.5
        const [a, b, c, tall] = [next() * 6.28, next() * 6.28, next() * 6.28, 0.78 + 0.3 * next()]
        // 7 shares no factor with LOOPS, so neighbors grow far apart in the order
        const turn = (first + loop * 7) % LOOPS / LOOPS * 0.85
        loop += 1
        const grown = ease(turn, turn + 0.15, crowd)
        if (grown === 0) return
        const count = points.length / 3
        const path = Array.from({ length: count }, (_, i) => {
            const at = new Vector3().fromArray(points as number[], i * 3)
            const high = at.length()
            const out = ease(star, size * 0.8, high)
            const lean = Math.acos(Math.min(1, Math.abs(at.y) / high))
            const heading = Math.atan2(at.z, at.x)
            const polar = lean * (0.42 + 0.58 * out)
            at.set(Math.sin(polar) * Math.cos(heading), Math.sign(at.y) * Math.cos(polar), Math.sin(polar) * Math.sin(heading))
                .multiplyScalar(high + Math.max(0, high - star) * (grown * tall - 1)).applyAxisAngle(axis, swing * out)
            const loose = tangle * 0.44 * Math.max(0, at.length() - star)
            const t = i / (count - 1) * 2 * Math.PI
            at.x += loose * Math.sin(2 * t + a)
            at.y += loose * Math.sin(3 * t + b)
            at.z += loose * Math.sin(2 * t + c)
            // A hard stop puts a corner in the loop
            const [knee, far] = [size * 0.85, at.length()]
            return far > knee ? at.setLength(knee + (size * STRAY - knee) * Math.tanh((far - knee) / (size * STRAY - knee))) : at
        })
        for (let pass = 0; pass < 40; pass += 1) {
            const old = path.map((at) => at.clone())
            for (let i = 1; i < count - 1; i += 1) path[i]!.multiplyScalar(2).add(old[i - 1]!).add(old[i + 1]!).divideScalar(4)
        }
        const near = (i: number): Vector3 => path[Math.min(count - 1, Math.max(0, i))]!
        // Catmull-Rom midpoints
        const fine = path.flatMap((at, i) => (i === count - 1 ? [...at] : [...at, ...near(i).clone().add(near(i + 1)).multiplyScalar(9).sub(near(i - 1)).sub(near(i + 2)).divideScalar(16)]))
        strokes.add(fine, REST * (0.4 + 0.6 * grown), sparks * grown, start, width * THICK * (0.4 + 0.6 * grown))
    }
}

export const createField = (u: DeadShared) => {
    const p = createPulsarUniforms()
    const colors = p.colors.slice(0, 5)
    // Mirrors depthAt in ../disk/view.ts
    const half = u.depth
    const strokes = createStrokes({ ...p, strokeColors: colors }, MOST, false, (height) => half.sub(height).div(half.mul(2.0)))
    const mesh = strokes.meshes[0]!

    const [starts, ends, looks] = ['strokeStart', 'strokeEnd', 'strokeLook'].map((name) => mesh.geometry.getAttribute(name) as InstancedBufferAttribute) as [InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute]
    looks.setUsage(DynamicDrawUsage)
    let widths = new Float32Array(0)
    const slim = (star: number, [across, up, front]: readonly [Direction, Direction, Direction]): void => {
        const [from, to, into] = [starts.array, ends.array, looks.array]
        for (let i = 0; i < widths.length; i += 1) {
            const at = i * 4
            const [a, b, c] = [(from[at]! + to[at]!) / 2, (from[at + 1]! + to[at + 1]!) / 2, (from[at + 2]! + to[at + 2]!) / 2]
            const z = across[2] * a + up[2] * b + front[2] * c
            const wide = Math.hypot(across[0] * a + up[0] * b + front[0] * c, across[1] * a + up[1] * b + front[1] * c) / (1 - z / EYE)
            into[at + 3] = widths[i]! * (1 - (1 - SLIM) * (z > 0 ? ease(1.25, 0.9, wide / star) * ease(0, star * 0.6, z) : 0))
        }
        looks.needsUpdate = true
    }

    let built = ''
    return {
        mesh,
        write: (star: DeadStar, pixels: number, cells: number, phase: number): void => {
            const shape = fieldShape(star)
            const { tangle } = star.knobs
            const crowd = crowdOf(star.knobs.field, pixels)
            const key = [crowd, star.seed, shape.star, shape.size, tangle].join()
            if (built !== key) {
                built = key
                buildField(shape, strokes, tangled(strokes, star, shape, crowd))
                widths = Float32Array.from({ length: (mesh.geometry as InstancedBufferGeometry).instanceCount }, (_, i) => looks.array[i * 4 + 3]!)
            }
            strokes.show(1, 1, true)
            const { ring, tube } = tubeOf(shape)
            p.ring.value = ring
            p.tube.value = tube
            p.pixels.value = pixels
            p.frame.value = cells / pixels
            p.star.value = u.size.value / 2
            p.ditherMode.value = u.ditherMode.value
            p.ditherCropOffset.value = u.ditherCropOffset.value
            writePalette(colors, strokeColors(star.colors))
            const angles = anglesOf(star, phase)
            const views = AXES.map((axis) => starToView(angles, axis)) as unknown as readonly [Direction, Direction, Direction]
            ;[p.magneticX, p.magneticY, p.magneticZ].forEach(({ values }, i) => {
                values[0]!.set(...views[i]!)
                values[1]!.set(...views[i]!)
            })
            slim(p.star.value, views)
            strokes.run.value = fraction(phase) * Math.max(1, Math.round(loopOf(star.knobs).seconds / SPARK)) % 1
            strokes.tail.value = 3
        },
    }
}
