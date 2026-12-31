import { attribute, float, length, max, smoothstep, vec2 } from 'three/tsl'
import { ease } from './curve.js'
import { LAP, flowNoise } from './parts.js'
import { leapOf } from './shapes.js'

// 7 seeded and 6 launched
const MOST = 13

export const createBurstGeometry = ({ BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry }) => {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3))
    geometry.setIndex([0, 2, 1, 1, 2, 3])
    const make = (name, size = 4) => {
        const made = new InstancedBufferAttribute(new Float32Array(MOST * size), size)
        geometry.setAttribute(name, made)
        return made
    }
    const all = [make('burstAt'), make('burstWay'), make('burstSize'), make('burstLook'), make('burstLeft', 1)]
    geometry.instanceCount = 0
    let count = 0
    return {
        geometry,
        clear: () => { count = 0 },
        add: (e, clock, fade = 0) => {
            // Past this only specks are left
            if (count >= MOST || clock > 0.91) return
            const [spots, ways, sizes, looks, lefts] = all
            const leap = leapOf(clock)
            const spent = ease(0.48, 0.97, clock)
            const swelled = ease(0, 0.4, clock)
            spots.array.set([...e.at, e.top], count * 4)
            ways.array.set([...e.along, e.salt], count * 4)
            sizes.array.set([0.04 + 0.62 * leap, 0.05 + 0.13 * swelled + 0.13 * leap, 0.27 * ease(0.42, 0.85, clock), 0.1 * swelled + 0.4 * leap], count * 4)
            looks.array.set([swelled * (1.15 - 0.7 * spent) * (1 - 0.6 * fade), 0.85 * Math.pow(spent, 1.3) + 2.4 * Math.max(fade * fade, ease(0.78, 0.92, clock)), 0.035 + 0.05 * swelled + 0.02 * leap, clock], count * 4)
            lefts.array[count] = 1 - ease(0.8, 1, fade)
            count += 1
        },
        send: () => {
            geometry.instanceCount = count
            if (count === 0) return
            for (const each of all) each.needsUpdate = true
        },
    }
}

export const readBurst = () => ({ at: attribute('burstAt', 'vec4'), way: attribute('burstWay', 'vec4'), size: attribute('burstSize', 'vec4'), look: attribute('burstLook', 'vec4'), left: attribute('burstLeft', 'float') })
export const BURST_MIDDLE = 0.65
export const burstRoom = ({ size, look }) => max(size.x.mul(1.6).add(look.z.mul(1.5)), size.y.mul(1.7)).add(size.w.mul(0.36))

export const drawBurst = ({ onPlane, salt, size, look, width, turned, left }) => {
    const age = look.w
    const ring = onPlane(size.w).toVar()
    const core = onPlane(size.w.mul(0.3)).toVar()
    const far = length(ring).toVar()
    const way = ring.div(max(far, 0.0001)).toVar()
    const close = length(core).toVar()
    const turn = core.div(max(close, 0.0001))
    const petal = flowNoise(way.mul(1.9).add(vec2(LAP + 0.37, 20.71)), salt).sub(0.5).toVar()
    const frill = flowNoise(way.mul(5.5).add(vec2(LAP + 0.23, age.mul(2.0).add(40.41))), salt.add(1.0)).sub(0.5).toVar()
    const grit = flowNoise(ring.mul(13.0).add(vec2(LAP, age.mul(3.0).add(80.0))), salt.add(2.0)).sub(0.5).mul(smoothstep(30.0, 120.0, width)).toVar()
    const clump = flowNoise(ring.mul(5.0).add(vec2(LAP, 120.0)), salt.add(3.0)).sub(0.5).toVar()

    const reach = max(size.x.mul(petal.mul(0.75).add(frill.mul(0.35)).add(1.0)), 0.001).toVar()
    const off = far.sub(reach).div(look.z.mul(petal.mul(0.8).add(1.0))).toVar()
    // Keeps `front` below 0 until the ring leaves the core, so noise alone never lights a pixel
    const born = smoothstep(0.05, 0.16, size.x).toVar()
    const front = float(1.0).sub(off.mul(off)).sub(float(1.0).sub(born).mul(2.0)).toVar()
    const share = far.div(reach).toVar()
    const trail = frill.mul(3.4).sub(0.35).mul(smoothstep(0.25, 0.95, share)).sub(smoothstep(0.92, 1.05, share).mul(4.0)).sub(float(1.0).sub(smoothstep(0.12, 0.3, size.x)).mul(3.0))
    // By angle around the core, because the ring's middle moves once it lifts off
    const lobe = flowNoise(turn.mul(3.2).add(vec2(LAP + 0.61, age.mul(2.0).add(160.37))), salt.add(4.0)).sub(0.5).toVar()
    const edge = close.div(size.y.mul(lobe.mul(1.1).add(grit.mul(0.5)).add(1.0))).toVar()
    const hole = float(1.0).sub(smoothstep(size.z.mul(0.55), size.z.mul(1.25).add(0.001), close.mul(clump.mul(0.6).add(lobe.mul(1.4)).add(grit.mul(0.5)).add(1.0)))).mul(smoothstep(0.0, 0.05, size.z))
    const ball = float(1.0).sub(edge.mul(edge)).mul(1.35).sub(hole.mul(3.0)).sub(look.y.mul(1.5))
    const fibers = flowNoise(way.mul(15.0).add(vec2(LAP + 0.13, far.mul(3.0).sub(age.mul(4.0)).add(200.19))), salt.add(5.0)).sub(0.5).mul(smoothstep(60.0, 300.0, width))
    const heat = max(max(front, max(trail.mul(0.7).sub(look.y.mul(1.2)), ball)), -1.0).mul(max(look.x, 0.3)).add(fibers.mul(smoothstep(0.1, 0.4, far)).mul(float(1.0).sub(look.y).max(0.0)).mul(0.65)).add(grit.mul(look.x.mul(0.35).add(0.2))).toVar()
    heat.subAssign(look.y.mul(float(1.0).sub(petal.mul(1.4)).sub(clump.mul(0.35))))
    heat.subAssign(float(1.0).sub(smoothstep(0.05, 0.6, turned)).mul(1.9))
    // Last, so the noise brightens with the rest
    heat.mulAssign(smoothstep(0.0, 0.2, age).mul(left))
    return heat
}
