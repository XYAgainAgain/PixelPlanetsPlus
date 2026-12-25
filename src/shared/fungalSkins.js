import { clamp, cos, dot, float, floor, int, inverseSqrt, max, min, mix, sin, smoothstep, step, uint, uvec4, vec3, vec4 } from 'three/tsl'

const TAU = 2 * Math.PI

/* The four corners of simplex noise around a place: offsets by axis, falloff, and hash bits */
const cornersOf = (at, salt) => {
    const cell = floor(at.add(dot(at, vec3(1 / 3)))).toVar()
    const first = at.sub(cell).add(dot(cell, vec3(1 / 6))).toVar()
    const g = step(first.yzx, first).toVar()
    const l = g.oneMinus().toVar()
    const [near, far] = [min(g, l.zxy).toVar(), max(g, l.zxy).toVar()]
    const [x, y, z] = ['x', 'y', 'z'].map((axis) => first[axis].sub(vec4(0.0, near[axis].sub(1 / 6), far[axis].sub(1 / 3), 0.5)).toVar())
    // Through int: a negative float to uint differs by GPU
    const along = (axis, prime) => uvec4(uint(int(cell[axis]))).add(uvec4(vec4(0.0, near[axis], far[axis], 1.0))).mul(uvec4(prime))
    const bits = along('x', 0x9E3779B1).bitXor(along('y', 0x85EBCA77)).bitXor(along('z', 0xC2B2AE3D)).bitXor(uvec4(salt)).toVar()
    bits.assign(bits.bitXor(bits.shiftRight(uvec4(15))).mul(uvec4(0x2C1B3C6D)))
    bits.assign(bits.bitXor(bits.shiftRight(uvec4(12))).mul(uvec4(0x297A2D39)))
    bits.assign(bits.bitXor(bits.shiftRight(uvec4(15))))
    const reach = max(float(0.5).sub(x.mul(x).add(y.mul(y)).add(z.mul(z))), 0.0).toVar()
    /* −1 to 1, from 5 bits */
    const part = (i) => vec4(bits.shiftRight(uvec4(i * 5)).bitAnd(uvec4(31))).mul(2 / 31).sub(1.0).toVar()
    return { x, y, z, reach, part }
}

/* Two smooth fields from one read, each about −1 to 1, with gradients */
const blobs = (at, salt) => {
    const { x, y, z, reach, part } = cornersOf(at, salt)
    const cube = reach.mul(reach).mul(reach).toVar()
    const fourth = cube.mul(reach).toVar()
    return [0, 3].map((from) => {
        const [gx, gy, gz] = [part(from), part(from + 1), part(from + 2)]
        const lean = x.mul(gx).add(y.mul(gy)).add(z.mul(gz)).toVar()
        const pull = cube.mul(lean).mul(-8.0).toVar()
        const gradient = vec3(dot(pull, x).add(dot(fourth, gx)), dot(pull, y).add(dot(fourth, gy)), dot(pull, z).add(dot(fourth, gz)))
        return { value: dot(fourth, lean).mul(105.0).toVar(), gradient: gradient.mul(105.0).toVar() }
    })
}

/* `rate` ridges to a cell; `wave` runs −1 (groove) to 1 (crest) */
const ridges = (at, up, salt, rate, lead, stray) => {
    const { x, y, z, reach, part } = cornersOf(at, salt)
    const ways = [part(0).mul(stray).add(lead.x), part(1).mul(stray).add(lead.y), part(2).mul(stray).add(lead.z)]
    const rise = ways[0].mul(up.x).add(ways[1].mul(up.y)).add(ways[2].mul(up.z)).toVar()
    // Laid flat on the ground, or the ridges would widen where a way points into it
    const [ax, ay, az] = [ways[0].sub(rise.mul(up.x)).toVar(), ways[1].sub(rise.mul(up.y)).toVar(), ways[2].sub(rise.mul(up.z)).toVar()]
    const turn = inverseSqrt(max(ax.mul(ax).add(ay.mul(ay)).add(az.mul(az)), 0.0001)).mul(rate).mul(TAU).toVar()
    const angle = ax.mul(x).add(ay.mul(y)).add(az.mul(z)).mul(turn).add(part(3).mul(Math.PI)).toVar()
    const share = reach.mul(reach).mul(reach).toVar()
    const [c, s] = [cos(angle).toVar(), sin(angle).toVar()]
    const [real, turned] = [dot(share, c).toVar(), dot(share, s).toVar()]
    const long = max(real.mul(real).add(turned.mul(turned)), 1e-9).toVar()
    // Each corner's share of the phase's slope: its wave, then its falloff
    const across = c.mul(real).add(s.mul(turned)).toVar()
    const steep = share.mul(turn).mul(across).toVar()
    const fade = reach.mul(reach).mul(-6.0).mul(s.mul(real).sub(c.mul(turned))).toVar()
    const slope = vec3(dot(steep, ax).add(dot(fade, x)), dot(steep, ay).add(dot(fade, y)), dot(steep, az).add(dot(fade, z))).div(long)
    const size = inverseSqrt(long).toVar()
    return { wave: real.mul(size).toVar(), gradient: slope.mul(turned.mul(size).negate()).toVar() }
}

/* Smoothstep and its slope */
const climb = (from, to, value) => {
    const width = float(to).sub(from).toVar()
    const t = clamp(value.sub(from).div(width), 0.0, 1.0).toVar()
    return [t.mul(t).mul(float(3.0).sub(t.mul(2.0))).toVar(), t.mul(t.oneMinus()).mul(6.0).div(width).toVar()]
}

/* 1 for a cell at least 6 samples wide, 0 from 3 down */
const seen = (cells, footprint) => clamp(float(1.0).div(footprint.mul(cells)).div(3.0).sub(1.0), 0.0, 1.0).toVar()

const SKINS = {
    loam: ({ at, salt, flow, footprint, fine }) => {
        const [clod, drift] = blobs(at.mul(7), salt)
        const [crumb] = blobs(at.mul(16), salt.add(uint(7)))
        const strewn = smoothstep(-0.1, 0.35, drift.value.add(flow.x)).toVar()
        const small = seen(16, footprint).mul(fine).mul(strewn).toVar()
        const [grain, rise] = climb(-0.2, 0.6, crumb.value)
        return {
            height: clod.value.mul(0.3).add(0.5).add(grain.mul(small).mul(0.3)),
            slope: clod.gradient.mul(7 * 0.026).mul(strewn.mul(0.7).add(0.3)).add(crumb.gradient.mul(16 * 0.012).mul(rise).mul(small)),
            pit: float(0.0), wet: grain.mul(small), coat: float(0.0),
        }
    },
    pores: ({ at, salt, flow, footprint, fine }) => {
        const [main, other] = blobs(at.mul(4.8).add(vec3(flow.x, flow.y, flow.x)), salt)
        const [little] = blobs(at.mul(14), salt.add(uint(7)))
        const level = float(0.17).sub(flow.x.mul(0.7)).sub(other.value.mul(0.2)).toVar()
        const [hole, cut] = climb(level, level.add(0.55), main.value)
        const [lip, swell] = climb(level.sub(0.3), level, main.value)
        const [tiny, nick] = climb(level.add(0.02), level.add(0.32), little.value)
        const small = seen(14, footprint).mul(fine).mul(lip.oneMinus()).toVar()
        return {
            height: lip.mul(0.25).add(0.75).sub(hole).sub(tiny.mul(small).mul(0.4)),
            slope: main.gradient.mul(4.8).mul(swell.mul(0.014).sub(cut.mul(0.12))).sub(little.gradient.mul(14 * 0.02).mul(nick).mul(small)),
            pit: max(smoothstep(0.2, 0.55, hole), smoothstep(0.4, 0.9, tiny).mul(small)), wet: lip, coat: float(0.0),
        }
    },
    gills: ({ at, up, salt, flow, footprint, fine }) => {
        const { wave, gradient } = ridges(at.mul(2.8).add(vec3(flow.y, flow.x, flow.y).mul(0.5)), up, salt, 4.2, vec3(flow.x, 0.35, flow.y), 0.55)
        const strong = smoothstep(-0.35, 0.05, flow.x).mul(0.75).add(0.25).mul(seen(8, footprint)).toVar()
        const short = seen(16, footprint).mul(fine).mul(smoothstep(-0.1, 0.15, flow.y)).toVar()
        const ridge = wave.mul(0.5).add(0.5).toVar()
        const between = wave.oneMinus().mul(0.5).toVar()
        // cos 2θ from cos θ, for the short gills between the long ones
        const both = ridge.sub(short.mul(between).mul(ridge).mul(1.6)).toVar()
        return {
            height: mix(0.5, both, strong),
            slope: gradient.mul(2.8 * 0.018).mul(short.mul(wave).mul(1.6).add(1.0)).mul(strong),
            pit: smoothstep(0.02, 0.3, ridge).oneMinus().mul(short.oneMinus()).mul(strong), wet: ridge, coat: float(0.0),
        }
    },
    folds: ({ at, up, salt, flow, footprint }) => {
        const { wave, gradient } = ridges(at.mul(3).add(vec3(flow.y, flow.x, flow.y).mul(0.6)), up, salt, 1.6, vec3(0.0), 1.0)
        const strong = smoothstep(-0.4, 0.0, flow.x).mul(0.7).add(0.3).mul(seen(4.8, footprint)).toVar()
        const low = wave.mul(-0.5).add(0.5).toVar()
        const cut = low.mul(low).mul(low).toVar()
        return {
            height: cut.oneMinus(), slope: gradient.mul(cut.mul(0.07).add(0.012)).mul(4.8).mul(strong),
            pit: smoothstep(0.9, 0.99, low).mul(strong), wet: cut.oneMinus(), coat: float(0.0),
        }
    },
    // Longer from pole to pole, so its lobes hang like drips
    slime: ({ at, salt, flow, footprint, fine, sway }) => {
        const [main, other] = blobs(at.mul(3.2).add(vec3(flow.x, flow.y, flow.y).mul(1.2)).add(sway.mul(0.05)), salt)
        const [little] = blobs(at.mul(vec3(11, 5, 11)).add(sway.mul(0.1)), salt.add(uint(7)))
        const thick = main.value.add(little.value.mul(0.22)).add(flow.x.mul(0.6)).sub(0.12).toVar()
        const steep = main.gradient.mul(3.2).add(little.gradient.mul(vec3(11, 5, 11)).mul(0.22)).toVar()
        const [film, edge] = climb(0.0, 0.3, thick)
        return {
            height: film.mul(0.7).add(0.15),
            slope: steep.mul(edge.mul(0.035)).add(other.gradient.mul(3.2 * 0.05)).add(little.gradient.mul(vec3(11, 5, 11)).mul(film).mul(fine).mul(0.012)).mul(seen(8, footprint)),
            pit: float(0.0), wet: film, coat: step(0.0, thick),
        }
    },
    blisters: ({ at, salt, flow, footprint, fine }) => {
        const [main, other] = blobs(at.mul(4.8).add(vec3(flow.y, flow.x, flow.y)), salt)
        const [little] = blobs(at.mul(13), salt.add(uint(7)))
        const level = float(0.16).sub(flow.x.mul(0.6)).toVar()
        const x = clamp(main.value.sub(level).div(0.5), 0.0, 1.0).toVar()
        const y = clamp(little.value.sub(level).sub(other.value.mul(0.7)).div(0.5), 0.0, 1.0).toVar()
        const on = step(0.0001, x).toVar()
        const small = seen(13, footprint).mul(fine).mul(on.oneMinus()).mul(step(0.0001, y)).toVar()
        const skirt = smoothstep(-0.16, 0.0, main.value.sub(level)).mul(on.oneMinus())
        const ripe = flow.y.mul(-2.4).add(0.6)
        return {
            height: x.mul(float(2.0).sub(x)).mul(0.7).add(0.3),
            slope: main.gradient.mul(4.8).mul(x.oneMinus().mul(on).mul(0.2).add(skirt.mul(0.06))).add(little.gradient.mul(13 * 0.07).mul(y.oneMinus()).mul(small)),
            pit: float(0.0), wet: max(on, small), coat: step(ripe, max(x, y.mul(small))),
        }
    },
}

export function fungalSkin(look, { at, salt, flow, footprint }, { detail, time }) {
    const up = at.mul(inverseSqrt(dot(at, at))).toVar()
    const phase = time.mul(TAU).toVar()
    const skin = SKINS[look]({
        at, up, salt: salt.add(uint(0x5F356495)).toVar(), flow, footprint, fine: clamp(detail.mul(3.0), 0.0, 1.0).toVar(),
        get sway() { return vec3(cos(phase), 0.0, sin(phase)).toVar() },
    })
    const steep = skin.slope.toVar()
    return {
        height: skin.height.toVar(), slope: steep.sub(up.mul(dot(steep, up))).toVar(),
        pit: skin.pit.toVar(), wet: skin.wet.toVar(), coat: skin.coat.toVar(),
    }
}
