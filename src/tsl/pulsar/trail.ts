// Seconds that a hand's changes of pace take to show
const EASE = 0.08
const SETTLED = 0.01

export interface Trail {
    /* −1 to 1: the share of its trail that a pulsar shows, negative where its clock falls */
    readonly value: (falls: boolean) => number
    /* Once a frame. `pace` is in shares of its Rotation, `hand` covers a coast too, and `settled` says that Rotation is back at its full pace. Returns whether the share changed. */
    readonly step: (dt: number, pace: number, hand: boolean, settled: boolean, falls: boolean) => boolean
    readonly reset: () => boolean
}

export const createTrail = (): Trail => {
    // null while only Rotation turns it, so the trail is whole and changes sides at once
    let share: number | null = null
    return {
        value: (falls) => share ?? (falls ? -1 : 1),
        step: (dt, pace, hand, settled, falls) => {
            if (share === null && !hand) return false
            const whole = falls ? -1 : 1
            const goal = !hand && settled ? whole : Math.min(1, Math.max(-1, pace))
            const before = share ?? whole
            share = goal + (before - goal) * Math.exp(-dt / EASE)
            if (Math.abs(share - goal) < SETTLED && (goal === whole || goal === 0)) share = !hand && settled ? null : goal
            return (share ?? whole) !== before
        },
        reset: () => {
            const held = share !== null
            share = null
            return held
        },
    }
}
