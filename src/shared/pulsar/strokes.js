import { BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh } from 'three/webgpu'
import { attribute, clamp, float, floor, fract, int, max, mix, uniform, vec4 } from 'three/tsl'

const END = 4
const MOST_COPIES = 6

export const createStrokes = ({ most, moving, samples, axesAt, field, farthest = Infinity }, materialOf) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3))
    geometry.setIndex([0, 2, 1, 1, 2, 3])
    const make = (name) => {
        const made = new InstancedBufferAttribute(new Float32Array(most * END), END)
        if (moving) made.setUsage(DynamicDrawUsage)
        geometry.setAttribute(name, made)
        return made
    }
    // Floats: x, y, and z in the magnetic frame, and the place along the stroke, 0–1
    const from = make('strokeStart')
    const to = make('strokeEnd')
    // Rest light, spark light, spark place at loop start, and width
    const look = make('strokeLook')
    geometry.instanceCount = 0

    const run = uniform(0.0)
    // A spark lights 1/tail of its stroke
    const tail = uniform(2.2)
    // A fast spin draws one copy per share of the exposure
    const copy = uniform(0, 'int').onObjectUpdate(({ object }) => object?.userData['copy'])
    const copies = uniform(1, 'int')
    const along = float(copy).add(0.5).div(float(copies)).mul(float(samples)).toVar()
    const pose = int(floor(along)).toVar()
    const share = along.sub(floor(along)).toVar()

    const read = (name) => attribute(name, 'vec4')
    const turned = (end) => {
        const axes = axesAt(pose, share)
        return vec4(axes.x.mul(end.x).add(axes.y.mul(end.y)).add(axes.z.mul(end.z)), end.w)
    }
    const valueOf = (style, place, toward, edge) => {
        const spent = fract(place.sub(run).sub(style.z))
        const comet = max(spent.mul(tail).add(float(1.0).sub(tail)), 0.0)
        const near = clamp(toward.div(field).mul(0.5).add(0.5), 0.0, 1.0).toVar()
        return style.x.mul(mix(0.45, 1.25, near)).add(comet.mul(style.y).mul(mix(0.6, 1.1, near))).sub(edge).mul(3.0)
    }
    const material = materialOf({
        startOf: () => turned(read('strokeStart')), endOf: () => turned(read('strokeEnd')), look: read('strokeLook'), copy, copies, run, tail, valueOf,
    })

    const meshes = Array.from({ length: MOST_COPIES }, (_, i) => {
        const mesh = new Mesh(geometry, material)
        mesh.userData['copy'] = i
        mesh.frustumCulled = false
        return mesh
    })
    let count = 0
    return {
        meshes,
        run,
        tail,
        show: (shown, on = true) => {
            const drawn = Math.min(shown, MOST_COPIES)
            copies.value = drawn
            meshes.forEach((mesh, i) => { mesh.visible = on && count > 0 && i < drawn })
        },
        clear: () => { count = 0 },
        add: (points, rest, sparks, start, width) => {
            const pieces = points.length / 3 - 1
            const pull = (i) => Math.min(1, farthest / Math.hypot(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]))
            for (let i = 0; i < pieces && count < most; i += 1, count += 1) {
                const [near, far] = [pull(i), pull(i + 1)]
                from.array.set([points[i * 3] * near, points[i * 3 + 1] * near, points[i * 3 + 2] * near, i / pieces], count * END)
                to.array.set([points[i * 3 + 3] * far, points[i * 3 + 4] * far, points[i * 3 + 5] * far, (i + 1) / pieces], count * END)
                look.array.set([rest, sparks, start, width], count * END)
            }
        },
        send: () => {
            geometry.instanceCount = count
            for (const each of [from, to, look]) {
                each.clearUpdateRanges()
                each.addUpdateRange(0, count * END)
                each.needsUpdate = true
            }
        },
        dispose: () => { geometry.dispose(); material.dispose() },
    }
}
