// `walk` is adapted from ring/shaderRing.ts
import {
    AlwaysDepth, BufferAttribute, BufferGeometry, CustomBlending, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusDstAlphaFactor, Vector2, Vector3, Vector4,
    type Node,
} from 'three/webgpu'
import {
    Break, Discard, Fn, If, Loop, abs, atan, clamp, cos, cross, depth, dot, float, floor, fract, int, length, log, max, min, mix, positionGeometry, pow, screenCoordinate, select,
    smoothstep, sqrt, step, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl'
import type { NF, NV2, NV3 } from '../common'
import { ditherRank } from '../lighting'
import { coverThreshold, createPalette, depthOf, gridPoint, lightPoint, paletteAt, paletteIndex, writePalette, type SceneUniforms } from '../ring/common'
import { createShadow, createViews, type AfterBuilds } from '../ring/shaderRing'
import { poseOf, type DiskRing, type Host } from '../ring/spec'
import type { DitherModeUniform } from '../lightRig'
import { DISK_FUNCTIONS } from './looks'
import { createDiskUniforms, createKit, type Look, type Matter, type Place } from './kit'
import { DISK_LOOKS, DISK_STEPS, MOST_LANES, WAVES, diskOf, slopeOf, type Disk, type DiskLookId } from './spec'

const TAU = 2 * Math.PI
// e-folds of radius, beyond any wake
const FAR = 99
// Art pixels of path where the second look starts, whole at twice that. Keyed to tilt instead, dust pops.
const SHORT_PATH = 3
// Star radii
const BURN = 0.3
const CRUMBS = [23, 34] as const
// Share of the body's width
const SPECK = 0.036
// Radii past the star's middle that the near half dithers over, so the flat corona cuts no straight edge into dust
const SEAM = 0.7
// Cover that hides a baby planet. Fixed, because a dithered one twinkles.
const HIDES = 0.7

const createUniforms = () => ({
    ...createDiskUniforms(),
    // Art pixels across the body, before a star's pulse
    pixels: uniform(128),
    slope: uniform(0.1),
    // Outer radius squared over the rounding ball's half-height squared
    roundness: uniform(1),
    // Cover per host radius of path at radius 1, with extra at a slant so dense dust reads as a wall
    bulk: uniform(1),
    // 0 face-on, 1 edge-on
    slant: uniform(0),
    haze: uniform(0),
    along: uniform(new Vector3(1, 0, 0)),
    pole: uniform(new Vector3(0, 1, 0)),
    across: uniform(new Vector3()),
    // Per host radius walked, x: across the ellipse, y: up the pole. z: 1 / x
    stride: uniform(new Vector3()),
    // x: the squared term of the ray's quadratic with the rounding ball, then with the flare. y: 1 / x
    ball: uniform(new Vector2()),
    cone: uniform(new Vector2()),
    // x: 1 / width, y: 1 / inner radius, z: 1 / slope, w: how far a tipped disk stretches an art pixel
    shares: uniform(new Vector4()),
    // 1 when a rising turn runs from `along` toward pole × along, else −1
    way: uniform(1),
    // On screen, x: half-width, y: the outer rim's half-height, z: the edge's
    outline: uniform(new Vector3()),
    // Each half's lowest and highest, along the disk's short axis on screen
    far: uniform(new Vector2()),
    near: uniform(new Vector2()),
    // xy: a planet's first art pixel from the center, y down. z: toward the viewer
    specks: uniformArray<'vec4'>(Array.from({ length: MOST_LANES }, () => new Vector4()), 'vec4'),
    planetCount: uniform(0),
    speck: uniform(2),
    crumbs: uniform(new Vector2()),
})
type Uniforms = ReturnType<typeof createUniforms>

export interface DiskHost {
    // Art pixels across the square picture
    readonly frame: NF
    // Art pixels across the body as it swells
    readonly pixels: NF
    readonly ditherMode: DitherModeUniform
    readonly cropOffset: NV2
    // From a place in the body's radii, y down. x: the surface's height toward the viewer, y: 1 where the body covers the pixel
    readonly face: (flat: NV2) => NV2
    // Half the depth the picture holds, in body widths
    readonly depth: NF
    // Body widths toward the viewer. Set, the halves leave their depth and no color.
    readonly away?: NF
}

/* Named, because nested Loop() counters are all called i */
const loop = (name: string, count: NF, body: (index: NF) => void): void => {
    const range = { start: int(0), end: int(count), type: 'int', condition: '<', name } as const
    Loop(range as Omit<typeof range, 'name'>, (inputs) => { body(float((inputs as unknown as Record<string, ReturnType<typeof int>>)[name]!)) })
}

export const UNDER = { blending: CustomBlending, blendSrc: OneMinusDstAlphaFactor, blendDst: OneFactor } as const

interface Ray {
    // Host radii from its center, y up
    readonly from: NV2
    // The walk draws between these and counts the cover it passes before `start`. Null starts at the viewer.
    readonly start: NF | null
    readonly stop: NF
    readonly offset: NF
    readonly needed: NF
    // `entry` is then where the ray meets the dust nearest to `stop`, not the first dust it meets
    readonly parted?: boolean
}

/* Both halves take the same steps, so cover adds up across the middle with no seam */
const walk = (u: Uniforms, look: Look, { gas, burns = false }: { readonly gas: boolean, readonly burns?: boolean }, { from, start, stop, offset, needed, parted = false }: Ray) => {
    const built = float(0.0).toVar()
    const met = float(0.0).toVar()
    const solid = float(0.0).toVar()
    const dark = float(0.5).toVar()
    const hot = float(0.0).toVar()
    // x: radius, y: share of the width, z: height through the flare, w: how far the walk got
    const where = vec4(0.0).toVar()
    const entry = float(1e3).toVar()

    // Disk axes: x along the ellipse, constant over the walk, y across it, z up its pole
    const own = vec3(dot(from, u.along.xy), dot(from, u.across.xy), dot(from, u.pole.xy)).toVar()
    const flat = dot(own.xy, own.xy).toVar()
    const high = own.z.mul(own.z).toVar()
    const way = u.stride.xy

    // A flattened ball rounds the outer rim, and a cylinder cuts the inner one
    const ballHalf = own.y.mul(way.x).add(u.roundness.mul(own.z).mul(way.y)).toVar()
    const outer = ballHalf.mul(ballHalf).sub(u.ball.x.mul(flat.add(u.roundness.mul(high)).sub(u.outer.mul(u.outer)))).toVar()
    // The ray meets the flare between the two roots if steeper than it, else outside them
    const flare = u.slope.mul(u.slope)
    const coneHalf = own.z.mul(way.y).sub(flare.mul(own.y).mul(way.x)).toVar()
    const spread = coneHalf.mul(coneHalf).sub(u.cone.x.mul(high.sub(flare.mul(flat)))).toVar()
    const steeper = u.cone.x.greaterThan(0.0)

    If(outer.greaterThan(0.0).and(steeper.not().or(spread.greaterThan(0.0))), () => {
        const span = vec2(ballHalf.negate()).add(vec2(-1.0, 1.0).mul(sqrt(outer))).mul(u.ball.y).toVar()
        const cone = vec2(coneHalf.mul(u.cone.y).negate()).add(vec2(-1.0, 1.0).mul(sqrt(max(spread, 0.0)).mul(abs(u.cone.y)))).toVar()
        If(steeper, () => {
            span.assign(vec2(max(span.x, cone.x), min(span.y, cone.y)))
            cone.assign(span.yy)
        })
        span.y.assign(max(span.x, span.y))
        const hollow = vec2(own.y.negate()).add(vec2(-1.0, 1.0).mul(sqrt(max(u.inner.mul(u.inner).sub(own.x.mul(own.x)), 0.0)))).mul(u.stride.z).toVar()
        // xy: the hole in the middle, zw: the stretch where a shallow ray passes over the flare
        const holes = clamp(vec4(min(hollow.x, hollow.y), max(hollow.x, hollow.y), cone), span.x, span.y).toVar()
        If(holes.z.lessThan(holes.x), () => { holes.assign(holes.zwxy) })
        // So an overlap isn't skipped twice
        holes.z.assign(max(holes.z, holes.y))
        holes.w.assign(max(holes.w, holes.z))
        const spans = holes.yw.sub(holes.xz).toVar()
        const path = span.y.sub(span.x).sub(spans.x).sub(spans.y).toVar()

        If(path.greaterThan(0.0).and(span.x.lessThan(stop)).and(span.y.greaterThan(start ?? -1e3)), () => {
            const second = clamp(path.div(u.texel.mul(SHORT_PATH)).sub(1.0), 0.0, 1.0).toVar()
            const grain = vec2(0.0).toVar()
            entry.assign(span.x)
            if (parted) {
                If(spans.x.greaterThan(0.0).and(stop.mul(2.0).greaterThan(holes.x.add(holes.y))), () => { entry.assign(holes.y) })
                If(spans.y.greaterThan(0.0).and(stop.mul(2.0).greaterThan(holes.z.add(holes.w))), () => { entry.assign(holes.w) })
            }
            loop('march', select(second.greaterThan(0.0), 2.0, 1.0), (march) => {
                const first = march.lessThan(0.5)
                // Beside a second look, the first stays at the surface, or dense dust shows the dither of `offset`
                const near = select(first, mix(0.6, 0.175, second), offset.mul(0.5).add(0.5)).toVar()
                const share = select(first, second.mul(-0.5).add(1.0), second.mul(0.5))
                const walked = span.x.add(near.mul(near).mul(path)).toVar()
                walked.addAssign(step(holes.x, walked).mul(spans.x))
                walked.addAssign(step(holes.z, walked).mul(spans.y))
                If(walked.greaterThanEqual(stop), () => { Break() })
                const deep = own.y.add(way.x.mul(walked)).toVar()
                const radius = max(length(vec2(own.x, deep)), 1e-4).toVar()
                const inverse = float(1.0).div(radius).toVar()
                const lift = own.z.add(way.y.mul(walked)).toVar()
                const at: Place = {
                    radius, lift,
                    turn: fract(atan(deep, own.x).mul(u.way).div(TAU).add(1.0)).toVar(),
                    across: clamp(radius.sub(u.inner).mul(u.shares.x), 0.0, 1.0).toVar(),
                    folds: log(radius.mul(u.shares.y)).toVar(),
                    height: clamp(lift.mul(inverse).mul(u.shares.z), -1.0, 1.0).toVar(),
                    blur: mix(1.0, u.shares.w, abs(deep).mul(inverse)).mul(u.texel).toVar(),
                }
                If(first, () => { grain.assign(look.grain(at)) })
                const matter: Matter = look.matter(at, grain)
                // The top clears the highest dither threshold, or solid dust has pinholes
                const here = clamp(gas ? matter.solid : max(matter.solid.mul(1.08), u.haze), 0.0, 0.995).toVar()
                const flame = float(0.0).toVar()
                if (burns) If(radius.lessThan(u.inner.add(BURN)), () => {
                    const inside = radius.sub(u.inner).div(BURN).toVar()
                    const torn = cos(vec2(at.turn.mul(CRUMBS[0]).add(radius.mul(2.3)).add(lift.mul(3.1)), at.turn.mul(CRUMBS[1]).sub(radius.mul(4.1)).add(lift.mul(4.3))).sub(u.crumbs).mul(TAU).add(grain.yx.mul(5.0))).toVar()
                    const left = inside.mul(1.5).add(torn.x.mul(torn.y).mul(0.45)).add(grain.x.mul(0.5)).sub(0.25).toVar()
                    here.mulAssign(smoothstep(0.0, 0.2, left))
                    flame.assign(float(1.0).sub(smoothstep(0.1, 1.0, left)).mul(float(1.0).sub(inside.mul(0.5))))
                })
                built.subAssign(log(float(1.0).sub(here)).mul(path).mul(share).mul(inverse).mul(u.bulk))
                If(built.greaterThanEqual(needed), () => {
                    // A walk that ends before `start` belongs to the other half
                    met.assign(start ? step(start, walked) : 1.0)
                    solid.assign(here)
                    dark.assign(matter.dark())
                    hot.assign(flame.add(matter.hot?.() ?? 0.0))
                    where.assign(vec4(radius, at.across, at.height, walked))
                    Break()
                })
            })
        })
    })
    return { met, solid, dark, hot, where, entry }
}

const HATCH = 0.5
type Colors = ReturnType<typeof createPalette>
const veil = (rank: NF, mode: DitherModeUniform) => {
    // Flipped bits shift an ordered dither, so cover and color never line up. Modes under 1.5 have no such order.
    const threshold = select(mode.lessThan(1.5), rank.mul(0.34).add(0.33), float(int(rank.mul(64.0)).bitXor(int(21))).add(0.5).div(64.0)).toVar()
    return { needed: log(float(1.0).sub(threshold)).negate().toVar(), offset: fract(threshold.mul(7.0)).toVar() }
}
const sideShade = (u: Uniforms, where: Node<'vec4'>): NF => {
    const lane = float(1.0).sub(where.z.mul(where.z)).mul(smoothstep(0.0, 0.3, where.y)).mul(u.density.add(0.3))
    const lit = smoothstep(0.72, 1.0, abs(where.z)).mul(0.22)
    return lane.mul(0.5).sub(lit).mul(float(1.0).sub(smoothstep(0.1, 0.6, abs(u.pole.z))))
}
const depthAt = (half: NF, z: NF): NF => half.sub(z).div(half.mul(2.0))

const OUTLINE_PARTS = 24
/* Slats, x: across, y: how far the rim bulges, z: ±1 for top and bottom. Then a square per baby planet, xy: the corner, z: 2 + its index.
   Baby planets cover the dust, so `under` reverses the order for blending that keeps what is there. */
const outlineGeometry = (under = false): BufferGeometry => {
    const angle = (i: number): number => i / OUTLINE_PARTS * Math.PI
    const slack = 1 / Math.cos(Math.PI / OUTLINE_PARTS / 2)
    const corners = Array.from({ length: OUTLINE_PARTS + 1 }, (_, i) => {
        // The bulge of the slat's inner side, so a half cut off level loses no corner
        const bulgeAt = Math.sin(angle(i + Math.sign(OUTLINE_PARTS / 2 - i))) * slack
        return [Math.cos(angle(i)) * slack, bulgeAt, 1, Math.cos(angle(i)) * slack, bulgeAt, -1]
    })
    const planets = Array.from({ length: MOST_LANES }, (_, i) => [1, 0, 2 + i, 1, 1, 2 + i, 0, 0, 2 + i, 0, 1, 2 + i])
    const strip = (first: number, quads: number): number[] => Array.from({ length: quads }, (_, i) => [0, 2, 1, 1, 2, 3].map((corner) => first + corner + 2 * i)).flat()
    const slats = strip(0, OUTLINE_PARTS)
    const squares = planets.map((_, i) => strip(corners.length * 2 + i * 4, 1))
    return new BufferGeometry()
        .setAttribute('position', new BufferAttribute(new Float32Array([...corners, ...planets].flat()), 3))
        .setIndex(under ? [...squares].reverse().concat([slats]).flat() : [slats, ...squares].flat())
}

/* As `specks`, plus w: 1 on its square, 0 elsewhere */
const planetAt = (u: Uniforms, half?: 'near' | 'far') => Fn(() => {
    const index = positionGeometry.z.sub(2.0)
    const at = u.specks.element(int(max(index, 0.0)))
    const there = index.greaterThan(-0.5).and(index.lessThan(u.planetCount.sub(0.5)))
    return vec4(at.xyz, select(half ? there.and(half === 'near' ? at.z.greaterThanEqual(0.0) : at.z.lessThan(0.0)) : there, 1.0, 0.0))
})()
/* Body radii from the center, y up */
const slatAt = (u: Uniforms, box: NV2): NV2 => {
    const rise = clamp(positionGeometry.y.mul(u.outline.y).add(u.outline.z).mul(positionGeometry.z), box.x, box.y)
    return u.along.xy.mul(positionGeometry.x.mul(u.outline.x)).add(vec2(u.along.y.negate(), u.along.x).mul(rise))
}
const onSquare = () => positionGeometry.z.greaterThan(1.5)

const createHalf = (host: DiskHost, u: Uniforms, colors: Colors, id: DiskLookId, front: boolean): Mesh => {
    const look = DISK_FUNCTIONS[id](createKit(u))
    const { gas } = DISK_LOOKS[id]
    const planet = planetAt(u, front ? 'near' : 'far')
    const raw = varying(Fn(() => {
        const spot = slatAt(u, front ? u.near : u.far)
        const square = planet.xy.add(positionGeometry.xy.mul(u.speck.mul(planet.w))).div(host.frame)
        return select(onSquare(), square, vec2(spot.x, spot.y.negate()).mul(u.pixels.div(host.frame).mul(0.5))).add(0.5)
    })()) as unknown as NV2
    const baby = varying(planet) as unknown as typeof planet
    // Both halves draw after the star, the far one under whatever is there, and rings sort against their depth
    const material = new MeshBasicNodeMaterial({ transparent: true })
    Object.assign(material, host.away ? { colorWrite: false } : front ? { depthFunc: AlwaysDepth } : UNDER)
    material.positionNode = vec3(raw.x.sub(0.5), float(0.5).sub(raw.y), 0.0)
    material.fragmentNode = Fn(() => {
        const cell = floor(raw.mul(host.frame)).toVar()
        const middle = cell.sub(host.frame.mul(0.5)).toVar()
        const spot = middle.mul(u.texel).toVar()
        const rank = ditherRank(raw, host.frame, host.ditherMode, host.cropOffset).toVar()
        const { needed, offset } = veil(rank, host.ditherMode)
        // The star's radii swell with the pulse, and the disk's do not
        const face = front ? host.face(middle.mul(2.0).div(host.pixels)).toVar() : null
        const from = vec2(spot.x, spot.y.negate())
        // Out to this radius the near half draws past the seam, so the rim outshines the corona all around
        const rim = gas ? float(0.0) : u.inner.add(offset.mul(0.8).add(0.6).mul(BURN)).toVar()
        const stop = float(1e3).toVar()
        if (face) {
            // Where the ray leaves the rim's far side. Stopping there saves the near half from walking the far one.
            const aside = dot(from, u.along.xy).toVar()
            const leaves = sqrt(max(rim.mul(rim).sub(aside.mul(aside)), 0.0)).mul(abs(u.stride.z)).sub(dot(from, u.across.xy).mul(u.stride.z))
            const seam = offset.mul(SEAM)
            const past = gas ? seam : max(seam, select(abs(aside).lessThan(rim), leaves, 0.0))
            stop.assign(select(face.y.greaterThan(0.5), face.x.mul(host.pixels).div(u.pixels).negate(), past.add(1e-4)))
        }

        // 0 is no planet, 1 its rim, 2 its core
        const speck = float(0.0).toVar()
        If(baby.w.greaterThan(0.5), () => {
            const off = middle.sub(floor(baby.xy.add(0.5))).sub(u.speck.sub(1.0).mul(0.5)).toVar()
            const far = dot(off, off).div(u.speck.mul(u.speck)).toVar()
            If(far.greaterThan(0.215), () => { Discard() })
            // A lane of the gas disk can run inside the star
            if (face) If(face.y.greaterThan(0.5).and(baby.z.lessThan(face.x.mul(host.pixels).div(u.pixels))), () => { Discard() })
            speck.assign(select(far.lessThan(0.07), 2.0, 1.0))
            stop.assign(baby.z.negate())
            needed.assign(-Math.log(1 - HIDES))
            offset.assign(0.5)
        })
        const { met, solid, dark, hot, where } = walk(u, look, { gas, burns: !gas }, { from, start: front ? null : float(0.0), stop, offset, needed })
        if (front) {
            If(where.w.greaterThan(offset.mul(SEAM)).and(where.x.greaterThan(rim)), () => { met.assign(0.0) })
        }
        If(met.lessThan(0.5).and(speck.lessThan(0.5)), () => { Discard() })
        const tall = select(met.lessThan(0.5), baby.z, where.w.negate()).mul(0.5)
        depth.assign(depthAt(host.depth, host.away ? tall.add(host.away) : tall)).toStack()
        if (host.away) return vec4(0.0)

        const light = pow(u.inner.div(max(where.x, 0.05)), 1.15).toVar()
        const heat = light.mul(0.8).add(0.1).sub(dark.sub(0.5).mul(0.55)).add(hot).toVar()
        if (!gas) heat.subAssign(sideShade(u, where))
        if (face) If(face.y.greaterThan(0.5), () => {
            const dense = smoothstep(0.3, 0.6, solid.mul(u.slant.add(1.0)).add(dark.sub(0.5).mul(0.25)).add(u.haze))
            heat.assign(gas ? heat.mul(0.75).add(0.1) : mix(heat, mix(0.62, min(heat, 0.06), dense).add(hot.mul(0.4)), smoothstep(0.0, 0.45, face.x)))
        })
        const color = paletteAt(colors, floor(float(1.0).sub(clamp(heat, 0.0, 0.999)).mul(DISK_STEPS).add(rank.sub(0.5).mul(HATCH))).toVar()).xyz.toVar()
        If(met.lessThan(0.5), () => {
            const over = face ? face.y.greaterThan(0.5) : null
            const lit = select(speck.greaterThan(1.5), colors[0]!.xyz, colors[1]!.xyz)
            color.assign(over ? select(over, colors[DISK_STEPS - 1]!.xyz, lit) : lit)
        })
        return vec4(color, 1.0)
    })()
    const mesh = new Mesh(outlineGeometry(!front), material)
    mesh.frustumCulled = false
    mesh.name = `Disk, ${front ? 'near' : 'far'} half`
    return mesh
}

/* Lowest and highest, on the screen's short axis, of the cross-section's near (side 1) or far (−1) part, and `past` the middle */
export const extent = (wide: number, tall: number, pitch: number, side: 1 | -1, past: number): readonly [number, number] => {
    // Signed, since pitch can pass face-on
    const [level, pole] = [Math.cos(pitch), Math.sin(pitch)]
    const corners = [[-wide, -tall], [wide, -tall], [wide, tall], [-wide, tall]] as const
    const depthOf = ([flat, high]: readonly [number, number]): number => (high * pole - flat * level) * side + past
    const kept: (readonly [number, number])[] = []
    corners.forEach((from, i) => {
        const to = corners[(i + 1) % 4]!
        const [d, e] = [depthOf(from), depthOf(to)]
        if (d >= 0) kept.push(from)
        if (d * e < 0) kept.push([from[0] + (to[0] - from[0]) * d / (d - e), from[1] + (to[1] - from[1]) * d / (d - e)])
    })
    const rises = kept.map(([flat, high]) => high * level + flat * pole)
    return [Math.min(...rises), Math.max(...rises)]
}

/* Only the sign of `spin` counts */
export interface DiskPose { readonly turned: number, readonly pitch: number, readonly spin: number }

const createWriter = (u: Uniforms, whole: boolean) => {
    const speckSlots = u.specks.array as Vector4[]
    return (disk: Disk, { turned, pitch, spin }: DiskPose, pixels: number, phase: number): void => {
        const { knobs, inner, outer, lanes } = disk
        const [flat, up] = [Math.cos(pitch), Math.sin(pitch)]
        u.along.value.set(Math.cos(turned), -Math.sin(turned), 0)
        u.pole.value.set(Math.sin(turned) * flat, Math.cos(turned) * flat, up)
        u.way.value = (knobs.speed < 0 ? -1 : 1) * (spin < 0 ? -1 : 1)
        u.seed.value = disk.seed
        u.pixels.value = pixels
        u.texel.value = 2 / pixels
        u.inner.value = inner
        u.outer.value = outer
        const slope = slopeOf(disk, pixels)
        const roundness = (0.62 / slope) ** 2
        u.slope.value = slope
        u.roundness.value = roundness
        u.slant.value = 1 - Math.abs(up)
        u.haze.value = 0.3 * Math.max(0, u.slant.value - 0.75) / 0.25 * Math.min(1, disk.knobs.density / 0.2)
        u.bulk.value = (1 + 5 * u.slant.value) / (2 * slope)
        u.across.value.crossVectors(u.pole.value, u.along.value)
        // Kept off 0, where the ray never crosses
        const off0 = (value: number, least: number): number => (value < 0 ? Math.min(value, -least) : Math.max(value, least))
        const [over, climb] = [off0(-u.across.value.z, 3e-3), off0(-up, 1e-4)]
        const [ball, cone] = [over * over + roundness * climb * climb, off0(climb * climb - slope * slope * over * over, 1e-5)]
        u.stride.value.set(over, climb, 1 / over)
        u.ball.value.set(ball, 1 / ball)
        u.cone.value.set(cone, 1 / cone)
        u.shares.value.set(1 / (outer - inner), 1 / inner, 1 / slope, Math.min(1 / Math.max(Math.abs(up), 1e-4), 20))
        u.density.value = knobs.density
        u.detail.value = knobs.detail
        u.gaps.value = knobs.gaps
        u.arms.value = knobs.arms
        u.winding.value = disk.winding
        const speed = Math.abs(knobs.speed)
        u.turns.value = speed * (inner + outer) / 2 / inner
        u.armTurns.value = knobs.arms ? disk.armSteps / knobs.arms : speed
        const share = (value: number): number => value - Math.floor(value)
        // At exactly 1, a GPU may round `phase` times a whole number a little off, and a fine pattern shows it
        u.phase.value = share(phase)
        u.armPhase.value = share(disk.armSteps * phase)
        u.crumbs.value.fromArray(CRUMBS.map((teeth) => share(Math.round(u.turns.value * teeth) * phase)))
        u.waves.value.fromArray(disk.waves.map((start, i) => share(start - share(Math.round(u.armTurns.value * WAVES[i]!) * phase))))

        // A closed lane is a million half-widths away, wherever the eye looks
        const [radii, sharpness] = [lanes.map(({ radius, open }) => (open ? radius : 1e3)), lanes.map(({ half, open }) => (open ? 1 / half : 1e3))]
        u.laneRadii.value.fromArray(radii)
        u.laneSharpness.value.fromArray(sharpness)
        u.fifthLane.value.set(radii[4]!, sharpness[4]!)
        const [folds, turns] = [Array<number>(MOST_LANES).fill(FAR), Array<number>(MOST_LANES).fill(0)]
        u.planetCount.value = knobs.planets
        u.speck.value = Math.max(1, Math.round(pixels * SPECK))
        for (let i = 0; i < knobs.planets; i += 1) {
            const { radius, start, laps } = lanes[i]!
            const turn = share(share(laps * phase) + start)
            folds[i] = Math.log(radius / inner)
            turns[i] = turn
            const angle = turn * TAU * u.way.value
            const [x, away] = [Math.cos(angle) * radius, Math.sin(angle) * radius]
            const at = new Vector2(x, away * up).rotateAround(new Vector2(), -turned)
            const cell = (value: number): number => Math.floor(value * pixels / 2 - (u.speck.value - 1) / 2 + 0.5)
            speckSlots[i]!.set(cell(at.x), cell(-at.y), -away * flat, 0)
        }

        u.babyFolds.value.fromArray(folds)
        u.babyTurns.value.fromArray(turns)
        u.fifthBaby.value.set(folds[4]!, turns[4]!)

        const margin = (2 + u.speck.value) * u.texel.value
        const past = whole ? 2 * outer : disk.gas ? SEAM : Math.max(SEAM, inner + 1.4 * BURN)
        for (const [box, side] of [[u.far, -1], [u.near, 1]] as const) {
            const [low, high] = extent(outer, outer * slope, pitch, side, side > 0 ? past : 0)
            box.value.set(low - margin, high + margin)
        }
        u.outline.value.set(outer + margin, outer * Math.abs(up), outer * slope * Math.abs(flat) + margin)
    }
}

export const createStarDisk = (host: DiskHost) => {
    const u = createUniforms()
    const colors = Array.from({ length: DISK_STEPS }, () => uniform(new Vector4(1, 1, 1, 1)))
    return {
        meshes: (id: DiskLookId) => ({ far: createHalf(host, u, colors, id, false), near: createHalf(host, u, colors, id, true) }),
        paint: (hexes: readonly string[]): void => { writePalette(colors, hexes) },
        write: createWriter(u, false),
    }
}

const createWhole = (u: Uniforms, colors: Colors, scene: SceneUniforms, id: DiskLookId, ring: number): Mesh => {
    const look = DISK_FUNCTIONS[id](createKit(u))
    const { gas } = DISK_LOOKS[id]
    const planet = planetAt(u)
    const baby = varying(planet) as unknown as typeof planet
    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = Fn(() => {
        // A cell of slack, since the planet's center can fall inside a cell
        const square = planet.xy.add(positionGeometry.xy.mul(u.speck.add(2.0)).sub(1.0).mul(planet.w)).div(u.pixels)
        return vec3(select(onSquare(), vec2(square.x, square.y.negate()), slatAt(u, u.near).mul(0.5)), 0.0)
    })()
    material.fragmentNode = Fn(() => {
        const cell = floor(screenCoordinate.xy).sub(scene.origin).toVar()
        const from = gridPoint(cell, scene.pixels).mul(2.0).toVar()
        const { needed, offset } = veil(ditherRank(cell.add(0.5).div(scene.pixels), scene.pixels, scene.rig.ditherMode).toVar(), scene.rig.ditherMode)
        const bulge = scene.share ? null : float(0.99996).sub(dot(from, from)).toVar()
        const stop = (bulge ? select(bulge.greaterThan(0.0), sqrt(max(bulge, 0.0)).negate(), 1e3) : float(1e3)).toVar()
        const speck = float(0.0).toVar()
        If(baby.w.greaterThan(0.5), () => {
            const off = floor(cell.sub(scene.pixels.mul(0.5))).sub(floor(baby.xy.add(0.5))).sub(u.speck.sub(1.0).mul(0.5)).toVar()
            const far = dot(off, off).div(u.speck.mul(u.speck)).toVar()
            If(far.greaterThan(0.215).or(baby.z.lessThan(stop.negate())), () => { Discard() })
            speck.assign(select(far.lessThan(0.07), 2.0, 1.0))
            stop.assign(baby.z.negate())
            needed.assign(-Math.log(1 - HIDES))
            offset.assign(0.5)
        })
        const { met, dark, hot, where, entry } = walk(u, look, { gas }, { from, start: null, stop, offset, needed, parted: scene.share !== undefined })
        const bare = met.lessThan(0.5).toVar()
        If(bare.and(speck.lessThan(0.5)), () => { Discard() })
        const at = vec3(from.mul(0.5), select(bare, baby.z, where.w.negate()).mul(0.5)).toVar()
        // A baby planet sorts ahead of the dust it is in, or the dither cuts into it
        depth.assign(depthOf(scene, select(bare, max(at.z, entry.mul(-0.5)), at.z))).toStack()
        const out = at.div(max(length(at), 1e-6)).toVar()
        const lean = u.pole.xy.negate().div(select(u.pole.z.lessThan(0.0), min(u.pole.z, -0.05), max(u.pole.z, 0.05)))
        const lit = lightPoint(cell, at, scene, lean, (toLight, toHandle) => {
            // Mirrors farSide in ring/shaderRing.ts
            const above = dot(toHandle, u.pole).mul(select(u.pole.z.lessThan(0.0), -1.0, 1.0))
            return float(0.34).sub(dot(out, toLight).mul(0.2)).add(float(1.0).sub(smoothstep(-0.1, 0.1, above)).mul(0.1)).sub(dot(u.pole, toLight).mul(where.z).mul(0.12))
        }, {})
        const shade = dark.sub(0.5).mul(0.62).sub(hot.mul(0.25)).toVar()
        if (!gas) shade.addAssign(sideShade(u, where).mul(0.5))
        If(bare, () => { shade.assign(select(speck.greaterThan(1.5), -0.34, -0.17)) })
        return vec4(lit.shade(paletteAt(colors, clamp(paletteIndex(lit.distance.add(shade)), 0.0, 5.0)).xyz), 1.0)
    })()
    const mesh = new Mesh(outlineGeometry(), material)
    mesh.frustumCulled = false
    mesh.name = `Ring ${ring + 1}, Disk`
    return mesh
}

/* Share of a light the disk stops, 0–1, from one look where the ray crosses the midplane */
const coverAlong = (u: Uniforms, look: Look, start: NF, from: NV3, way: NV3, reach: NF): NF => {
    const steep = dot(way, u.pole).toVar()
    const walked = dot(from, u.pole).negate().div(select(steep.lessThan(0.0), min(steep, -1e-4), max(steep, 1e-4))).toVar()
    const at = from.add(way.mul(walked)).mul(2.0).toVar()
    const radius = max(length(at), 1e-4).toVar()
    const cover = float(0.0).toVar()
    If(walked.greaterThan(start).and(walked.lessThan(reach)).and(radius.greaterThan(u.inner)).and(radius.lessThan(u.outer)), () => {
        // Firefox's WebGPU validator (naga) rejects abs() of a bare constant, so this stays a variable
        const level = float(0.0).toVar()
        const place: Place = {
            radius, lift: level, height: level, blur: u.texel,
            turn: fract(atan(dot(at, cross(u.pole, u.along)), dot(at, u.along)).mul(u.way).div(TAU).add(1.0)).toVar(),
            across: radius.sub(u.inner).mul(u.shares.x).toVar(), folds: log(radius.mul(u.shares.y)).toVar(),
        }
        const { solid } = look.matter(place, look.grain(place).toVar())
        cover.assign(float(1.0).sub(pow(float(1.0).sub(clamp(solid, 0.0, 0.985)), min(float(1.0).div(abs(steep)), 4.0))))
    })
    return cover
}

export const createPlanetDisk = (scene: SceneUniforms, slot: number, afterBuilds: AfterBuilds) => {
    const u = createUniforms()
    const colors = createPalette()
    const write = createWriter(u, true)
    const lookOf = (id: DiskLookId): Look => DISK_FUNCTIONS[id](createKit(u))
    return {
        ...createViews<DiskLookId>(scene, afterBuilds, (id, seen) => createWhole(u, colors, seen, id, slot),
            (id) => createShadow(scene, slot, (point, toLight, reach) => coverAlong(u, lookOf(id), float(0.0), point, toLight, reach))),
        shadePeer: (id: DiskLookId, cell: NV2, point: NV3, toLight: NV3, reach: NF): NF =>
            step(coverThreshold(cell, scene.rig.ditherMode, slot).toVar(), coverAlong(u, lookOf(id), u.texel.mul(0.25), point, toLight, reach)),
        /* `fragments` as in shaderRing.ts, `phase` in the host's loops */
        write: (ring: DiskRing, host: Host, fragments: number, phase: number): void => {
            write(diskOf(ring, host), { ...poseOf(ring, host), spin: host.turns }, fragments, phase)
            writePalette(colors, ring.colors)
        },
    }
}
export type PlanetDisk = ReturnType<typeof createPlanetDisk>
