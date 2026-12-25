import type { Node } from 'three/webgpu'
import { clamp, dot, float, floor, fract, max, min, normalize, select, sqrt, step, vec3 } from 'three/tsl'
import { POOL_SHARE, SPLOTCH_SHARE, type FungalGround, type FungalLines } from '../../shared/fungal.js'
import type { FungalSkin } from '../../shared/fungalSkins.js'
import { pixelize, planetUv, type NF, type NV3 } from '../common'
import type { Lighting } from '../lighting'
import { SLOTS, STEPS } from '../planets/fungalPalette'
import type { FungalUniforms } from './ground'

export const NOTHING = -1

// Planet radii
const TRUNK = 0.02
const THREAD = 0.006
const MIRRORED = 0.3
// Share of a pulse's cycle that its light trails behind the head
const TAIL = 0.42
// Glint rows per planet radius
const LANES = 14
const SHADE = 0.022
// Light distance a slope is worth toward the shade and the dark, then a hole
const [BEND, DEEPEN, SUNK] = [0.75, 0.45, 0.6]
// A slope this square to the light glints wherever it stands
const LIP = 0.36
// Planet radii
const CLEARING = 0.05

export interface LookInput {
    readonly at: NV3
    readonly ground: FungalGround
    readonly skin: FungalSkin
    readonly lines: FungalLines
    readonly eye: NV3
    /* From view space (x right, y down, z toward the camera) to the planet's frame */
    readonly toPlanet: (view: NV3) => NV3
    readonly light: Lighting
}

/* A palette slot, or NOTHING for space, and whether bare ground there glints */
export const myceliumLook = ({ at, eye, toPlanet, ground, skin, lines, light }: LookInput, u: FungalUniforms): { readonly index: NF, readonly glint: Node<'bool'> } => {
    const { worn, shown } = u
    const px = u.pixels.mul(0.5).toVar()
    const facing = dot(at, eye).toVar()
    const rank = light.rank.sub(0.5).toVar()
    // Small pictures have no room for faint veins at the limb
    const crowd = clamp(float(180).sub(u.pixels).div(110), 0.0, 1.0).mul(facing.oneMinus()).toVar()
    const trunkLife = clamp(lines.trunkLife.sub(crowd.mul(0.5)).sub(0.08).div(0.8), 0.0, 1.0).toVar()
    const threadLife = lines.threadLife.sub(crowd).toVar()
    const trunk = lines.trunk.mul(px).toVar()
    const trunkHalf = max(trunkLife.mul(0.4).add(0.55), trunkLife.mul(px).mul(TRUNK).mul(u.thickness)).toVar()
    const bodied = u.pixels.greaterThan(96).and(trunkHalf.greaterThan(0.75)).toVar()

    const dim = light.distance.add(clamp(float(0.5).sub(ground.height), -0.2, 0.2).mul(0.75)).toVar()
    const level = step(0.34, dim).add(step(0.56, dim)).toVar()
    const night = level.greaterThan(1.5).toVar()

    const [first, second, third, splotch, pool] = ground.slots
    // The lamp hangs 0.6 planet radii over the picture
    const sun = normalize(vec3(u.rig.relief.xy.sub(pixelize(planetUv(), u.pixels)).mul(2.0), 0.6)).toVar()
    const lamp = toPlanet(sun)
    // Skin height drains the shore's bumps first
    const wet = clamp(pool.div(POOL_SHARE).mul(float(1.45).sub(skin.height.mul(0.8))), 0.0, 1.0).mul(worn.pools).toVar()
    // Pools lie flat, and so does a strip beside each vein, or a busy skin would hide the network
    const beside = clamp(trunk.sub(trunkHalf).div(px.mul(CLEARING)), 0.0, 1.0)
    const rough = clamp(wet.mul(-2.5).add(1.0), 0.0, 1.0).mul(select(trunkLife.greaterThan(0.02).and(worn.mycelium.greaterThan(0.5)), beside, float(1.0))).toVar()
    const slope = skin.slope.mul(rough).toVar()
    const bent = normalize(at.sub(slope)).toVar()
    const relief = dot(bent, lamp).sub(dot(at, lamp)).sub(rank.mul(0.04)).toVar()
    // The wall that faces the light still catches it
    const hollow = skin.pit.mul(rough).mul(SUNK).mul(clamp(relief.mul(-3.0).add(1.0), 0.0, 1.0)).toVar()
    // Past dusk nothing stands up into the light
    const tone = select(dim.greaterThan(0.58), float(2.0), step(0.34, dim.sub(relief.mul(BEND)).add(hollow)).add(step(0.56, dim.sub(relief.mul(DEEPEN)).add(hollow)))).toVar()
    // Borders wander along the skin's relief
    const lean = rank.add(skin.height.sub(0.5).mul(0.5)).toVar()
    // Offsets the generator's lean to the second ground; the dither rank tilts each color differently, so borders hatch
    const weights = [first.mul(lean.mul(-1.1).add(1.0)).mul(2.0), second, third.mul(lean.mul(1.1).add(1.0)).mul(3.0), splotch.mul(lean.mul(-1.1).add(1.0)).mul(1.2 / SPLOTCH_SHARE)] as const
    const low = max(weights[0], weights[1]).toVar()
    const high = max(weights[2], weights[3]).toVar()
    const row = select(skin.coat.greaterThan(0.5), float(3.0), select(low.greaterThan(high), select(weights[1].greaterThan(weights[0]), float(1.0), float(0.0)), select(weights[3].greaterThan(weights[2]), float(3.0), float(2.0)))).toVar()

    const side = dot(lines.trunkOff, toPlanet(vec3(sun.xy, 0.0))).toVar()
    const cast = px.mul(SHADE).mul(clamp(side.mul(-1.6), 0.0, 1.0))
    const shaded = bodied.and(worn.mycelium.greaterThan(0.5)).and(trunkLife.greaterThan(0.15)).and(trunk.sub(trunkHalf).lessThan(cast))
    const index = row.mul(STEPS).add(select(shaded, min(tone.add(1.0), 2.0), tone)).toVar()

    const out = clamp(trunk.div(trunkHalf), 0.0, 1.0).toVar()
    // 1 at a pulse's head, which `out` rounds, and 0 where its tail ends
    const charge = clamp(fract(lines.travel.mul(u.pulseRings).sub(fract(u.phase).mul(u.pulseLaps)).add(out.mul(out).mul(0.05))).sub(1 - TAIL).div(TAIL), 0.0, 1.0).toVar()

    const lane = at.y.add(ground.height.mul(0.12)).mul(LANES).toVar()
    const number = floor(lane).toVar()
    const stroke = fract(at.x.add(at.z.mul(fract(number.mul(0.618)).mul(2.0).sub(1.0))).mul(5.0).add(number.mul(0.37)))
    const near = float(1.0).sub(trunk.div(max(trunkLife.mul(px).mul(MIRRORED), 0.001)))
    const open = clamp(facing.sub(0.5).mul(3.0), 0.0, 1.0)
    const glint = night.not().or(charge.greaterThan(0.4)).and(lane.sub(number).lessThan(max(float(1.0), px.mul(0.006)).mul(LANES).div(px)).and(stroke.lessThan(min(near.mul(open).mul(0.5), 0.3)))
        .and(trunk.greaterThan(trunkHalf.add(max(px.mul(0.02), 1.5))))).and(worn.mycelium.greaterThan(0.5))
    const lip = wet.add(rank.mul(0.1)).lessThan(0.66)
    const water = select(lip, step(1.5, level).add(SLOTS.pool), select(glint, float(SLOTS.mirror), max(level, 1.0).add(SLOTS.pool)))
    index.assign(select(wet.greaterThan(0.2).and(night.not()), row.mul(STEPS).add(min(tone.add(1.0), 2.0)), index))
    const flooded = wet.greaterThan(0.5).toVar()

    const onTrunk = trunkLife.greaterThan(0.02).and(trunk.lessThan(trunkHalf)).toVar()
    const onThread = threadLife.greaterThan(select(u.pixels.greaterThan(200), float(0.3), float(0.5))).and(lines.thread.mul(px).lessThan(max(float(0.55), threadLife.mul(px).mul(THREAD).mul(u.thickness))))
    const under = onTrunk.and(bodied).and(out.mul(side).add(sqrt(out.mul(out).oneMinus()).mul(sun.z)).lessThan(0.46))
    const rim = onTrunk.and(trunkHalf.greaterThan(1.6)).and(out.greaterThan(0.6))
    const lower = select(night, rim, under).toVar()
    const faint = onTrunk.not().and(threadLife.lessThan(0.5)).toVar()
    const day = select(lower.or(level.greaterThan(0.5).and(bodied.not())), float(SLOTS.vein + 1), float(SLOTS.vein))
    const rest = select(night, float(SLOTS.vein + 2), day)
    // The tail thins toward the vein's middle
    const hot = charge.add(rank.mul(0.16)).sub(select(onTrunk.and(bodied), out.mul(out).mul(0.45), float(0.0))).toVar()
    const tail = select(hot.greaterThan(0.1).and(night), float(SLOTS.ember), rest)
    const bright = select(hot.greaterThan(0.4), select(hot.greaterThan(0.74), float(SLOTS.glow), float(SLOTS.afterglow)), tail)
    const sunk = select(night, index, row.mul(STEPS).add(level).add(1.0))
    const strand = shown.mycelium.greaterThan(0.5).and(onTrunk.or(onThread)).and(faint.not().or(flooded.not().and(index.lessThan(SLOTS.pool)).and(worn.ground.greaterThan(0.5))))
    const below = select(flooded.and(shown.pools.greaterThan(0.5)), water, select(shown.ground.greaterThan(0.5), index, float(NOTHING)))
    const shine = dot(bent, normalize(lamp.add(eye)))
    // Tighter on a big pattern, whose broad slopes would flash all at once
    const spread = min(u.groundScale, 1.0).toVar()
    return {
        index: select(strand, select(faint, sunk, bright), below).toVar(),
        glint: shine.greaterThan(spread.mul(spread).mul(-0.011).add(1.0)).and(dot(slope, slope).greaterThan(0.01)).or(relief.greaterThan(spread.oneMinus().mul(0.25).add(LIP))).and(skin.wet.greaterThan(0.5)).and(tone.lessThan(0.5)).and(level.lessThan(0.5)).and(shaded.or(strand).or(flooded).not()).and(shown.ground.greaterThan(0.5)),
    }
}
