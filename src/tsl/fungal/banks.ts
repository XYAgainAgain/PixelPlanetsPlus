import { DataTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three/webgpu'
import { WIND_LAPS, ease } from './wind'

const [WIDE, TALL] = [128, 64] as const
const SPEED = WIND_LAPS * 2 * Math.PI
// Share of the loop a puff takes to catch the wind
const PICKUP = 0.05
const [SHORTEST, FARTHEST] = [Math.PI / 2, 0.83 * 2 * Math.PI] as const

/* Radians downwind after this share of the loop */
export const drift = (age: number): number => SPEED * (age - PICKUP * (1 - Math.exp(-age / PICKUP)))
/* Share of the loop a bank lasts, by Drift */
export const lifeOf = (height: number): number => {
    const goal = SHORTEST + (FARTHEST - SHORTEST) * (height - 0.05) / 0.25
    return goal / SPEED + PICKUP
}

export interface Bank {
    /* In the wind's frame */
    readonly lon: number
    readonly lat: number
    /* `spent` is a share of its life; `size` is radians */
    readonly spent: number
    readonly size: number
    /* 0–1 */
    readonly strength: number
}

const LATS = Array.from({ length: TALL }, (_, row) => ((row + 0.5) / TALL - 0.5) * Math.PI)

/* The banks' cover by longitude and latitude in the wind */
export const createBankMap = () => {
    const ink = new Uint8Array(WIDE * TALL)
    const map = new DataTexture(ink, WIDE, TALL, RedFormat, UnsignedByteType)
    map.magFilter = map.minFilter = LinearFilter
    map.wrapS = RepeatWrapping
    return {
        map,
        draw: (banks: readonly Bank[]): void => {
            ink.fill(0)
            for (const { lon, lat, spent, size, strength } of banks) {
                // The slow side trails, so a bank stretches back along the wind
                const [ahead, behind, across] = [size * (1.5 + 1.2 * spent), size * (1.5 + 2 * spent) + 0.9 * spent, size * (1.4 + 0.7 * spent)]
                const first = Math.max(0, Math.floor(((lat - across) / Math.PI + 0.5) * TALL))
                const last = Math.min(TALL - 1, Math.ceil(((lat + across) / Math.PI + 0.5) * TALL))
                for (let row = first; row <= last; row += 1) {
                    const up = (LATS[row]! - lat) / across
                    const squeeze = Math.cos(LATS[row]!)
                    const half = Math.min(WIDE / 2, Math.ceil(behind / squeeze / (2 * Math.PI) * WIDE) + 1)
                    const middle = Math.round((lon / (2 * Math.PI) + 0.5) * WIDE - 0.5)
                    for (let step = -half; step < half; step += 1) {
                        const along = ((middle + step + 0.5) / WIDE - 0.5) * 2 * Math.PI - lon
                        const share = along * squeeze / (along > 0 ? ahead : behind)
                        const near = 1 - share * share - up * up
                        if (near <= 0) continue
                        const texel = row * WIDE + ((middle + step) % WIDE + WIDE) % WIDE
                        ink[texel] = Math.max(ink[texel]!, 255 * strength * near * (2 - near))
                    }
                }
            }
            map.needsUpdate = true
        },
        dispose: () => { map.dispose() },
    }
}

/* Fades in as the puff's clumps fade out, then thins */
export const bankStrength = (age: number, spent: number, amount: number): number =>
    ease(0.025, 0.085, age) * (1 - ease(0.35, 1, spent)) * (0.5 + 0.4 * amount) * ease(0, 0.12, amount)
