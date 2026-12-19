import { MeshBasicNodeMaterial, Vector3, Vector4, type Mesh } from 'three/webgpu'
import {
    Fn, If, Loop, abs, asin, atan, clamp, cos, cross, dot, exp2, float, floor, fract, length, max, min, mix, mod, select, sign, sin, smoothstep,
    sqrt, uint, uniform, vec2, vec3, vec4,
} from 'three/tsl'
import { createRng, deriveSeed } from '../../rng'
import { pixelize, planetUv, type NF, type NV2, type NV3 } from '../common'
import { createDiscMesh } from '../discMesh'
import { createLighting } from '../lighting'
import { createLightRig } from '../lightRig'
import type { GasKnobs } from '../planets/gasGiantSpec'
import { hashCell, solidNoise } from './gasNoise'

// Noise cells per planet radius at Scale 1
const CLOUD_CELLS = 2.7
const OCTAVES = 3
const ROUGHNESS = 0.7
const VORTEX_CELLS = 2.1
// Cell widths: a vortex stays inside its cell, so no neighbor is ever read.
const VORTEX_RADIUS = 0.4
// Planet radii
const STORM_RADIUS = 0.36
const STORM_STRETCH = 1.65
// Radians at the center of a storm
const STORM_TURN = 7.0
const OVAL_TURN = 6.0
// Storm radii where the parting air dies out; it stays inside the oval's slot.
const OVAL_REACH = 1.7
// How many times farther across the band a storm's inside draws its air from, so more of the band winds in
const PULL = 1.5

export const createGasUniforms = () => ({
    pixels: uniform(100.0),
    rotation: uniform(0.0),
    rig: createLightRig(true),
    // Radians the planet has turned
    turn: uniform(0.0),
    tip: uniform(0.0),
    salt: uniform(1, 'uint'),
    bands: uniform(9.0),
    // Two bands make one light and dark pair, so 0–2 covers every start.
    bandShift: uniform(0.0),
    banding: uniform(0.6),
    curl: uniform(0.5),
    cells: uniform(new Vector3(1, 1, 1)),
    octaves: uniform(OCTAVES, 'int'),
    // Evens out the swing of any octave count
    gain: uniform(1.0),
    swirl: uniform(0.5),
    vortexCells: uniform(VORTEX_CELLS),
    // 1 − Cover
    coverThreshold: uniform(0.5),
    // Half the width of the step from cloud top to deep, in tone
    soft: uniform(0.4),
    // 0 to 1 over the upper half of Contrast: the light skips the second color, which then only outlines the clouds.
    crisp: uniform(0.0),
    // Share of a color step that dithers
    hatch: uniform(0.4),
    haze: uniform(0.0),
    stormSize: uniform(0.0),
    stormAt: uniform(new Vector3(0, 0, 1)),
    stormEast: uniform(new Vector3(1, 0, 0)),
    stormNorth: uniform(new Vector3(0, -1, 0)),
    ovals: uniform(0.0),
    pole: uniform(0.0),
    poleSides: uniform(0.0),
    colors: Array.from({ length: 8 }, () => uniform(new Vector4(1, 1, 1, 1))),
})
export type GasUniforms = ReturnType<typeof createGasUniforms>

export const reseedGas = (u: GasUniforms, seed: number): void => {
    u.salt.value = deriveSeed(seed, 22)
    u.bandShift.value = 2 * createRng(deriveSeed(seed, 23)).next()
}

/* Scale and Detail are the shared knobs. */
export const writeGas = (u: GasUniforms, spec: GasKnobs, scale: number, detail: number): void => {
    u.bands.value = spec.bands
    u.banding.value = spec.banding
    u.curl.value = spec.curl
    const cells = CLOUD_CELLS / scale
    const along = cells / (1 + 4 * spec.streaks)
    u.cells.value.set(along, cells * (1 + 1.2 * spec.streaks), along)
    const octaves = Math.max(1, OCTAVES + detail)
    u.octaves.value = octaves
    u.gain.value = 0.58 / Math.sqrt(Array.from({ length: octaves }, (_, i) => ROUGHNESS ** (2 * i)).reduce((sum, power) => sum + power, 0))
    u.swirl.value = spec.swirls * 5
    u.vortexCells.value = VORTEX_CELLS / spec.swirlSize
    u.soft.value = 0.55 * (0.03 / 0.55) ** spec.contrast
    u.crisp.value = Math.max(0, 2 * spec.contrast - 1)
    u.hatch.value = 0.5 * (1 - spec.contrast)
    u.haze.value = spec.haze
    u.stormSize.value = spec.storm && 0.06 + spec.storm * STORM_RADIUS
    const [lat, lon] = [spec.stormLat * Math.PI / 180, spec.stormLon * Math.PI / 180]
    u.stormAt.value.set(Math.cos(lat) * Math.sin(lon), -Math.sin(lat), Math.cos(lat) * Math.cos(lon))
    u.stormEast.value.set(Math.cos(lon), 0, -Math.sin(lon))
    u.stormNorth.value.set(-Math.sin(lat) * Math.sin(lon), -Math.cos(lat), -Math.sin(lat) * Math.cos(lon))
    u.ovals.value = spec.ovals
    u.pole.value = spec.pole && 0.12 + 0.55 * spec.pole
    u.poleSides.value = spec.poleSides
}

const turnAround = (offset: NV3, normal: NV3, angle: NF): NV3 => offset.mul(cos(angle)).add(cross(normal, offset).mul(sin(angle)))

// Value noise shows its grid where the grid lines up with the bands, so every octave reads it at a slant.
const askew = (at: NV3): NV3 => vec3(
    dot(at, vec3(0.64, 0.48, -0.6)), dot(at, vec3(-0.6, 0.8, 0.0)), dot(at, vec3(0.48, 0.36, 0.8)),
)

export const createGasCloudsLayer = (u: GasUniforms): Mesh => {
    const salted = (step: number) => u.salt.add(uint(step * 0x10001))

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, u.pixels).toVar()
        const light = createLighting(uv, raw, u.pixels, u.rig, 'plain')
        const flat = uv.mul(2.0).sub(1.0).toVar()
        const out = vec4(0.0).toVar()
        If(dot(flat, flat).lessThan(0.99996), () => {
            const c = cos(u.rotation)
            const s = sin(u.rotation)
            const level = vec3(flat.x.mul(c).sub(flat.y.mul(s)), flat.x.mul(s).add(flat.y.mul(c)), sqrt(float(1.0).sub(dot(flat, flat)))).toVar()
            const back = level.y.mul(sin(u.tip)).add(level.z.mul(cos(u.tip))).toVar()
            const spot = vec3(
                level.x.mul(cos(u.turn)).sub(back.mul(sin(u.turn))),
                level.y.mul(cos(u.tip)).sub(level.z.mul(sin(u.tip))),
                level.x.mul(sin(u.turn)).add(back.mul(cos(u.turn))),
            ).toVar()

            const line = (at: NF, salt: number): NF => hashCell(vec3(at, 7.0, 3.0), salted(salt)).x
            const baseOf = (height: NF): NF => asin(height.clamp(-1.0, 1.0)).div(Math.PI).add(0.5).mul(u.bands).add(u.bandShift)
            /* Bands of uneven width: the rungs added to `base`, and their slope. The sway climbs slower than the count, so none folds back. */
            const swayOf = (base: NF): NV2 => {
                const sway = base.mul(0.8).toVar()
                const cell = floor(sway).toVar()
                const part = sway.sub(cell).toVar()
                const low = line(cell, 20).toVar()
                const high = line(cell.add(1.0), 20).toVar()
                return vec2(mix(low, high, part.mul(part).mul(float(3.0).sub(part.mul(2.0)))).sub(0.5), high.sub(low).mul(part).mul(float(1.0).sub(part)).mul(4.8)).mul(0.8)
            }

            // From the great storm's center, in its radii: across, and toward north
            const inRadii = (at: NV3): NV2 => vec2(dot(at, u.stormEast).div(STORM_STRETCH), dot(at, u.stormNorth)).div(max(u.stormSize, 0.0001))
            // atan(0, 0) has no set answer, and the pole itself asks for it, so z steps away from zero on its own side.
            const longitude = atan(spot.x, spot.z.add(select(spot.z.lessThan(0.0), float(-0.000001), float(0.000001))))
            // Storms move the point every later read samples, so bands, grain, and swirls all wind into them.
            const moved = vec3(spot).toVar()
            // A storm's pull on `deep`: its core toward the tone, its broken rim toward dark. Overlapping storms blend.
            const core = float(0.0).toVar()
            const rim = float(0.0).toVar()
            const toneSum = vec2(0.0).toVar()
            const tint = float(-1.0).toVar()
            const mark = (inside: NF, collar: NF, tone: NF, tinted: NF): void => {
                core.assign(max(core, inside))
                rim.assign(max(rim, collar))
                toneSum.addAssign(vec2(tone.mul(inside), inside))
                tint.assign(max(tint, tinted))
            }
            const across = sqrt(max(float(1.0).sub(spot.y.mul(spot.y)), 0.000001)).toVar()
            // Moves the point by rungs along its band (east) and across it toward +y
            const shift = (east: NF, rise: NF): void => {
                const toRise = vec3(spot.x.mul(spot.y).negate().div(across), across, spot.z.mul(spot.y).negate().div(across))
                moved.addAssign(toRise.mul(rise).add(vec3(spot.z, 0.0, spot.x.negate()).div(across).mul(east)).mul(Math.PI).div(u.bands))
            }
            /* Where a spot at `at`, in storm radii, samples from: the inside turns and the air parts around it, both zero by `reach`.
               `r` is the radius after the uneven edge. */
            const whirl = (at: NV2, amount: NF, turn: NF, reach: number, r: NF): NV2 => {
                const out = vec2(at).toVar()
                If(r.lessThan(1.0), () => {
                    const fall = float(1.0).sub(r.mul(r)).toVar()
                    const angle = turn.mul(fall).mul(fall).toVar()
                    const pulled = vec2(at.x, at.y.mul(fall).mul(PULL)).toVar()
                    out.assign(vec2(pulled.x.mul(cos(angle)).sub(pulled.y.mul(sin(angle))), pulled.x.mul(sin(angle)).add(pulled.y.mul(cos(angle)))))
                }).Else(() => {
                    out.assign(vec2(at.x, at.y.sub(at.y.div(r.mul(r)).mul(smoothstep(1.0, reach, r).oneMinus()))))
                })
                return mix(at, out, amount)
            }

            If(u.ovals.greaterThan(0.0), () => {
                const lon = longitude.toVar()
                const base = baseOf(spot.y).toVar()
                const sway = swayOf(base).toVar()
                const here = base.add(sway.x).toVar()
                const edge = floor(here.add(0.5)).toVar()
                const fromEdge = here.sub(edge).toVar()
                // Ovals keep their shape where the sway spreads a band; where it squeezes one they flatten, so their reach stays in it.
                const spread = clamp(sway.y.add(1.0), 0.4, 1.0).toVar()
                const pixelsPerRung = float(Math.PI / 2).mul(u.pixels).div(u.bands).toVar()
                // Rungs around the planet along this band edge, where the ovals line up, and a rung poleward, the farthest an oval reaches once the sway is counted
                const edgeLat = abs(edge.sub(u.bandShift).div(u.bands).sub(0.5)).mul(Math.PI).toVar()
                const ring = cos(edgeLat).max(0.05).mul(u.bands).mul(2.0).toVar()
                const narrow = cos(min(edgeLat.add(float(Math.PI).div(u.bands)), Math.PI / 2)).mul(u.bands).mul(2.0).toVar()
                // One row of large ovals on the edge, then two rows of small ones near it, their slots half a slot apart
                Loop(3, ({ i }) => {
                    const big = float(i).equal(0.0)
                    const count = max(floor(ring.div(select(big, float(3.0), float(1.3)))), 1.0).toVar()
                    const offset = select(float(i).equal(2.0), float(0.5), float(0.0))
                    const slot = mod(floor(lon.div(2 * Math.PI).add(0.5).mul(count).add(offset)), count).toVar()
                    const h = hashCell(vec3(edge, slot, float(i)), salted(60).add(uint(i))).toVar()
                    const size = select(big, float(0.28), float(0.16)).mul(mix(0.55, 1.0, h.z)).toVar()
                    // Its reach takes at most 45% of the slot on each side.
                    const stretch = min(fract(h.z.mul(7.31)).add(1.5), narrow.div(count).mul(0.45).div(size.mul(OVAL_REACH))).toVar()
                    // Ovals stay clear of the pole cap, judged for the whole band edge so none is cut off.
                    const room = narrow.div(u.bands.mul(2.0)).greaterThan(u.pole.mul(1.8).add(0.15))
                    If(h.x.lessThan(u.ovals.mul(select(big, float(0.6), float(0.8)))).and(stretch.greaterThan(1.2)).and(room), () => {
                        const margin = size.mul(stretch).mul(OVAL_REACH).mul(count).div(narrow).toVar()
                        const sits = select(big, float(0.0), fract(h.x.mul(9.13)).sub(0.5).mul(float(1.0).sub(size.mul(OVAL_REACH * 2.0)))).toVar()
                        const at = fract(h.y.mul(5.37)).mul(float(1.0).sub(margin.mul(2.0))).add(margin).toVar()
                        const centerLon = slot.add(at).sub(offset).div(count).sub(0.5).mul(2 * Math.PI).toVar()
                        const centerLat = edge.add(sits).sub(u.bandShift).div(u.bands).sub(0.5).mul(Math.PI).toVar()
                        const placed = vec3(cos(centerLat).mul(sin(centerLon)), sin(centerLat), cos(centerLat).mul(cos(centerLon)))
                        // Any closer and the great storm would cut it in half.
                        const clear = u.stormSize.equal(0.0).or(dot(placed, u.stormAt).lessThan(0.0)).or(length(inRadii(placed)).greaterThan(1.3))
                        const east = mod(lon.sub(centerLon).add(Math.PI), 2 * Math.PI).sub(Math.PI)
                        const spot2 = vec2(east.mul(across).mul(u.bands).div(Math.PI).div(size.mul(stretch)), fromEdge.sub(sits).div(size.mul(spread))).toVar()
                        const r = length(spot2).toVar()
                        If(clear.and(r.lessThan(OVAL_REACH)), () => {
                            // Noise only pushes the edge inward, so nothing reaches past OVAL_REACH.
                            const rough = r.mul(solidNoise(vec3(spot2.mul(1.3), h.z.mul(61.0)), salted(61)).mul(0.45).add(1.0)).toVar()
                            // A quarter of them are cyclones: dark, and turning the other way.
                            const dark = fract(h.y.mul(3.71)).lessThan(0.25).toVar()
                            const spin = select(centerLat.lessThan(0.0).xor(dark), float(OVAL_TURN), float(-OVAL_TURN))
                            const wound = whirl(spot2, float(1.0), spin, OVAL_REACH, rough).toVar()
                            // A unit of spot2.y spans size·spread rungs of the band, which is fewer rungs of latitude where the sway stretches the band.
                            shift(wound.x.sub(spot2.x).mul(size).mul(stretch), wound.y.sub(spot2.y).mul(size).mul(spread).div(max(sway.y.add(1.0), 0.4)))
                            const streaks = solidNoise(vec3(wound.mul(2.2), h.z.mul(37.0)), salted(62)).sub(0.5).toVar()
                            // A few pixels across, an oval needs a wider, plainer core to read as one.
                            const near = smoothstep(2.0, 6.0, pixelsPerRung.mul(size)).toVar()
                            const inside = smoothstep(mix(0.85, 0.55, near), 1.0, rough).oneMinus().mul(mix(1.0, 0.65, near)).toVar()
                            // Band material piles up where the air parts; up close the wound bands carry the edge instead.
                            const piled = clamp(abs(spot2.y).div(max(r, 0.01)).mul(1.6).sub(0.2), 0.0, 1.0).mul(mix(1.0, 0.45, near))
                            const collar = smoothstep(0.7, 1.0, rough).mul(smoothstep(1.0, 1.5, rough).oneMinus()).mul(piled).mul(clamp(streaks.mul(4.0).add(0.4), 0.0, 1.0))
                            // Below zero, a bright core holds out against the light's falloff.
                            const tone = select(dark, float(3.6), float(-0.6)).add(streaks.mul(near).mul(2.6))
                            // The tint's noise fades out past the edge, so it never reaches the end of the oval's reach.
                            const tinted = select(dark.not().and(h.y.greaterThan(0.72)), inside.add(streaks.mul(0.9)).mul(smoothstep(0.9, 1.1, rough).oneMinus()), float(-1.0))
                            mark(inside, collar.mul(select(dark, float(0.0), fract(h.z.mul(3.3)).mul(0.4).add(0.6))), tone, tinted)
                        })
                    })
                })
            })

            const inStorm = float(9.0).toVar()
            const stormSpot = vec2(0.0).toVar()
            const facing = dot(spot, u.stormAt).toVar()
            const calm = smoothstep(0.1, 0.6, facing).oneMinus().toVar()
            If(u.stormSize.greaterThan(0.0).and(facing.greaterThan(0.1)), () => {
                stormSpot.assign(inRadii(spot))
                inStorm.assign(length(stormSpot))
                const churn = solidNoise(vec3(stormSpot.mul(3.5), 1.5), salted(70)).sub(0.5).toVar()
                const rough = inStorm.mul(churn.add(0.5).mul(0.3).add(1.0)).toVar()
                // Its frame has north toward −y, so the sign flips from the ovals' to turn the same way.
                const spin = select(u.stormAt.y.lessThan(0.0), float(-STORM_TURN), float(STORM_TURN)).add(churn.mul(2.5))
                const wound = whirl(stormSpot, calm.oneMinus(), spin, 1000.0, rough).toVar()
                moved.addAssign(u.stormEast.mul(wound.x.sub(stormSpot.x).mul(STORM_STRETCH)).add(u.stormNorth.mul(wound.y.sub(stormSpot.y))).mul(u.stormSize))
                If(rough.lessThan(1.45), () => {
                    const streaks = solidNoise(vec3(wound.mul(4.0), 4.5), salted(71)).sub(0.5).toVar()
                    const inside = smoothstep(0.55, 1.0, rough).oneMinus().mul(0.75).toVar()
                    const collar = smoothstep(0.75, 1.0, rough).mul(smoothstep(1.0, 1.4, rough).oneMinus()).mul(clamp(streaks.mul(3.0).add(0.5), 0.0, 1.0)).mul(0.7)
                    mark(inside, collar, churn.add(streaks).mul(2.8).sub(0.4), inside.add(churn.add(streaks).mul(0.6)).mul(smoothstep(0.9, 1.1, rough).oneMinus()))
                })
            })

            const warped = vec3(moved).toVar()
            If(u.swirl.greaterThan(0.0), () => {
                const cells = float(u.vortexCells).toVar()
                Loop(4, ({ i }) => {
                    const salt = salted(1).add(uint(i)).toVar()
                    const at = warped.mul(cells).add(float(i).mul(0.37)).toVar()
                    const cell = floor(at).toVar()
                    const h = hashCell(cell, salt).toVar()
                    const offset = at.sub(cell).sub(h.xyz.mul(1.0 - 2 * VORTEX_RADIUS).add(VORTEX_RADIUS)).toVar()
                    const reach = float(1.0).sub(dot(offset, offset).div(VORTEX_RADIUS * VORTEX_RADIUS)).toVar()
                    If(reach.greaterThan(0.0), () => {
                        const along = offset.sub(spot.mul(dot(offset, spot))).toVar()
                        warped.addAssign(turnAround(along, spot, reach.mul(reach).mul(u.swirl).mul(h.w)).sub(along).div(cells))
                    })
                    cells.mulAssign(1.45)
                })
            })

            const wobble = solidNoise(moved.mul(4.3), salted(9)).sub(0.5).toVar()
            const height = mix(moved.y, warped.y, u.curl).add(wobble.mul(u.curl).div(u.bands).mul(1.4)).clamp(-1.0, 1.0).toVar()
            If(inStorm.lessThan(4.0), () => { height.assign(mix(warped.y, height, max(smoothstep(1.5, 4.0, inStorm), calm)).clamp(-1.0, 1.0)) })

            const inPole = float(9.0).toVar()
            If(u.pole.greaterThan(0.0), () => {
                // Curls would tear a small cap apart, so they calm down around it.
                const level = sqrt(max(float(1.0).sub(spot.y.mul(spot.y)), 0.0)).toVar()
                height.assign(mix(spot.y, height, smoothstep(u.pole, u.pole.mul(1.6).add(0.1), level)))
                const away = sqrt(max(float(1.0).sub(height.mul(height)), 0.0)).toVar()
                const side = float(1.0).toVar()
                If(u.poleSides.greaterThan(0.0), () => {
                    const wedge = float(2 * Math.PI).div(u.poleSides).toVar()
                    const angle = longitude.add(2 * Math.PI).toVar()
                    side.assign(cos(angle.sub(floor(angle.div(wedge)).mul(wedge)).sub(wedge.mul(0.5))).div(sqrt(cos(wedge.mul(0.5)))))
                })
                const bent = away.mul(mix(side, 1.0, smoothstep(u.pole, min(u.pole.mul(2.0).add(0.15), 0.97), away))).min(1.0).toVar()
                inPole.assign(bent.div(u.pole))
                height.assign(sign(height).mul(sqrt(float(1.0).sub(bent.mul(bent)))))
            })

            const rung = baseOf(height).toVar()
            rung.addAssign(swayOf(rung).x)
            const band = floor(rung).toVar()
            const tone = (at: NF): NF => {
                const belt = mod(at.add(64.0), 2.0).mul(2.0).sub(1.0)
                return belt.mul(line(at, 21).mul(0.4).add(0.1)).add(0.5)
            }
            const edge = mix(0.04, 0.5, u.curl).toVar()
            const part = rung.sub(band).toVar()
            const banded = mix(tone(band), tone(band.add(1.0)), smoothstep(float(1.0).sub(edge), 1.0, part)).toVar()

            const grain = float(0.0).toVar()
            const weight = float(1.0).toVar()
            const at = askew(warped.add(vec3(wobble, 0.0, wobble.negate()).mul(0.2)).mul(u.cells)).toVar()
            Loop(u.octaves, ({ i }) => {
                grain.addAssign(solidNoise(at, salted(40).add(uint(i))).sub(0.5).mul(weight))
                at.assign(askew(at).mul(2.03).add(5.3))
                weight.mulAssign(ROUGHNESS)
            })
            grain.mulAssign(u.gain)

            const mixed = float(0.5).add(banded.sub(0.5).mul(sqrt(u.banding)))
                .add(grain.mul(sqrt(float(1.0).sub(u.banding))).mul(1.2)).toVar()
            If(inPole.lessThan(1.0), () => { mixed.assign(mix(mixed, float(0.85).sub(smoothstep(0.8, 1.0, inPole).mul(0.6)), 0.75)) })

            const cover = float(0.85).sub(u.coverThreshold.mul(0.7))
            const deep = clamp(mixed.sub(cover).div(u.soft.mul(2.0)).add(0.5), 0.0, 1.0).mul(mix(4.4, 4.0, u.crisp)).toVar()
            deep.assign(mix(deep, 1.0, u.haze))
            // Storms sit above the haze.
            deep.assign(mix(mix(deep, float(3.0).add(grain.mul(2.0)), rim.mul(0.9)), toneSum.x.div(max(toneSum.y, 0.0001)), core.mul(0.85)))

            const dark = clamp(light.distance.sub(0.2).mul(5.0).add(grain.mul(float(1.0).sub(u.haze))), 0.0, 6.0).toVar()
            If(dark.greaterThan(1.0), () => { dark.assign(mix(dark, dark.sub(1.0).mul(0.6).add(2.0), u.crisp)) })
            const step = floor(deep.add(dark.mul(float(1.0).sub(deep.div(6.5)))).sub(light.rank.sub(0.5).mul(u.hatch))).toVar()
            const [top, ...rest] = u.colors.slice(0, 6)
            const color = vec3(top!.xyz).toVar()
            rest.forEach((next, i) => { If(step.greaterThanEqual(i + 1), () => { color.assign(next.xyz) }) })
            // The storm colors take the two lit steps, then thin out through a dither, so shade and night still show through.
            // Both tests favor high ranks, so the thinning stacks with the mask's dither instead of cancelling it.
            If(tint.add(light.rank.sub(0.5).mul(0.5)).greaterThan(0.5).and(light.rank.greaterThanEqual(float(1.0).sub(exp2(float(1.0).sub(step))))).and(step.lessThan(4.0)), () => {
                color.assign(select(step.lessThan(1.0), u.colors[6]!.xyz, u.colors[7]!.xyz))
            })
            out.assign(vec4(light.shade(color), 1.0))
        })
        return out
    })

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.fragmentNode = fragment()
    return createDiscMesh(material)
}
