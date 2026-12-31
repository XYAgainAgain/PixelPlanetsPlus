import { fraction } from '../../shared/star/numbers.js'
import type { Loop } from './spec'

export { fraction }

/* Turns, rounded so that phase 1 lands on phase 0 to the bit */
export const wrap = (turns: number): number => fraction(Math.round(turns * 2 ** 30) / 2 ** 30)

type Pair = readonly [number, number]

const SHOVE = 9
const SPRING = 46
const DAMPING = 4.6
const MOST_SWAY = 1.1

/* Star radii a second */
export const createSway = () => {
    let sway: Pair = [0, 0]
    let speed: Pair = [0, 0]
    return {
        now: (): Pair => sway,
        rest: (): void => { sway = speed = [0, 0] },
        advance: (seconds: number, [vx, vy]: Pair): void => {
            // Small steps keep the spring stable
            for (let left = seconds; left > 0; left -= 1 / 120) {
                const dt = Math.min(left, 1 / 120)
                speed = [speed[0] + (-vx * SHOVE - sway[0] * SPRING - speed[0] * DAMPING) * dt, speed[1] + (-vy * SHOVE - sway[1] * SPRING - speed[1] * DAMPING) * dt]
                sway = [sway[0] + speed[0] * dt, sway[1] + speed[1] * dt]
            }
            const long = Math.hypot(...sway)
            if (long > MOST_SWAY) sway = [sway[0] * MOST_SWAY / long, sway[1] * MOST_SWAY / long]
            else if (long < 0.002 && Math.hypot(...speed) < 0.01) sway = speed = [0, 0]
        },
    }
}

/* `spin` is the leftover turn on top of Pivot, 0–1 */
export interface Place { readonly phase: number, readonly spin: number }
/* The nearest phase with the same churn, and the spin that makes up for its turn */
export const keepPlace = (before: Loop, after: Loop, place: Place): Place => {
    let { phase } = place
    if (after.churns > 0) {
        const churned = fraction(phase * before.churns)
        phase = fraction((Math.round(phase * after.churns - churned) + churned) / after.churns)
    }
    return { phase, spin: fraction(place.spin + before.turns * place.phase - after.turns * phase) }
}
