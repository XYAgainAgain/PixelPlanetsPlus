import {
    Fn, If, Loop, abs, clamp, cos, cross, dot, float, floor, fract, int, length, max, min, mix, pow, sign, sin, smoothstep, sqrt, uint, uvec3, uvec4, vec2, vec3, vec4,
} from 'three/tsl'

const TAU = 2 * Math.PI
const X = 0x9E3779B1
const Y = 0x85EBCA77
const Z = 0xC2B2AE3D
const SALT = 0x27D4EB2F

export const SPLOTCH_SHARE = 0.45
export const POOL_SHARE = 0.7

// Cells per planet radius
const WARP_CELLS = 3.75
const GROUND_CELLS = 2.5 / 2.17

/* `noise(shift, width)` reads 3 × width hash bits per corner. PPP's src/tsl/fungal/fields.ts mirrors this on the CPU. */
const readCell = (at, salt) => {
    const cell = floor(at).toVar()
    const f = at.sub(cell).toVar()
    const ease = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0))).toVar()
    // Through int: a negative float to uint differs by GPU
    const low = uvec3(uint(int(cell.x)), uint(int(cell.y)), uint(int(cell.z))).mul(uvec3(X, Y, Z)).toVar()
    const high = low.add(uvec3(X, Y, Z)).toVar()
    const plane = uvec4(low.x, high.x, low.x, high.x).bitXor(uvec4(low.y, low.y, high.y, high.y)).bitXor(uvec4(salt)).toVar()
    const scramble = (z) => {
        const h = plane.bitXor(uvec4(z)).toVar()
        h.assign(h.bitXor(h.shiftRight(uvec4(15))).mul(uvec4(0x2C1B3C6D)))
        h.assign(h.bitXor(h.shiftRight(uvec4(12))).mul(uvec4(0x297A2D39)))
        return h.bitXor(h.shiftRight(uvec4(15))).toVar()
    }
    const back = scramble(low.z)
    const front = scramble(high.z)
    const dx = vec4(f.x, f.x.sub(1.0), f.x, f.x.sub(1.0)).toVar()
    const dy = vec4(f.y, f.y, f.y.sub(1.0), f.y.sub(1.0)).toVar()
    const across = vec4(ease.x.oneMinus(), ease.x, ease.x.oneMinus(), ease.x).toVar()
    const along = vec4(ease.y.oneMinus(), ease.y.oneMinus(), ease.y, ease.y).toVar()
    const share = across.mul(along).toVar()
    const noise = (shift, width) => {
        // Masked and scaled in place, which saves a shift
        const part = (bits, i) => vec4(bits.bitAnd(uvec4((2 ** width - 1) * 2 ** (shift + i * width)))).mul(2 / 2 ** (shift + (i + 1) * width))
        const corners = (bits, dz) => part(bits, 0).mul(dx).add(part(bits, 1).mul(dy)).add(part(bits, 2).mul(dz)).sub(dx.add(dy).add(dz).mul(1 - 1 / 2 ** width)).toVar()
        const a = corners(back, f.z)
        const b = corners(front, f.z.sub(1.0))
        return { a, b, value: mix(dot(a, share), dot(b, share), ease.z) }
    }
    const slope = ({ a, b }) => {
        const level = mix(a, b, ease.z).toVar()
        const rise = f.mul(f.oneMinus()).mul(6.0)
        return rise.mul(vec3(
            dot(level.mul(along), vec4(-1.0, 1.0, -1.0, 1.0)),
            dot(level.mul(across), vec4(-1.0, -1.0, 1.0, 1.0)),
            dot(b.sub(a), share),
        ))
    }
    /* Value and true gradient; `slope` is only the easing's part */
    const steep = (shift, width) => {
        const parts = (bits) => [0, 1, 2].map((i) => vec4(bits.bitAnd(uvec4((2 ** width - 1) * 2 ** (shift + i * width)))).mul(2 / 2 ** (shift + (i + 1) * width)).sub(1 - 1 / 2 ** width).toVar())
        const [low, high] = [parts(back), parts(front)]
        const corners = ([x, y, z], dz) => x.mul(dx).add(y.mul(dy)).add(z.mul(dz)).toVar()
        const read = { a: corners(low, f.z), b: corners(high, f.z.sub(1.0)) }
        const level = mix(read.a, read.b, ease.z).toVar()
        const blend = (i) => dot(mix(low[i], high[i], ease.z), share)
        return { value: dot(level, share).toVar(), gradient: slope(read).add(vec3(blend(0), blend(1), blend(2))).toVar() }
    }
    return { noise, slope, steep }
}

const warpNoise = /*@__PURE__*/ Fn(([at, salt]) => {
    const { noise } = readCell(at, salt)
    return vec4(noise(0, 2).value, noise(6, 2).value, noise(12, 2).value, noise(18, 2).value)
}).setLayout({ name: 'fungalWarp', type: 'vec4', inputs: [{ name: 'at', type: 'vec3' }, { name: 'salt', type: 'uint' }] })

/* 1 for a cell at least 3 samples wide, 0 from 2 down */
const seen = (cells, footprint, i, octaves) => clamp(float(1.0).div(cells.mul(footprint)).sub(2.0), 0.0, 1.0).mul(clamp(octaves.sub(float(i)), 0.0, 1.0))
const salted = (salt, group, i) => salt.add(uint(i).add(uint(group)).mul(uint(X)))

export function fungalFlow(direction, seed, footprint, quality) {
    const at = vec3(direction).toVar()
    const salt = uint(seed).mul(uint(SALT)).toVar()
    const flow = vec4(0.0).toVar()
    const warpOctaves = mix(1.0, 4.0, quality).toVar()
    const warpCells = float(WARP_CELLS).toVar()
    const warpSwing = float(0.5).toVar()
    Loop(4, ({ i }) => {
        const share = seen(warpCells, footprint, i, warpOctaves).toVar()
        If(share.greaterThan(0.0), () => {
            flow.addAssign(warpNoise(at.mul(warpCells).add(vec3(0.37, 0.61, 0.13)), salted(salt, 1, i)).mul(share).mul(warpSwing))
        })
        warpCells.mulAssign(2.17)
        warpSwing.mulAssign(0.45)
    })

    return { at, salt, flow, footprint }
}

export function fungalGround({ at, salt, flow, footprint }, knobs, quality) {
    const [turn, lift] = [flow.x.mul(TAU).toVar(), flow.y.mul(Math.PI).toVar()]
    const swept = at.add(vec3(cos(turn).mul(cos(lift)), sin(lift), sin(turn).mul(cos(lift))).mul(knobs.warp).mul(0.4)).toVar()

    const ground = float(0.5).toVar()
    const tint = float(0.5).toVar()
    const slope = vec3(0.0).toVar()
    const kept = float(0.0).toVar()
    const groundOctaves = mix(2.0, 5.0, quality).toVar()
    const cells = float(GROUND_CELLS).toVar()
    const swing = float(0.5 / 0.45).toVar()
    Loop(5, ({ i }) => {
        const share = seen(cells, footprint, i, groundOctaves).toVar()
        If(share.greaterThan(0.0), () => {
            const { noise, slope: slopeOf } = readCell(swept.mul(cells).add(vec3(0.71, 0.29, 0.43)), salted(salt, 8, i))
            const first = noise(0, 5)
            tint.addAssign(noise(15, 5).value.mul(share).mul(i.equal(0).select(0.17, swing.mul(0.38))))
            const amount = i.equal(0).select(0.0, share.mul(swing)).toVar()
            ground.addAssign(first.value.mul(amount).div(knobs.relief.mul(dot(slope, slope)).add(1.0)))
            const climb = amount.mul(cells).div(2.5).toVar()
            slope.addAssign(slopeOf(first).mul(climb))
            kept.addAssign(climb.mul(climb))
        })
        cells.mulAssign(2.17)
        swing.mulAssign(0.45)
    })
    ground.assign(clamp(ground, 0.0, 1.0))
    // Faded octaves hand their steepness to the rest, so brightness holds
    slope.mulAssign(sqrt(float(0.931).div(max(kept, 0.05))))
    const height = ground.mul(0.65).add(tint.mul(0.35)).toVar()

    const second = smoothstep(0.15, 0.5, ground).toVar()
    const third = smoothstep(0.45, 0.8, tint).toVar()
    const splotch = smoothstep(0.55, 0.85, ground.mul(0.6).add(tint.mul(0.4))).mul(SPLOTCH_SHARE).toVar()
    const pool = smoothstep(0.0, 0.12, knobs.pool.sub(0.5).mul(0.6).add(0.45).sub(height)).mul(POOL_SHARE).toVar()
    const dry = pool.oneMinus().toVar()
    const bare = splotch.oneMinus().mul(dry).toVar()

    return {
        height,
        slots: [second.oneMinus().mul(third.oneMinus()).mul(bare), second.mul(third.oneMinus()).mul(bare), third.mul(bare), splotch.mul(dry), pool],
        slope,
    }
}

const reachOf = ({ veinSpread, feed }) => {
    const spread = veinSpread.sub(0.5).mul(0.16)
    return (feed ? spread.add(feed.mul(0.1)) : spread).toVar()
}

export function fungalVeins({ at, salt, flow, footprint }, knobs, quality, time) {
    const phase = fract(time).mul(TAU).toVar()
    const drift = vec3(flow.x.mul(cos(phase)).add(flow.z.mul(sin(phase))), 0.0, flow.y.mul(cos(phase)).add(flow.w.mul(sin(phase)))).mul(0.2).toVar()
    const rooted = at.mul(knobs.veinScale).add(drift).add(vec3(flow.z, 0.0, flow.w).mul(0.4)).toVar()
    const reach = reachOf(knobs)
    const eased = max(reach, 0.0).mul(-0.7).add(0.725).toVar()
    // x is the wide network, y the fine one, a step behind on the same reads
    const veinOctaves = mix(2.0, 4.0, quality).toVar()
    const freq = float(2.2).toVar()
    const sum = vec2(0.0).toVar()
    const weight = vec2(1.0).toVar()
    const shown = vec2(0.0).toVar()
    const wideAmounts = vec4(0.5, 0.225, 0.10125, 0.0).toVar()
    const fineAmounts = vec4(0.0, 0.5, 0.225, 0.10125).toVar()
    const held = (steps) => float(0.147).div(max(steps, 1.0)).add(eased)
    Loop(4, ({ i }) => {
        const share = seen(knobs.veinScale.mul(freq), footprint, i, veinOctaves).toVar()
        const near = vec2(0.0).toVar()
        If(share.greaterThan(0.0), () => {
            const { noise } = readCell(rooted.mul(freq).add(vec3(0.17, 0.41, 0.63)), salted(salt, 16, i))
            near.assign(abs(vec2(noise(0, 5).value, noise(15, 5).value)).oneMinus())
        })
        const step = float(i).toVar()
        const wideStart = i.equal(0)
        const fineStart = i.equal(1)
        // A network's widest ridge fades as a whole, through `shown`
        const own = vec2(wideStart.select(sign(share), share), fineStart.select(sign(share), share)).toVar()
        // A faded ridge holds the height that keeps the veins' coverage
        const still = vec2(held(step), held(step.sub(1.0))).add(own.mul(own.oneMinus()).mul(0.16))
        const height = mix(still, near.mul(near), own).mul(weight).toVar()
        sum.addAssign(height.mul(vec2(wideAmounts.element(i), fineAmounts.element(i))))
        weight.assign(clamp(height.mul(2.0), 0.0, 1.0))
        weight.y.assign(wideStart.select(1.0, weight.y))
        shown.assign(vec2(wideStart.select(share, shown.x), fineStart.select(share, shown.y)))
        freq.mulAssign(2.17)
    })
    // Mommyship's fourth fine ridge is under a pixel wide, so it only holds
    sum.y.addAssign(weight.y.mul(eased.add(0.049)).mul(0.0456))
    // Fitted to the average mask at this reach, for a network too small to see
    const haze = pow(max(reach.add(0.04), 0.0), 2.75).mul(14.3).toVar()
    const mask = mix(haze, smoothstep(float(0.75).add(flow.x.mul(0.06)).sub(reach), float(0.92).sub(reach), sum.x).mul(0.6), shown.x)
        .add(mix(haze.mul(0.6), smoothstep(float(0.78).sub(reach), float(0.93).sub(reach), sum.y).mul(0.3), shown.y)).toVar()
    // Ridge height barely changes along a vein, so the flow carries the bands
    const pulse = sin(sum.x.add(flow.z).mul(knobs.pulseRings).mul(TAU).sub(phase.mul(knobs.pulseLaps))).mul(0.5).add(0.5)

    return { mask, glow: mix(0.41, smoothstep(0.4, 0.9, pulse), shown.x).mul(mask) }
}

/* A smooth noise's zero line never breaks, so its vein connects at any width */
export function fungalLines({ at, salt, flow, footprint }, knobs, time, eye) {
    const phase = fract(time).mul(TAU).toVar()
    const energy = (knobs.feed ? knobs.veinSpread.add(knobs.feed.mul(0.6)) : knobs.veinSpread).toVar()
    const facing = eye ? dot(at, eye).toVar() : null
    // The 0.35 floor keeps the limb from turning into one solid line
    const lean = eye ? eye.add(at.sub(eye.mul(facing)).div(max(facing, 0.35))).toVar() : at
    const steepOf = (gradient) => gradient.sub(lean.mul(dot(gradient, eye ?? at))).toVar()
    const lineAt = (value, gradient) => {
        const steep = steepOf(gradient)
        const long = max(length(steep), 0.001).toVar()
        // No toVar on `off`, so a host that never reads it pays nothing
        return { away: abs(value).div(long).toVar(), off: steep.mul(value.greaterThan(0.0).select(1.0, -1.0)).div(long) }
    }
    const steepness = (gradient) => length(gradient.sub(at.mul(dot(gradient, at))))

    // Only two flows, so the compiler drops the rest of each read
    const [x, y] = [flow.x, flow.y]
    const wander = vec3(y.add(x.mul(cos(phase)).mul(0.15)), x.sub(y).mul(0.7), x.add(y.mul(sin(phase)).mul(0.15))).mul(0.16)
    const bent = at.add(wander).toVar()
    const wide = knobs.veinScale.mul(0.4).toVar()
    const small = wide.mul(2.7).toVar()
    const big = readCell(bent.mul(wide).add(vec3(0.17, 0.41, 0.63)), salted(salt, 32, 0))
    const little = readCell(bent.mul(small).add(vec3(0.53, 0.23, 0.79)), salted(salt, 40, 0))

    const [main, side] = [big.steep(0, 5), big.steep(15, 5)]
    const [first, kink] = [little.steep(0, 5), little.steep(15, 5)]
    // Fades on flat noise, where a kink pinches off small rings
    const [bend, twist] = [main, side].map(({ gradient }) => {
        const out = dot(at, gradient).toVar()
        return min(dot(gradient, gradient).sub(out.mul(out)).mul(0.3), 1.0).mul(0.3).toVar()
    })
    const curl = kink.gradient.mul(small).toVar()
    const trunkValue = main.value.add(kink.value.mul(bend)).toVar()
    const above = trunkValue.greaterThan(0.0).select(1.0, -1.0).toVar()
    // Shifted by trunk side, so branches meet it in a T
    const branchValue = side.value.add(above.mul(0.09)).add(kink.value.mul(twist)).toVar()
    const trunkSlope = main.gradient.mul(wide).add(curl.mul(bend)).toVar()
    const branchSlope = side.gradient.mul(wide).add(curl.mul(twist)).toVar()
    const trunk = lineAt(trunkValue, trunkSlope)
    const branch = lineAt(branchValue, branchSlope)
    const some = clamp(energy.mul(8.0), 0.0, 1.0)
    const trunkLife = clamp(energy.mul(1.8).sub(0.15).add(y.mul(3.0)), 0.0, 1.0).mul(some).toVar()
    const branchLife = clamp(energy.mul(1.8).sub(0.4).add(y.mul(3.0)).add(x.mul(2.0)), 0.0, 1.0).mul(some).toVar()
    // Measured along the thread to a living trunk, so one that runs past never shows
    const reach = energy.add(0.6).add(x).toVar()
    const slope = first.gradient.mul(small).toVar()
    const beyond = branchValue.greaterThan(0.0).select(0.08, -0.08)
    const thread = lineAt(first.value.add(above.mul(0.05)).add(beyond), slope)
    const long = max(steepness(slope), 0.001).toVar()
    const along = cross(slope, at).div(long).toVar()
    const rooted = (value, trunkSlope, life) => clamp(reach.sub(abs(value).mul(small).mul(1.6).div(max(abs(dot(trunkSlope, along)), 0.001))), 0.0, 1.0).mul(clamp(life.sub(0.1).mul(4.0), 0.0, 1.0))
    const threadLife = max(rooted(trunkValue, trunkSlope, trunkLife), rooted(branchValue, branchSlope, branchLife))
        .mul(clamp(long.div(small).mul(1.2), 0.0, 1.0)).mul(clamp(float(1.0).div(small.mul(footprint)).sub(6.0).div(2.0), 0.0, 1.0))
    // A faded trunk never hides a living branch
    const branched = branch.away.lessThan(trunk.away).or(trunkLife.lessThanEqual(0.1)).and(branchLife.greaterThan(0.1)).toVar()
    return {
        trunk: branched.select(branch.away, trunk.away),
        trunkLife: branched.select(branchLife, trunkLife),
        trunkOff: branched.select(branch.off, trunk.off),
        thread: thread.away,
        threadLife,
        threadOff: thread.off,
        travel: x.sub(y.mul(0.6)).mul(1.1),
    }
}

export function fungal(direction, seed, knobs, footprint, quality, time) {
    const place = fungalFlow(direction, seed, footprint, quality)
    return { ...fungalGround(place, knobs, quality), ...fungalVeins(place, knobs, quality, time) }
}
