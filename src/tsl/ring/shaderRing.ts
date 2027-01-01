import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, Vector4 } from 'three/webgpu'
import {
    Break, Discard, Fn, If, Loop, abs, atan, cameraProjectionMatrix, ceil, clamp, cross, depth, dot, exp, float, floor, fract, int, length, log,
    max, min, mix, modelViewMatrix, positionGeometry, screenCoordinate, select, smoothstep, sqrt, step, uniform, vec2,
    vec3, vec4,
} from 'three/tsl'
import { createRng, deriveSeed } from '../../rng'
import type { NF, NI, NV2, NV3 } from '../common'
import {
    FLATTEST, beyondDepth, coverThreshold, createPalette, createShadowMaterial, depthOf, gridPoint, lightPoint, paletteAt, paletteIndex, starHeight, writePalette, type Leg, type RingLens, type SceneUniforms,
} from './common'
import { createFieldUniforms } from './noise'
import { isRocky, STRANDS, braidStrands, halfHeight, innerEdge, outerEdge, tiltOf, turnsPerLoop, type Host, type RingSpec, type SheetStyle } from './spec'
import { SHADER_STYLES, braidFit, type Matter, type Style } from './styles'

// For both sides of a ring, against the style's count for one
const MOST_STEPS = 1.3
const SHADOW_STEPS = 4
// Art pixels
const SHORTEST_STEP = 3
const FLAT_STEP = 20
// Sines of the pitch: a thick ring becomes sheets over the first, and grows more solid under the second
const SHEET_TIP = 0.12
const THIN_VIEW = 0.15
// Sine of the light's height over the ring's plane, either side, where the far face's dimming eases in
const FACE_EASE = 0.1
// Most horizon radii that gravity moves a ring's edge outward
const BENT = 1

const createUniforms = () => ({
    ...createFieldUniforms(),
    width: uniform(1), density: uniform(0.5), scale: uniform(0.1), detail: uniform(0.5), texel: uniform(0.01),
    // Planet widths per art pixel, whatever the live target's cap
    artTexel: uniform(0.01),
    tiledGlints: uniform(0),
    braidBeats: uniform(0),
    winds: Array.from({ length: STRANDS }, () => uniform(new Vector4())),
    starts: Array.from({ length: STRANDS }, () => uniform(new Vector4())),
    churns: Array.from({ length: STRANDS }, () => uniform(new Vector4())),
    fit: uniform(1),
    half: uniform(0.01),
    round: uniform(0),
    settled: uniform(0),
    most: uniform(1),
    stride: uniform(1),
    sheets: uniform(0),
    along: uniform(new Vector3(1, 0, 0)),
    pole: uniform(new Vector3(0, 0, 1)),
    quad: uniform(new Vector3()),
    colors: createPalette(),
})
type RingUniforms = ReturnType<typeof createUniforms>

interface Ray {
    from: NV3
    way: NV3
    start: NF
    stop: NF
    most: NF
    stride: NF
    // Where in a step the samples sit, 0–1
    offset: NF
    // Optical depth where the walk stops; null walks it all
    needed: NF | null
    spread?: Leg['spread']
}

/* dz per planet width across the picture on the ring's midplane */
const surfaceSlope = (u: RingUniforms): NV2 =>
    u.pole.xy.negate().div(select(u.pole.z.lessThan(0.0), min(u.pole.z, -0.05), max(u.pole.z, 0.05))).toVar()

const walk = (u: RingUniforms, style: Style, { from, way, start, stop, most, stride: wanted, offset, needed, spread }: Ray) => {
    const across = cross(u.pole, u.along).toVar()
    const built = float(0.0).toVar()
    const met = float(0.0).toVar()
    const dark = float(0.5).toVar()
    const at = vec3(0.0).toVar()

    const height = dot(from, u.pole).toVar()
    const slope = dot(way, u.pole).toVar()
    // A bent path can run along the plane, and a coarser limit tilts it out of a flat ring
    const level = spread ? 1e-7 : 1e-4
    const steep = select(slope.lessThan(0.0), min(slope, -level), max(slope, level)).toVar()
    // Each ray decides alone: one along the ring's plane steps between the sheets and misses them
    const sheeted = u.sheets.greaterThan(0.5).and(abs(slope).greaterThan(SHEET_TIP)).toVar()
    const middle = height.negate().div(steep).toVar()
    const reach = u.half.div(abs(steep)).toVar()

    const flatFrom = vec2(dot(from, u.along), dot(from, across)).toVar()
    const flatWay = vec2(dot(way, u.along), dot(way, across)).toVar()
    const a = max(dot(flatWay, flatWay), 1e-5).toVar()
    const b = dot(flatFrom, flatWay).toVar()
    const c = dot(flatFrom, flatFrom).toVar()
    const rim = (radius: NF): NF => b.mul(b).sub(a.mul(c.sub(radius.mul(radius))))
    const padded = style.pad === undefined ? null : u.width.mul(style.pad).toVar()
    const outer = rim(padded ? u.inner.add(u.width).add(padded) : u.inner.add(u.width)).toVar()
    const outerHalf = sqrt(max(outer, 0.0)).toVar()
    const first = max(max(middle.sub(reach), b.negate().sub(outerHalf).div(a)), start).toVar()
    const last = min(middle.add(reach), b.negate().add(outerHalf).div(a)).toVar()
    // A wide pad can reach past the center, and squaring a negative radius cuts a false hole
    const hole = rim(padded ? max(u.inner.sub(padded), 0.0) : u.inner).toVar()
    const holeHalf = sqrt(max(hole, 0.0)).toVar()
    const holeFrom = clamp(b.negate().sub(holeHalf).div(a), first, max(first, last)).toVar()
    const holeSpan = clamp(b.negate().add(holeHalf).div(a), first, max(first, last)).sub(holeFrom).toVar()
    const path = last.sub(first).sub(holeSpan).toVar()

    If(outer.greaterThan(0.0).and(path.greaterThan(0.0)).and(first.lessThan(stop)), () => {
        const count = select(sheeted, most, clamp(ceil(path.div(wanted)), 1.0, most)).toVar()
        const stride = path.div(count).toVar()
        const place = select(count.lessThan(1.5), 0.5, offset).toVar()
        // Eased in across SHEET_TIP, so a thick ring never pops near edge-on
        const share = (style.sheeted
            ? (() => {
                const chord = min(u.half.mul(2.0).div(max(abs(steep), THIN_VIEW)), u.width.div(sqrt(max(float(1.0).sub(steep.mul(steep)), 1e-4))))
                const walkShare = stride.div(chord).toVar()
                const raySettled = clamp(abs(slope).sub(SHEET_TIP).div(0.15), 0.0, 1.0)
                return sheeted.select(mix(walkShare, float(1.0).div(count), raySettled), walkShare)
            })()
            : sheeted.select(1.0, stride.div(u.half.mul(2.0).div(max(abs(steep), THIN_VIEW))))
        ).toVar()
        const lean = surfaceSlope(u)
        const moves = spread?.map((aside) => aside.sub(way.mul(dot(aside, u.pole).div(select(steep.lessThan(0.0), min(steep, -FLATTEST), max(steep, FLATTEST))))).toVar())
        Loop({ start: int(0), end: int(count), type: 'int', condition: '<' }, ({ i }) => {
            const walked = first.add(float(i).add(place).mul(stride)).toVar()
            walked.addAssign(step(holeFrom, walked).mul(holeSpan))
            const sheet = float(0.0).toVar()
            if (style.sheeted) {
                If(sheeted, () => {
                    sheet.assign(select(steep.greaterThan(0.0), float(i), count.sub(1.0).sub(float(i))))
                    const level = sheet.add(place).div(count).mul(2.0).sub(1.0)
                    walked.assign(level.mul(u.half).sub(height).div(steep))
                })
            }
            // Cut short at full stride, so the pattern stays even across the host's edge
            If(walked.greaterThanEqual(stop), () => { Break() })
            const plane = flatFrom.add(flatWay.mul(walked)).toVar()
            const radius = length(plane).toVar()
            const outward = radius.sub(u.inner).div(u.width)
            const where = (padded ? clamp(outward, -style.pad!, 1 + style.pad!) : clamp(outward, 0.0, 1.0)).toVar()
            const lift = height.add(slope.mul(walked)).toVar()
            const rise = lift.div(u.half).toVar()
            if (style.sheeted) If(sheeted.not().and(u.round.greaterThan(0.0)), () => { sheet.assign(floor(rise.mul(0.5).add(0.5).mul(style.steps))) })
            const brim = padded ? where.mul(2.0).sub(1.0).div(1 + 2 * style.pad!) : where.mul(2.0).sub(1.0)
            const inBody = rise.mul(rise).add(brim.mul(brim).mul(u.round)).lessThan(1.0)
                .and(abs(brim).lessThan(1.0)).and(walked.greaterThanEqual(start))
            If(inBody, () => {
                // A thick ring seen face-on can put a step at radius 0
                const out = u.along.mul(plane.x).add(across.mul(plane.y)).div(max(radius, 1e-6)).toVar()
                const change = moves
                    ? vec2(dot(out, moves[0]!), dot(out, moves[1]!))
                    : vec2(out.x.add(out.z.mul(lean.x)), out.y.add(out.z.mul(lean.y)))
                const blur = max(length(change), 0.6).mul(u.texel).toVar()
                const turn = fract(select(radius.greaterThan(1e-6), atan(plane.y, plane.x), 0.0).div(2 * Math.PI).add(1.0)).toVar()
                const matter: Matter = style.matter({ radius, turn, across: where, height: rise, sheet, blur, lift, plane, shadow: !needed })
                built.addAssign(log(float(1.0).sub(clamp(matter.solid, 0.0, 0.985))).negate().mul(share).mul(matter.packed ?? 1.0))
                if (!needed) return
                If(built.greaterThanEqual(needed), () => {
                    met.assign(1.0)
                    dark.assign(matter.dark())
                    at.assign(from.add(way.mul(walked)))
                    Break()
                })
            })
        })
    })
    return { built, met, dark, at, across, middle, beyond: float(0.0), offsetTo: null }
}

const walkBent = (u: RingUniforms, style: Style, lens: RingLens, spot: NV2, ray: Pick<Ray, 'offset' | 'needed'>) => {
    const [met, dark, at, beyond] = [float(0.0).toVar(), float(0.5).toVar(), vec3(0.0).toVar(), float(0.0).toVar()]
    const steps = style.glint ? [vec3(0.0).toVar(), vec3(0.0).toVar(), vec3(0.0).toVar()] as const : null
    const edge = u.inner.add(u.width).add(style.pad === undefined ? 0.0 : u.width.mul(style.pad)).add(u.half).add(float(BENT).div(lens.scale))
    If(length(spot).lessThan(edge), () => {
        const { meets, leg: legOf } = lens.trace(spot, u.pole, u.half)
        // Named, or the walk's counter hides it; three.js's types leave `name` out
        Loop(Object.assign({ start: int(0), end: int(2), type: 'int', condition: '<' } as const, { name: 'leg' }), (({ leg }: { leg: NI }) => {
            const first = leg.equal(int(0))
            If(met.lessThan(0.5).and(meets(first)), () => {
                const { beyond: late, ...path } = legOf(first)
                const found = walk(u, style, { ...path, ...ray, most: u.most, stride: u.stride })
                If(found.met.greaterThan(0.5), () => {
                    met.assign(1.0)
                    dark.assign(found.dark)
                    at.assign(found.at)
                    beyond.assign(late)
                    steps?.forEach((step, i) => step.assign([...path.spread, path.way][i]!))
                })
            })
        }) as never)
    })
    /* Art pixels on the screen from the place that was met to one `away` from it */
    const offsetTo = steps && ((away: NV3, pixels: NF): NV2 => {
        const [outward, aside, way] = steps
        const slope = dot(way, u.pole).toVar()
        const along = way.div(select(slope.lessThan(0.0), min(slope, -FLATTEST), max(slope, FLATTEST)))
        const across = cross(u.pole, u.along)
        const onPlane = (v: NV3): NV2 => { const flat = v.sub(along.mul(dot(v, u.pole))); return vec2(dot(flat, u.along), dot(flat, across)).toVar() }
        const [e, f, d] = [onPlane(outward), onPlane(aside), onPlane(away)]
        const size = e.x.mul(f.y).sub(e.y.mul(f.x)).toVar()
        const [x, y] = [d.x.mul(f.y).sub(d.y.mul(f.x)).div(size), e.x.mul(d.y).sub(e.y.mul(d.x)).div(size)]
        const out = spot.div(max(length(spot), 1e-6))
        return out.mul(x).add(vec2(out.y.negate(), out.x).mul(y)).mul(pixels)
    })
    return { met, dark, at, beyond, offsetTo, across: cross(u.pole, u.along).toVar(), middle: float(0.0) }
}

const quadVertex = (u: RingUniforms) => Fn(() => {
    const corner = positionGeometry.xy.mul(2.0).mul(u.quad.xy)
    const side = vec2(u.along.y.negate(), u.along.x)
    const spot = u.along.xy.mul(corner.x).add(side.mul(corner.y))
    return cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(spot, 0.0, 1.0))
})()

const createView = (u: RingUniforms, scene: SceneUniforms, id: SheetStyle, ring: number): Mesh => {
    const style = SHADER_STYLES[id](u)
    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.vertexNode = quadVertex(u)
    material.fragmentNode = Fn(() => {
        const cell = floor(screenCoordinate.xy).sub(scene.origin).toVar()
        const spot = gridPoint(cell, scene.pixels).toVar()
        const threshold = coverThreshold(cell, scene.rig.ditherMode, ring).toVar()
        const needed = log(float(1.0).sub(threshold)).negate().toVar()
        // Breaks up a thick ring's steps; sheets need it only near edge-on
        const offset = mix(coverThreshold(cell.add(vec2(2.0, 1.0)), scene.rig.ditherMode, ring), 0.5, u.settled)
        const globe = scene.face ? null : scene.radius.mul(scene.radius).mul(0.99996).sub(dot(spot, spot)).toVar()
        const stop = globe ? select(globe.greaterThan(0.0), sqrt(max(globe, 0.0)).negate(), scene.depth)
            : starHeight(scene, cell).negate()
        const bent = scene.lens && scene.bent
        const { met, dark, at, across, middle, beyond, offsetTo } = scene.lens && scene.bent ? walkBent(u, style, scene.lens, screenCoordinate.xy.sub(scene.origin).div(scene.pixels).sub(0.5).mul(vec2(1.0, -1.0)).toVar(), { offset, needed }) : walk(u, style, {
            from: vec3(spot, 0.0), way: vec3(0.0, 0.0, -1.0), start: scene.depth.negate(), stop,
            most: u.most, stride: u.stride, offset, needed,
        })
        If(met.lessThan(0.5), () => { Discard() })
        // A flat ring's walk leaves its middle at the rims, and there the rings of two stars in one plane swap
        depth.assign(depthOf(scene, scene.share ? select(u.round.lessThan(0.001).and(abs(u.pole.z).greaterThanEqual(FLATTEST)), middle.negate(), at.z) : bent ? beyondDepth(scene.depth, beyond, at.z) : at.z)).toStack()

        const out = at.div(max(length(at), 1e-6)).toVar()
        const flatAt = u.along.mul(dot(at, u.along)).add(across.mul(dot(at, across))).toVar()
        const flat = flatAt.div(max(length(flatAt), 1e-6))
        const shell = at.sub(flat.mul(u.inner.add(u.width.mul(0.5)))).div(u.width.mul(0.5)).toVar()
        const lean = surfaceSlope(u)
        const lit = lightPoint(cell, at, scene, lean, (toLight, toHandle) => {
            // Above 0 on the face the viewer sees. By the handle, because the light snaps as it crosses the plane.
            const above = dot(toHandle, u.pole).mul(select(u.pole.z.lessThan(0.0), -1.0, 1.0))
            const farSide = float(1.0).sub(smoothstep(-FACE_EASE, FACE_EASE, above))
            return float(0.34).sub(dot(out, toLight).mul(0.2)).add(farSide.mul(0.1)).sub(dot(shell, toLight).mul(u.round).mul(0.3))
        }, style)
        const rawIndex = style.pick?.(dark, lit.distance) ?? paletteIndex(lit.distance.add(dark.sub(0.5).mul(0.62)))
        const index = style.glint
            ? select(style.glint({ at, offsetTo, across, cell, frag: floor(screenCoordinate.xy), tiled: u.tiledGlints, dark, lean, rank: lit.rank, scene }).greaterThan(0.5), float(0.0), rawIndex)
            : rawIndex
        return vec4(lit.shade(paletteAt(u.colors, clamp(index, 0.0, 5.0)).xyz), 1.0)
    })()
    const mesh = new Mesh(new PlaneGeometry(1, 1), material)
    mesh.frustumCulled = false
    mesh.name = `Ring ${ring + 1}`
    return mesh
}

/* One hard, dithered channel per light. coverOf: the share of a light that the ring stops, 0–1. */
export const createShadow = (scene: SceneUniforms, ring: number, coverOf: (point: NV3, toLight: NV3, reach: NF) => NF): Mesh => {
    const material = createShadowMaterial()
    material.fragmentNode = Fn(() => {
        const cell = floor(screenCoordinate.xy).sub(scene.origin).toVar()
        const spot = gridPoint(cell, scene.pixels).toVar()
        const bulge = scene.radius.mul(scene.radius).sub(dot(spot, spot)).toVar()
        If(bulge.lessThanEqual(0.0), () => { Discard() })
        const point = vec3(spot, sqrt(max(bulge, 0.0))).toVar()
        const threshold = coverThreshold(cell, scene.rig.ditherMode, ring).toVar()
        const shade = scene.lights.map((light, i) => {
            const dark = float(0.0).toVar()
            const toward = light.sub(point).toVar()
            const reach = max(length(toward), 1e-4).toVar()
            const toLight = toward.div(reach).toVar()
            const facing = dot(point, toLight).toVar()
            If(scene.rig.slots[i]!.place.z.greaterThan(0.0).and(facing.greaterThan(0.0)), () => {
                const cover = coverOf(point, toLight, reach).mul(smoothstep(0.0, 0.12, facing))
                dark.assign(step(threshold, cover))
            })
            return dark
        })
        return vec4(shade[0]!, shade[1]!, shade[2]!, 1.0)
    })()
    const mesh = new Mesh(new PlaneGeometry(1, 1), material)
    mesh.frustumCulled = false
    mesh.name = `Ring ${ring + 1} shadow`
    return mesh
}

export type AfterBuilds = (meshes: readonly Mesh[], free: () => void) => void
export const createViews = <Id extends string>(
    scene: SceneUniforms, afterBuilds: AfterBuilds, viewOf: (id: Id, scene: SceneUniforms) => Mesh, shadowOf: (id: Id) => Mesh,
) => {
    const solo = { ...scene, peerShadows: [], bent: false }
    const built = new Map<string, { view: Mesh, shadow: Mesh, peers: SceneUniforms['peerShadows'] }>()
    const shadows = new Map<Id, Mesh>()
    const free = (mesh: Mesh): void => {
        mesh.geometry.dispose()
        ;(mesh.material as MeshBasicNodeMaterial).dispose()
    }
    return {
        meshes: (style: Id, peers: boolean): { view: Mesh, shadow: Mesh } => {
            const key = peers ? style + '-peers' : style
            let meshes = built.get(key)
            const source = peers ? scene : solo
            if (meshes?.peers !== source.peerShadows) {
                if (meshes) {
                    const { view } = meshes
                    view.visible = false
                    afterBuilds([view], () => {
                        view.removeFromParent()
                        free(view)
                    })
                }
                const shadow = shadows.get(style) ?? shadowOf(style)
                shadows.set(style, shadow)
                // A pending shader must keep the caster list it started with
                meshes = { view: viewOf(style, { ...source }), shadow, peers: source.peerShadows }
                built.set(key, meshes)
            }
            return meshes
        },
        all: (): { view: Mesh, shadow: Mesh }[] => [...built.values()],
        dispose: (): void => {
            for (const shadow of shadows.values()) free(shadow)
            for (const { view } of built.values()) free(view)
        },
    }
}

export const createShaderRing = (scene: SceneUniforms, slot: number, afterBuilds: AfterBuilds) => {
    const u = createUniforms()
    const styles = Object.fromEntries(Object.entries(SHADER_STYLES).map(([id, create]) => [id, create(u)])) as Record<SheetStyle, Style>
    const cover = (style: Style, start: NF, point: NV3, toLight: NV3, reach: NF): NF => float(1.0).sub(exp(walk(u, style, {
        from: point, way: toLight, start, stop: reach, most: min(u.most, SHADOW_STEPS), stride: u.stride.mul(1.5), offset: float(0.5), needed: null,
    }).built.negate()))
    const views = createViews<SheetStyle>(scene, afterBuilds, (id, seen) => createView(u, seen, id, slot),
        (id) => createShadow(scene, slot, (point, toLight, reach) => cover(SHADER_STYLES[id](u), float(0.0), point, toLight, reach)))
    let lastBraid = ''
    let lastFit = ''
    return {
        ...views,
        shadePeer: (style: SheetStyle, cell: NV2, point: NV3, toLight: NV3, reach: NF): NF => {
            const threshold = coverThreshold(cell, scene.rig.ditherMode, slot).toVar()
            return step(threshold, cover(styles[style], u.artTexel.mul(0.5), point, toLight, reach))
        },
        /* `fragments` spans the planet; a capped live target makes it fewer than the art pixels */
        write: (ring: RingSpec, host: Host, stretch: number, fragments: number, tiled = false): void => {
            if (isRocky(ring.style) || ring.style === 'disk') return
            u.tiledGlints.value = Number(tiled)
            const { along, pole } = tiltOf(ring, host)
            const half = halfHeight(ring, host)
            u.seed.value = deriveSeed(ring.seed, 11)
            u.inner.value = innerEdge(ring, host)
            u.width.value = ring.width
            u.turns.value = turnsPerLoop(ring.speed, host) * stretch
            u.density.value = ring.density
            u.scale.value = ring.scale
            u.detail.value = ring.detail
            u.texel.value = 1 / fragments
            u.artTexel.value = 1 / host.pixels
            u.half.value = half
            u.round.value = Math.min(1, ring.thickness * 4)
            u.along.value.set(...along)
            u.pole.value.set(...pole)
            const tip = Math.abs(pole[2])
            const level = Math.sqrt(1 - tip * tip)
            const outer = outerEdge(ring, host)
            u.quad.value.set(outer + half + 2 / fragments, outer * tip + half * level + 2 / fragments, 0)
            // The far half arches up to this, and the near half's second image as low
            if (scene.lens?.bends()) {
                u.quad.value.x += BENT / scene.lens.scale.value
                u.quad.value.y = Math.min(u.quad.value.x, scene.lens.arch(outer + half, tip) + half + 2 / fragments)
            }
            const { steps, sheeted } = styles[ring.style]
            const sheets = !!sheeted && ring.thickness > 0 && tip > SHEET_TIP
            u.sheets.value = sheets ? 1 : 0
            u.settled.value = sheets ? Math.min(1, Math.max(0, (tip - SHEET_TIP) / 0.15)) : 0
            const side = Math.min(2 * half / Math.max(tip, 1e-4), ring.width / Math.max(level, 1e-4))
            if (ring.thickness > 0) {
                u.most.value = sheets ? steps : Math.round(steps * MOST_STEPS)
                u.stride.value = Math.max(side / steps, SHORTEST_STEP / fragments)
            } else {
                u.most.value = Math.max(1, Math.min(6, Math.ceil(side * fragments / FLAT_STEP)))
                u.stride.value = side / u.most.value * 1.001
            }
            writePalette(u.colors, ring.colors)
            if (ring.style === 'braid') {
                // Whole beats close the loop
                u.braidBeats.value = u.turns.value === 0 ? 0 : Math.round(stretch)
                const strandCount = braidStrands(ring.detail)
                const turns = u.turns.value
                const braidKey = `${ring.seed}/${strandCount}/${turns}`
                if (braidKey !== lastBraid) {
                    const { next } = createRng(deriveSeed(ring.seed, 12))
                    const churn = createRng(deriveSeed(ring.seed, 13)).next
                    const waves = [3, 5, 4, 7, 2, 6].map((wave) => ({ wave, rank: next() })).sort((a, b) => a.rank - b.rank)
                    for (let i = 0; i < STRANDS; i += 1) {
                        const wind = waves[i]!.wave
                        const wander = 1 + Math.floor(next() * 3)
                        u.winds[i]!.value.set(wind, Math.round(turns * wind), wander, Math.round(turns * wander))
                        u.starts[i]!.value.set(next(), next(), i < strandCount ? 1 : 0, 0)
                        u.churns[i]!.value.set(churn(), churn(), churn(), 0)
                    }
                    lastBraid = braidKey
                }
                const fitKey = `${ring.scale}/${ring.width}/${half}/${u.round.value}/${fragments}`
                if (fitKey !== lastFit) {
                    u.fit.value = braidFit(ring.scale, ring.width, half, u.round.value, u.texel.value)
                    lastFit = fitKey
                }
            }
        },
        setPhase: (phase: number): void => { u.phase.value = phase },
    }
}
export type ShaderRing = ReturnType<typeof createShaderRing>
