import type { Stream } from './stream'

export type Range = readonly [number, number, number]
export type Ranged<K extends string> = Readonly<Record<K, { readonly range: Range }>>
export type Held<K extends string> = Partial<Record<K, number>>
export type Picks = Readonly<Record<string, readonly string[]>>
export type Picked<T extends Picks> = { readonly [K in keyof T]?: T[K][number] }

/* Each method returns what the link or recipe holds, and throws past the ids or the range */
export interface ChoiceFields {
    flag: (key: string, value: boolean) => boolean
    one: <T extends string>(key: string, value: T, ids: readonly T[]) => T
    // `room` is the most ids the link's field can hold
    pick: <T extends string, N extends string | null>(key: string, value: T | N, ids: readonly T[], room: number, none: N) => T | N
    number: <N extends number | null>(key: string, value: number | N, range: Range, none: N) => number | N
    held: <K extends string>(key: string, values: Held<K>, ids: readonly K[], knobs: Ranged<K>) => Held<K>
    picks: <T extends Picks>(key: string, values: Picked<T>, ids: T, room: number) => Picked<T>
}

// Checked before rounding, which pulls a value just outside back in
export const steps = (value: number, perUnit: number, [min, max]: readonly [number, number]): number => {
    if (!(value >= min && value <= max)) throw new RangeError(`${value} is outside ${min} to ${max}`)
    return Math.round(value * perUnit) + 0
}
export const passStepped = (io: Stream, value: number, [low, high, step]: Range): number => {
    const units = Math.round(1 / step)
    return io.range(io.reading ? 0 : steps(value, units, [low, high]), Math.round(low * units), Math.round(high * units)) / units + 0
}
const passId = <T extends string>(io: Stream, value: T, ids: readonly T[], room: number): T => {
    const id = ids[io.range(ids.indexOf(value), 0, room - 1)]
    if (id === undefined) throw new RangeError('unknown id')
    return id
}
export const linkFields = (io: Stream): ChoiceFields => {
    const passSome = <K extends string, V>(values: Partial<Record<K, V>>, ids: readonly K[], pass: (id: K, value: V) => V): Partial<Record<K, V>> =>
        Object.fromEntries(io.flag(Object.keys(values).length > 0)
            ? ids.flatMap((id) => io.flag(values[id] !== undefined) ? [[id, pass(id, values[id]!)]] : []) : []) as Partial<Record<K, V>>
    return {
        flag: (_, value) => io.flag(value),
        one: (_, value, ids) => passId(io, value, ids, ids.length),
        pick: (_, value, ids, room, none) => io.flag(value !== none) ? passId(io, value as typeof ids[number], ids, room) : none,
        number: (_, value, range, none) => io.flag(value !== none) ? passStepped(io, value ?? 0, range) : none,
        held: (_, values, ids, knobs) => passSome(values, ids, (id, value) => passStepped(io, value, knobs[id].range)),
        picks: (_, values, ids, room) => passSome(values as Partial<Record<string, string>>, Object.keys(ids), (id, value) => passId(io, value, ids[id]!, room)) as typeof values,
    }
}
