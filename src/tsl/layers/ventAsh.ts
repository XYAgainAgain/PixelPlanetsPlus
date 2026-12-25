import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, Vector4, type Object3D } from 'three/webgpu'
import { Fn, If, Loop, cos, dot, float, fract, length, select, sin, smoothstep, step, uniform, uniformArray, vec2, vec4 } from 'three/tsl'
import { Color } from '../../palette'
import { createRng, deriveSeed } from '../../rng'
import { MAX_VENTS, ashColorsFor, type AshSettings } from '../ashSpec'
import {
    circleCutout, getMultiplier, layerOctaves, layerSize, makeFbm, pixelize, planetUv, rotateUv, spherify,
    tipGuard, tipSphere, wrapScroll,
} from '../common'
import { createLighting } from '../lighting'
import type { LavaWorldUniforms } from '../planets/lavaWorld'
import { PLANETS, type LayerValues } from '../values'
import { RIVER_BEND, RIVER_SCALE } from './lavaRivers'

export const projectVent = (
    vent: { readonly x: number, readonly y: number, readonly phase: number },
    cycle: number,
    degrees: number,
): readonly [number, number, number, number] => {
    const lean = degrees * Math.PI / 180
    const s = Math.sin(lean)
    const c = Math.cos(lean)
    const scroll = vent.x - cycle * 2
    const x = scroll - 2 * Math.floor((scroll + 1) / 2)
    const y = vent.y
    const radius2 = 4 * (x * x + y * y)
    const denominator = 1 + radius2
    const z = 0.5 * (1 - radius2) / denominator
    const projectedY = 2 * y / denominator
    return [2 * x / denominator, projectedY * c + z * s, z * c - projectedY * s, vent.phase]
}

const seedVents = (seed: number) => {
    const { next } = createRng(deriveSeed(seed, 103))
    const offset = (next() - 0.5) * 0.09
    return [0, -2 / 7, 2 / 7, 6 / 7, -4 / 7, 4 / 7, -6 / 7, 1].map((x, index) => ({
        x: x + offset + (next() - 0.5) * 0.018,
        y: (index % 2 === 0 ? -1 : 1) * (0.09 + next() * 0.065),
        phase: next(),
    }))
}

export interface AshLayer {
    readonly object: Object3D
    readonly colors: readonly [string, string, string]
    readonly set: (settings: AshSettings) => void
    readonly reseed: (seed: number) => void
    readonly recolor: () => void
    /* Runs before every draw, with Tip in degrees */
    readonly update: (tip: number) => void
    readonly dispose: () => void
}

export const createVentAsh = (planet: LavaWorldUniforms, seed: number): AshLayer => {
    const amount = uniform(0)
    const count = uniform(0)
    const height = uniform(0)
    const cycle = uniform(0)
    const colors = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const
    const points = Array.from({ length: MAX_VENTS }, () => new Vector4())
    const vents = uniformArray<'vec4'>(points, 'vec4')
    let sites = seedVents(seed)
    const river = planet.tuning.layers[2]
    const { tip } = river as LayerValues
    const size = layerSize(river, 10)
    const bend = makeFbm(layerOctaves(river, 4), river.noise)
    const channel = makeFbm(layerOctaves(river, 4), { ...river.noise, tiling: 'doubling' })
    const cloud = makeFbm(4, { hash: 15.5453, tiling: 'planet' })

    const fragment = Fn(() => {
        const raw = planetUv().toVar()
        const uv = pixelize(raw, planet.pixels).toVar()
        const light = createLighting(uv, raw, planet.pixels, planet.rig, 'plain')
        const turned = rotateUv(uv, planet.rotation).toVar()
        const at = turned.sub(0.5).toVar()
        const wind = vec2(0.90, -0.38).normalize().toVar()
        const across = vec2(wind.y.negate(), wind.x).toVar()
        const advected = at.sub(wind.mul(sin(cycle.mul(2 * Math.PI)).mul(height).mul(0.25))).toVar()
        const flow = vec2(dot(advected, wind), dot(advected, across).mul(1.85)).mul(9).toVar()
        const curl = cloud(flow.mul(0.48), planet.seed, float(9)).toVar()
        const field = cloud(flow.add(vec2(curl.mul(1.5), curl.mul(2.6))), planet.seed, float(9)).toVar()
        const clouds = smoothstep(0.26, 0.62, field).mul(0.50).add(0.34)
        const feed = float(0).toVar()
        const plume = float(0).toVar()
        Loop(MAX_VENTS, ({ i }) => {
            const vent = vents.element(i).toVar()
            If(float(i).lessThan(count).and(vent.z.greaterThan(-0.15)), () => {
                const local = at.sub(vent.xy).toVar()
                const along = dot(local, wind).toVar()
                const side = dot(local, across).abs().toVar()
                const width = along.max(0).mul(0.46).add(0.12)
                const spreads = smoothstep(-0.10, 0.05, along)
                const settles = float(1).sub(smoothstep(0.06, height.mul(2).add(0.54), along))
                const edge = float(1).sub(smoothstep(0.2, 1, side.div(width)))
                feed.addAssign(spreads.mul(settles).mul(edge).mul(smoothstep(-0.15, 0.03, vent.z)))
                const visibility = smoothstep(0, 0.033, vent.z).toVar()
                plume.assign(plume.max(float(1).sub(length(local).div(0.032)).max(0).mul(visibility)))
                for (let index = 0; index < 4; index++) {
                    const age = fract(cycle.add(vent.w).add(index * 0.25)).toVar()
                    const drift = age.mul(height).toVar()
                    const bob = sin(age.mul(9).add(vent.w.mul(9))).mul(drift).mul(0.16)
                    const center = vec2(0.90, -0.38).mul(drift).add(vec2(0, bob))
                    const radius = age.mul(0.042).add(0.020)
                    const distance = length(local.sub(center).div(vec2(1.25, 1))).div(radius)
                    const puff = float(1).sub(distance.mul(0.62)).max(0)
                        .mul(float(1).sub(age.mul(0.72))).mul(visibility)
                    plume.assign(plume.max(puff))
                }
            })
        })

        const mass = clouds.mul(feed.mul(1.15).min(1)).toVar()
        const density = mass.mul(amount.mul(0.65).add(0.45)).toVar()
        const surface = tip ? tipSphere(uv, planet.rotation, tip) : spherify(turned)
        const scroll = planet.lavaRivers.time.mul(river.timeSpeed)
        const scrolled = surface.mul(size).add(vec2(tip ? wrapScroll(scroll, size) : scroll, 0))
        const base = (tip ? scrolled.add(tipGuard(size)) : scrolled).toVar()
        const angle = bend(base, planet.seed, size).mul(2 * Math.PI).toVar()
        const lava = channel(base.mul(RIVER_SCALE).add(vec2(cos(angle), sin(angle)).mul(RIVER_BEND)), planet.seed, size)
        const heat = step(planet.lavaRivers.riverCutoff, lava).mul(float(0.86).sub(mass.mul(0.52)))
        const edge = light.rank.sub(0.5).mul(0.14).toVar()
        const smoke = plume.mul(amount).greaterThan(edge.add(0.30))
        const lit = light.distance.lessThan(float(0.53).sub(density.mul(0.09)))
        const warm = heat.greaterThan(edge.add(0.48))
        const [grey, night, ember] = colors
        const band = select(smoke, night, select(warm, ember, select(lit, grey, night)))
        const deck = step(float(0.24).add(edge), density.mul(amount))
        return vec4(light.shade(band), select(smoke, float(1), deck).mul(circleCutout(uv)))
    })
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false })
    material.fragmentNode = fragment()
    const mesh = new Mesh(new PlaneGeometry(1, 1), material)
    mesh.name = 'Ash & Smoke'
    // Over the surface, under the atmosphere
    mesh.renderOrder = PLANETS.lavaWorld.layers.length * 2 - 1

    const update = (degrees: number): void => {
        const live = planet.tuning.layers[2]
        const turns = planet.lavaRivers.time.value / getMultiplier(live.size, live.timeSpeed)
        cycle.value = turns - Math.floor(turns)
        sites.forEach((vent, index) => {
            const [x, y, z, phase] = projectVent(vent, cycle.value, degrees)
            points[index]!.set(x, y, z, phase)
        })
    }

    let swatches: readonly [string, string, string]
    const recolor = (): void => {
        swatches = ashColorsFor(landHex(planet, 0), landHex(planet, 2), lavaHex(planet))
        swatches.forEach((hex, index) => {
            const { r, g, b } = Color.fromHex(hex)
            colors[index]!.value.set(r, g, b)
        })
    }
    recolor()
    return {
        object: mesh,
        get colors() { return swatches },
        set(settings: AshSettings): void {
            amount.value = settings.amount
            count.value = settings.count
            height.value = settings.height
            mesh.visible = !settings.hidden
        },
        reseed(next: number): void { sites = seedVents(next) },
        recolor,
        update,
        dispose: () => {
            mesh.geometry.dispose()
            material.dispose()
        },
    }
}

const landHex = (planet: LavaWorldUniforms, index: number): string =>
    new Color(...planet.land.colors[index]!.value.toArray()).toHex()

const lavaHex = (planet: LavaWorldUniforms): string =>
    new Color(...planet.lavaRivers.colors[0]!.value.toArray()).toHex()
