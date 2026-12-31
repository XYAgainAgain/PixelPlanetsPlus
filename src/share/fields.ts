import type { Stream } from './stream'

export type Range = readonly [number, number, number]
export type Ranged<K extends string> = Readonly<Record<K, { readonly range: Range }>>
export type Held<K extends string> = Partial<Record<K, number>>
export type Picks = Readonly<Record<string, readonly string[]>>
export type Picked<T extends Picks> = { readonly [K in keyof T]?: T[K][number] }

/* Each method returns what the link or recipe holds, and throws past the ids or the range */
export interface ChoiceFields {
    readonly reading: boolean
    // A link skips what holds its standing value, and a recipe never does
    changed: (value: unknown, standing: unknown) => boolean
    at: (key: string, value: object) => ChoiceFields
    flag: (key: string, value: boolean) => boolean
    one: <T extends string>(key: string, value: T, ids: readonly T[]) => T
    // `room` is the most ids the link's field can hold
    pick: <T extends string, N extends string | null>(key: string, value: T | N, ids: readonly T[], room: number, none: N) => T | N
    number: <N extends number | null>(key: string, value: number | N, range: Range, none: N) => number | N
    step: (key: string, value: number, range: Range) => number
    seed: (key: string, value: number) => number
    // Above 0, to 5 digits
    fiveDigits: (key: string, value: number) => number
    // Undefined at the standing colors
    colors: (key: string, values: readonly string[] | undefined, standing: readonly string[]) => readonly string[] | undefined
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
const INLINE_SEED = 0xfffff
export const seedField = (io: Stream, seed: number): number => {
    const low = io.range(Math.min(seed, INLINE_SEED), 0, INLINE_SEED)
    return low < INLINE_SEED ? low : io.range(seed, INLINE_SEED, Number.MAX_SAFE_INTEGER)
}

/* Compares plain data; the order of keys, and keys that hold undefined, don't count */
export const same = (one: unknown, other: unknown): boolean => {
    if (one === other) return true
    if (typeof one !== 'object' || typeof other !== 'object' || !one || !other || Array.isArray(one) !== Array.isArray(other)) return false
    const [a, b] = [one, other] as [Record<string, unknown>, Record<string, unknown>]
    return Object.keys({ ...a, ...b }).every((key) => same(a[key], b[key]))
}

// Browsers can differ in the last bits of a power
export const fiveDigits = (value: number): number => Number(value.toPrecision(5))
/* Powers of 10 that a link holds with 5 digits */
export const DIGIT_POWERS = [-7, 5] as const
const passFiveDigits = (io: Stream, value: number): number => {
    const [digits, power] = (io.reading ? 1 : value).toExponential(4).split('e') as [string, string]
    const whole = io.range(Math.round(Number(digits) * 1e4), 10_000, 99_999)
    return Number(`${whole}e${io.range(Number(power), ...DIGIT_POWERS) - 4}`)
}
const packColor = (hex: string): number => Number.parseInt(hex.slice(1), 16)
const passColors = (io: Stream, values: readonly string[] | undefined, standing: readonly string[]): readonly string[] | undefined => {
    if (!io.flag(values !== undefined && !same(values, standing))) return undefined
    return passShades(io, standing.map((color, i) => packColor(values?.[i] ?? color)), standing.map(packColor)).map((color) => `#${color.toString(16).padStart(6, '0')}`)
}
/* One bit says that none stands, which spares a bit for each */
export const passShades = (io: Stream, colors: readonly number[], standing: readonly number[]): readonly number[] => {
    const whole = io.flag(colors.every((color, i) => color !== standing[i]))
    return standing.map((base, i) => whole || io.flag(colors[i] !== base) ? io.color(colors[i]!) : base)
}

export const linkFields = (io: Stream): ChoiceFields => {
    const passSome = <K extends string, V>(values: Partial<Record<K, V>>, ids: readonly K[], pass: (id: K, value: V) => V): Partial<Record<K, V>> =>
        Object.fromEntries(io.flag(Object.keys(values).length > 0)
            ? ids.flatMap((id) => io.flag(values[id] !== undefined) ? [[id, pass(id, values[id]!)]] : []) : []) as Partial<Record<K, V>>
    const fields: ChoiceFields = {
        reading: io.reading,
        changed: (value, standing) => io.flag(!same(value, standing)),
        at: () => fields,
        step: (_, value, range) => passStepped(io, value, range),
        seed: (_, value) => seedField(io, value),
        fiveDigits: (_, value) => passFiveDigits(io, value),
        colors: (_, values, standing) => passColors(io, values, standing),
        flag: (_, value) => io.flag(value),
        one: (_, value, ids) => passId(io, value, ids, ids.length),
        pick: (_, value, ids, room, none) => io.flag(value !== none) ? passId(io, value as typeof ids[number], ids, room) : none,
        number: (_, value, range, none) => io.flag(value !== none) ? passStepped(io, value ?? 0, range) : none,
        held: (_, values, ids, knobs) => passSome(values, ids, (id, value) => passStepped(io, value, knobs[id].range)),
        picks: (_, values, ids, room) => passSome(values as Partial<Record<string, string>>, Object.keys(ids), (id, value) => passId(io, value, ids[id]!, room)) as typeof values,
    }
    return fields
}
