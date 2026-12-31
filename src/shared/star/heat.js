import { If, float, max, min, mix, sqrt } from 'three/tsl'

export const edgeShade = (heat, facing, { limb, limbFloor }) =>
    max(heat.sub(float(1.0).sub(sqrt(facing)).mul(limb).mul(0.62)), min(heat, limbFloor))

export const starHeat = ({ direction, facing, knobs: k, first, second = null, blend = null, spot = null }) => {
    const heat = float(0.0).toVar()
    const read = (at) => {
        if (second) {
            If(blend.lessThan(1.0), () => { heat.assign(first(at)) })
            If(blend.greaterThan(0.0), () => { heat.assign(mix(heat, second(at), blend)) })
        } else heat.assign(first(at))
        heat.assign(heat.sub(0.5).mul(k.contrast.mul(1.6)).add(0.62).add(k.warmth))
        heat.addAssign(direction.y.mul(direction.y).mul(0.62).sub(0.22).mul(k.poles))
        heat.assign(edgeShade(heat, facing, k))
    }
    if (!spot) {
        read(direction)
        return heat
    }
    const at = spot.at.toVar()
    if (spot.mask) {
        const mask = spot.mask.toVar()
        If(mask.lessThan(1.0), () => { read(at); heat.addAssign(spot.glow) })
        heat.assign(mix(heat, spot.heat, mask))
    } else {
        heat.assign(spot.heat)
        If(spot.clear, () => { read(at); heat.addAssign(spot.glow) })
    }
    return heat
}
