// Speeds are in body radii/s.
export type Pace = readonly [x: number, y: number]

// A slower hand places the body, and a faster one throws only the speed it has above this.
const PLACING = 2.5
const FASTEST = 10
// Seconds before the release that set the throw
const WATCHED = 0.05
// Seconds for a coast to lose 63% of its speed
export const COAST = 0.3

export interface Flick {
    readonly begin: (time: number) => void
    /* x and y in body radii since the last move, time in seconds */
    readonly move: (x: number, y: number, time: number) => void
    /* 0 from a hand that placed the body */
    readonly release: (time: number) => Pace
    /* The hand's speed over the last moves, up to the latest one, in the unit of `move`'s x and y */
    readonly pace: () => Pace
}

export const createFlick = (): Flick => {
    let moves: { readonly x: number, readonly y: number, readonly from: number, readonly time: number }[] = []
    let last = 0
    let began = 0
    const movedSince = (since: number): Pace => {
        let [x, y] = [0, 0]
        for (const move of moves) {
            if (move.time <= since) continue
            const share = move.time > move.from ? (move.time - Math.max(move.from, since)) / (move.time - move.from) : 1
            x += move.x * share
            y += move.y * share
        }
        return [x, y]
    }
    return {
        begin: (time) => {
            moves = []
            began = last = time
        },
        move: (x, y, time) => {
            moves = [...moves.filter((move) => move.time > time - WATCHED), { x, y, from: last, time }]
            last = time
        },
        release: (time) => {
            const since = Math.max(began, time - WATCHED)
            const [x, y] = movedSince(since)
            const speed = Math.hypot(x, y) / (time - since)
            if (!(speed > PLACING)) return [0, 0]
            const kept = (Math.min(speed, FASTEST) - PLACING) / Math.hypot(x, y)
            return [x * kept, y * kept]
        },
        pace: () => {
            const since = Math.max(began, last - WATCHED)
            const [x, y] = movedSince(since)
            return last > since ? [x / (last - since), y / (last - since)] : [0, 0]
        },
    }
}
