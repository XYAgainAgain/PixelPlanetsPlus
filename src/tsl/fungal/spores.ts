import { Group, type Material } from 'three/webgpu'
import { createRng, deriveSeed } from '../../rng'
import { MAX_VENTS } from '../ashSpec'
import type { UF } from '../common'
import type { AshLayer } from '../layers/ventAsh'
import type { Flora } from '../planets/fungalSpec'
import { bankStrength, createBankMap, drift, lifeOf, type Bank } from './banks'
import type { Spot } from './fields'
import { GRAIN, createGrains, createTones } from './grains'
import type { FungalUniforms } from './ground'
import { TALLEST, plant, sizeOf, type Sprout } from './plant'
import { createShell } from './shell'
import { LEAST_CAP, SMALL_CAP } from './sprouts'
import { WIND_AXIS, WIND_LAPS, blow, cross, dot, ease, fract, lonOf, long, plus, scaled, unit } from './wind'

const CLUMPS = 15
const SPECKS = 30
const SPARKS = 6
const GRAINS = CLUMPS + SPECKS + SPARKS
// Grains that ride along in each bank: clumps that pile it up, then specks and night sparks
const PILES = 7
const RIDERS = PILES + 14
// Share of the loop a puff lasts
const LIFE = 0.115
// Per loop, by rank
const PUFFS = [4, 5, 3] as const
const MOST_BANKS = 3
const GOLDEN = 0.618034
/* Planet radii from the middle to the banks */
const BANKS = 1.15

// In art pixels
const halfWidth = (sprout: Sprout, amount: Flora, pixels: number): number => sizeOf(sprout, amount) * sprout.shape.wide * pixels * 0.5

/* The largest first, passing over near neighbors while others remain */
const pick = (sprouts: readonly Sprout[], amount: Flora, pixels: number): Sprout[] => {
    const standing = sprouts.filter((sprout) => halfWidth(sprout, amount, pixels) >= LEAST_CAP * Math.min(1, amount.size))
        .map((sprout) => ({ sprout, size: sizeOf(sprout, amount) })).sort((a, b) => b.size - a.size)
    const picked: Sprout[] = []
    for (const [apart, least] of [[0.9, 0.7], [0.6, 0.5], [0.3, 0.4], [0, 0]] as const) {
        for (const { sprout, size } of standing) {
            if (picked.length === MAX_VENTS) return picked
            if (size < least * standing[0]!.size) break
            if (picked.every(({ at }) => sprout.at !== at && long(plus(sprout.at, at, -1)) >= apart)) picked.push(sprout)
        }
    }
    return picked
}

interface Vent {
    /* The way to where a puff starts, and how far that is from the planet's middle */
    readonly rim: Spot
    readonly low: number
    readonly blown: Spot
    readonly side: Spot
    readonly widest: number
}
const ventOf = (sprout: Sprout, amount: Flora, pixels: number): Vent => {
    const { at, shape } = sprout
    // Mirrors `tall` in sprouts.ts
    const [size, small] = [sizeOf(sprout, amount), Math.min(1, amount.size)]
    const tall = Math.max(size, Math.min(size * (0.55 + 0.45 * small) * SMALL_CAP / halfWidth(sprout, amount, pixels), Math.max(small, 0.5) * TALLEST * 1.05))
    const half = shape.wide * tall
    const axis = unit(plus(at, sprout.lean))
    const blown = unit(plus(cross(WIND_AXIS, at), axis, 1e-3))
    const rim = plus(plus(at, axis, (shape.stalk + (shape.face === 'funnel' ? 0.7 * shape.high : -0.05)) * tall), blown, half * 0.7)
    return { rim: unit(rim), low: long(rim), blown, side: cross(at, blown), widest: Math.min(0.16, 0.06 + 0.65 * half) }
}

interface Grain {
    /* In the unit ball: along the wind, up, and across */
    readonly place: Spot
    /* Share of the puff's radius, or one of GRAIN */
    readonly size: number
    /* Shares of a puff's life */
    readonly lag: number
    readonly from: number
    readonly to: number
}
const grainsOf = (seed: number): Grain[] => {
    const { next } = createRng(deriveSeed(seed, 104))
    return Array.from({ length: GRAINS }, (_, i): Grain => {
        const clump = i < CLUMPS
        const up = 1 - 2 * ((clump ? i : i - CLUMPS) + 0.5) / (clump ? CLUMPS : SPECKS + SPARKS)
        const turn = i * GOLDEN * 2 * Math.PI + next()
        const around = Math.sqrt(1 - up * up)
        const spark = !clump && i % 6 === 0
        const far = clump ? 0.3 + 0.5 * next() : spark ? 1 : 0.7 + 0.5 * next() * next()
        const from = clump ? 0.15 + 0.3 * next() : 0.1 + 0.4 * next()
        return {
            place: scaled([Math.cos(turn) * around, up * 0.85, Math.sin(turn) * around], far),
            size: clump ? 0.55 - 0.32 * far + 0.16 * next() : spark ? GRAIN.spark : GRAIN.speck,
            lag: 0.2 * next(), from, to: from + 0.4 + 0.15 * next(),
        }
    })
}

export const createSpores = (u: FungalUniforms, range: UF, world: () => { readonly seed: number, readonly flora: Flora }, hexAt: (slot: number) => string): AshLayer => {
    const tones = createTones(hexAt)
    const dust = createGrains(u, range, tones, MAX_VENTS * (GRAINS + MOST_BANKS * RIDERS))
    const { map, draw, dispose } = createBankMap()
    const shell = createShell(u, range, tones, BANKS, 21, map)
    // Discarding a planet frees its materials but skips this layer's `dispose`
    ;(shell.mesh.material as Material).addEventListener('dispose', dispose)
    // After the caps at 1001, before the rings
    const object = Object.assign(new Group(), { name: 'Spore Clouds', renderOrder: 1002 }).add(shell.mesh, dust.mesh)

    let [amount, count, height] = [0, 0, 0]
    let [planted, chosen] = ['', '']
    let sprouts: readonly Sprout[] = []
    let vents: Vent[] = []
    let grains: Grain[] = []
    let start = 0

    const choose = ({ seed, flora }: ReturnType<typeof world>): void => {
        const { growth, kinds, size, caps: tall } = flora
        const crop = `${seed} ${growth} ${kinds}`
        const pixels = u.pixels.value
        const wanted = `${crop} ${tall} ${size} ${pixels}`
        if (wanted === chosen) return
        chosen = wanted
        if (tall > 0 && crop !== planted) {
            planted = crop
            sprouts = plant(seed, flora)
            grains = grainsOf(seed)
            start = createRng(deriveSeed(seed, 105)).next()
        }
        vents = tall > 0 ? pick(sprouts, flora, pixels).map((sprout) => ventOf(sprout, flora, pixels)) : []
    }
    const puff = ({ rim, low, blown, side, widest }: Vent, turned: number, since: number): void => {
        const age = since / LIFE
        if (age >= 1) return
        const shown = 0.35 + 0.65 * amount
        const [c, s] = [Math.cos(turned), Math.sin(turned)]
        grains.forEach(({ place: [x, y, z], size, lag, from, to }, i) => {
            const clump = size > 0
            if (size !== 0 && (clump ? i / CLUMPS : (i - CLUMPS) / (SPECKS + SPARKS)) >= shown) return
            const t = age * 1.2 - lag
            const strength = ease(0, clump ? 0.1 : 0.2, t) * (1 - ease(from, to, t)) * (clump ? 0.75 + 0.25 * amount : 1) * ease(0, 0.12, amount)
            if (strength <= 0) return
            const path = 2 * height * (1 - (1 - Math.min(1, t)) ** 2.4)
            const radius = widest * (0.8 + 0.25 * amount) * (0.25 + 0.75 * Math.sqrt(ease(-0.1, 0.7, t))) * (1 + 0.3 * t)
            const loose = 1 + 0.5 * t * t
            const [along, across] = [(x * c - z * s) * loose, (x * s + z * c) * loose]
            const up = blow(rim, drift(Math.max(0, t) * LIFE / 1.2))
            const awayX = blown[0] * along + up[0] * y * loose + side[0] * across
            const awayY = blown[1] * along + up[1] * y * loose + side[1] * across
            const awayZ = blown[2] * along + up[2] * y * loose + side[2] * across
            const settled = ease(0.25, 0.95, t)
            const high = (low + 0.55 * path) * (1 - settled) + BANKS * settled
            dust.add(up[0] * high + awayX * radius, up[1] * high + awayY * radius, up[2] * high + awayZ * radius, awayX, awayY, awayZ, clump ? size * radius : size, strength)
        })
    }
    const ride = (at: Spot, { spent, size, strength }: Bank, turned: number): void => {
        const up = unit(at)
        const side = unit(cross(WIND_AXIS, up))
        const across = cross(up, side)
        for (let i = 0; i < RIDERS; i += 1) {
            const [clump, angle] = [i < PILES, i * GOLDEN * 2 * Math.PI + turned]
            const far = clump ? 0.75 * Math.sqrt((i + 0.5) / PILES) : 0.5 + 0.9 * fract(i * 0.37 + turned)
            const along = Math.cos(angle) * far
            const x = size * along * (along > 0 ? 1.4 + spent : 1.5 + 4 * spent)
            const y = size * Math.sin(angle) * far * (1.2 + 0.5 * spent)
            const lift = clump ? 0 : 0.05 * Math.sin(i * 2.7 + 6 * spent)
            const place = scaled(unit(plus(plus(up, side, x / BANKS), across, y / BANKS)), BANKS + lift)
            const lean = (n: 0 | 1 | 2): number => 0.6 * up[n] + 0.4 * (side[n] * Math.cos(angle) + across[n] * Math.sin(angle)) * far
            const share = clump ? strength * (1 - ease(0.15, 0.6 + 0.06 * i, spent)) : strength
            if (share > (clump ? 0.05 : 0.12)) dust.add(...place, lean(0), lean(1), lean(2),
                clump ? size * (0.5 - 0.035 * i) * (0.6 + 0.4 * share) : i % 3 ? GRAIN.speck : GRAIN.nightSpark, share)
        }
    }
    return {
        object,
        get colors() { return tones.swatches() },
        set: (settings) => {
            ({ amount, count, height } = settings)
            object.visible = !settings.hidden
        },
        reseed: () => {},
        recolor: tones.recolor,
        update: () => {
            choose(world())
            dust.begin()
            const banks: Bank[] = []
            const life = lifeOf(height)
            for (let rank = 0; rank < Math.min(count, vents.length); rank += 1) {
                const vent = vents[rank]!
                const puffs = PUFFS[rank % PUFFS.length]!
                const beat = u.phase.value * puffs + start + rank * GOLDEN
                for (let ago = 0; ago < MOST_BANKS; ago += 1) {
                    const since = (fract(beat) + ago) / puffs
                    if (since >= Math.max(life, LIFE)) break
                    // Another side of the cloud each time
                    const turned = ((Math.floor(beat) - ago) % puffs + puffs) % puffs * 2.4 + rank
                    puff(vent, turned, since)
                    const spent = since / life
                    const strength = bankStrength(since, spent, amount)
                    if (strength <= 0) continue
                    const at = blow(vent.rim, drift(Math.max(0, since - 0.01)))
                    const bank = {
                        lon: lonOf(at) - u.phase.value * WIND_LAPS * 2 * Math.PI,
                        lat: Math.asin(Math.min(1, Math.max(-1, dot(at, WIND_AXIS)))) + 0.12 * spent * Math.sin(turned * 1.7),
                        spent, size: vent.widest, strength,
                    }
                    banks.push(bank)
                    ride(at, bank, turned)
                }
            }
            draw(banks)
            shell.update(banks.length > 0)
            dust.end()
        },
        dispose: () => {
            shell.dispose()
            dust.dispose()
        },
    }
}
