import { isPayload } from './stream'

// No 0 or 1, which read as O and I.
const ALPHABET = '23456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SHORTEST = 5
const LONGEST = 8
const TIMEOUT = 8000
/* An address can carry any number of bare words, and each one costs a read. */
export const MAX_TRIES = 3
const COLLECTION = 's'

export type ShortCodeFailure =
    | 'invalid-code'
    | 'invalid-payload'
    | 'not-found'
    | 'quota'
    | 'unreachable'
    | 'refused'
    | 'mismatch'
    | 'taken'
    // Usually a page that is neither https nor localhost, where browsers leave out crypto.subtle
    | 'no-hashing'

export type ShortCodeResult<T> = ({ ok: true } & T) | { ok: false, reason: ShortCodeFailure }
export type LookupResult = { ok: true, code: string, payload: string } | { ok: false, reason: ShortCodeFailure, code?: string }

export interface ShortCodeOptions {
    projectId: string
    apiKey: string
    /* Whether a payload opens as a world. Matching its code proves only that it was stored under it. */
    opens: (payload: string) => boolean
    fetch?: typeof globalThis.fetch
    /* Called on each use, because reading localStorage throws where it is blocked. */
    storage?: () => Pick<Storage, 'getItem' | 'setItem'>
    origin?: string
}

const fail = (reason: ShortCodeFailure): { ok: false, reason: ShortCodeFailure } => ({ ok: false, reason })

/* Uppercase with the look-alike digits mapped; null when it can't be a code. */
export const normalizeCode = (typed: string): string | null => {
    const text = typed.trim()
    // Tested before uppercasing, which turns characters like ſ into plain letters.
    return /^[0-9A-Za-z]{5,8}$/.test(text) ? text.toUpperCase().replaceAll('0', 'O').replaceAll('1', 'I') : null
}

/* The longest code for a payload. Shorter ones are its first characters. */
export const fullCode = async (payload: string): Promise<string> => {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)))
    const size = BigInt(ALPHABET.length)
    // Reads the digest as a fraction of 1, so its leading digits don't depend on how many are kept.
    let rest = digest.reduce((sum, byte) => sum << 8n | BigInt(byte), 0n) * size ** BigInt(LONGEST) >> 256n
    let code = ''
    for (let index = 0; index < LONGEST; index += 1) {
        code = ALPHABET[Number(rest % size)]! + code
        rest /= size
    }
    return code
}

const tryFullCode = async (payload: string): Promise<string | null> => {
    try {
        return await fullCode(payload)
    } catch {
        return null
    }
}

export const createShortCodes = ({
    projectId, apiKey, opens, fetch = globalThis.fetch.bind(globalThis), storage = () => localStorage, origin = 'https://firestore.googleapis.com',
}: ShortCodeOptions) => {
    const collection = `${origin}/v1/projects/${projectId}/databases/(default)/documents/${COLLECTION}`
    const key = `key=${encodeURIComponent(apiKey)}`
    // Scoped to the database, so a code saved in one project never answers for another.
    const scope = `ppp:${origin}/${projectId}:`
    const codeEntry = `${scope}code:`
    const payloadEntry = `${scope}payload:`

    const recall = (entry: string): string | null => {
        try {
            return storage().getItem(entry)
        } catch {
            return null
        }
    }
    const remember = (code: string, payload: string): void => {
        try {
            storage().setItem(codeEntry + code, payload)
            storage().setItem(payloadEntry + payload, code)
        } catch { /* blocked or full */ }
    }

    const request = async (url: string, init?: RequestInit): Promise<{ status: number, body: unknown } | null> => {
        try {
            const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) })
            return { status: response.status, body: await response.json().catch(() => null) }
        } catch {
            return null
        }
    }
    // A network sign-in page also answers 200, so only the document itself counts as an answer.
    const payloadIn = (body: unknown): unknown => (body as { fields?: { p?: { stringValue?: unknown } } } | null)?.fields?.p?.stringValue
    const failureOf = (status: number | undefined): ShortCodeFailure =>
        status === 429 ? 'quota' : status === undefined || status >= 500 ? 'unreachable' : status === 404 ? 'not-found' : 'refused'

    const read = async (code: string): Promise<ShortCodeResult<{ payload: string }>> => {
        const answer = await request(`${collection}/${code}?${key}`)
        if (answer?.status !== 200) return fail(failureOf(answer?.status))
        const payload = payloadIn(answer.body)
        if (typeof payload !== 'string') return fail('unreachable')
        return isPayload(payload) ? { ok: true, payload } : fail('mismatch')
    }

    const lookupOne = async (code: string): Promise<ShortCodeResult<{ code: string, payload: string }>> => {
        const known = recall(codeEntry + code)
        if (known !== null && isPayload(known) && opens(known) && (await tryFullCode(known))?.startsWith(code)) return { ok: true, code, payload: known }
        const found = await read(code)
        if (!found.ok) return found
        const full = await tryFullCode(found.payload)
        if (full === null) return fail('no-hashing')
        if (!full.startsWith(code) || !opens(found.payload)) return fail('mismatch')
        remember(code, found.payload)
        return { ok: true, code, payload: found.payload }
    }

    /* Given several codes, opens the first that exists; a failure names the code behind it. */
    const lookup = async (typed: string | readonly string[]): Promise<LookupResult> => {
        const codes = new Set<string>()
        for (const word of [typed].flat()) {
            const code = normalizeCode(word)
            if (code) codes.add(code)
            if (codes.size === MAX_TRIES) break
        }
        let result: LookupResult = fail('invalid-code')
        for (const code of codes) {
            const found = await lookupOne(code)
            result = found.ok ? found : { ...found, code }
            if (result.ok || !['not-found', 'mismatch'].includes(result.reason)) break
        }
        return result
    }

    /* Writes to the public database, so call it only when the user asks for a short link. */
    const shorten = async (payload: string): Promise<ShortCodeResult<{ code: string }>> => {
        if (!isPayload(payload) || !opens(payload)) return fail('invalid-payload')
        const full = await tryFullCode(payload)
        if (full === null) return fail('no-hashing')
        const known = recall(payloadEntry + payload)
        if (known !== null && known.length >= SHORTEST && full.startsWith(known)) return { ok: true, code: known }
        for (let length = SHORTEST; length <= LONGEST; length += 1) {
            const code = full.slice(0, length)
            const created = await request(`${collection}?documentId=${code}&${key}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fields: { p: { stringValue: payload } } }),
            })
            if (created?.status === 200) {
                if (payloadIn(created.body) !== payload) return fail('unreachable')
            } else if (created?.status === 409 || created?.status === 403) {
                // A taken code answers 409, and 403 is either that (the rules see an update) or a real refusal; a read tells.
                const held = await read(code)
                if (!held.ok && held.reason !== 'mismatch') return held.reason === 'not-found' ? fail('refused') : held
                if (!held.ok || held.payload !== payload) continue
            } else return fail(created?.status === 404 ? 'refused' : failureOf(created?.status))
            remember(code, payload)
            return { ok: true, code }
        }
        return fail('taken')
    }

    return { lookup, shorten }
}
export type ShortCodes = ReturnType<typeof createShortCodes>
