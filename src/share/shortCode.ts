import { MAX_STORED, isPayload } from './stream'

const isStored = (text: string): boolean => text.length <= MAX_STORED && isPayload(text)

// No 0 or 1, which read as O and I
const ALPHABET = '23456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SHORTEST = 5
const LONGEST = 8
const TIMEOUT = 8000
/* An address can carry any number of bare words, and each costs a read */
export const MAX_TRIES = 3
const COLLECTION = 's'
/* Codes per account per WINDOW; the database rules enforce both */
export const ALLOWANCE = 20
const WINDOW = 24 * 60 * 60 * 1000

export type ShortCodeFailure =
    | 'invalid-code'
    | 'invalid-payload'
    | 'not-found'
    | 'quota'
    | 'unreachable'
    | 'refused'
    | 'mismatch'
    | 'taken'
    | 'allowance'
    // Usually a page that is neither https nor localhost, where browsers leave out crypto.subtle
    | 'no-hashing'

export type ShortCodeResult<T> = ({ ok: true } & T) | { ok: false, reason: ShortCodeFailure }
export type LookupResult = { ok: true, code: string, payload: string } | { ok: false, reason: ShortCodeFailure, code?: string }

export interface ShortCodeOptions {
    projectId: string
    apiKey: string
    /* Whether a payload opens as a world; matching its code proves only that it was stored under it */
    opens: (payload: string) => boolean | Promise<boolean>
    fetch?: typeof globalThis.fetch
    /* Called on each use, because reading localStorage throws where it is blocked */
    storage?: () => Pick<Storage, 'getItem' | 'setItem'>
    origin?: string
    /* Goes before each sign-in host; the Auth emulator serves both hosts as paths */
    authPrefix?: string
}

interface Maker { uid: string, idToken: string }
interface Answer { status: number, body: unknown }

const JSON_HEADERS = { 'Content-Type': 'application/json' }

const fail = (reason: ShortCodeFailure): { ok: false, reason: ShortCodeFailure } => ({ ok: false, reason })

/* null when it can't be a code */
export const normalizeCode = (typed: string): string | null => {
    const text = typed.trim()
    // Tested before uppercasing, which turns characters like ſ into plain letters.
    return /^[0-9A-Za-z]{5,8}$/.test(text) ? text.toUpperCase().replaceAll('0', 'O').replaceAll('1', 'I') : null
}

/* The longest code; shorter ones are its first characters */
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
    projectId, apiKey, opens, fetch = globalThis.fetch.bind(globalThis), storage = () => localStorage,
    origin = 'https://firestore.googleapis.com', authPrefix = 'https://',
}: ShortCodeOptions) => {
    const documents = `projects/${projectId}/databases/(default)/documents`
    const key = `key=${encodeURIComponent(apiKey)}`
    // Scoped to the database, so a code saved in one project never answers for another.
    const scope = `ppp:${origin}/${projectId}:`
    const codeEntry = `${scope}code:`
    const payloadEntry = `${scope}payload:`
    const makerEntry = `${scope}maker`

    const recall = (entry: string): string | null => {
        try {
            return storage().getItem(entry)
        } catch {
            return null
        }
    }
    const store = (entry: string, value: string): void => {
        try {
            storage().setItem(entry, value)
        } catch { /* blocked or full */ }
    }
    const remember = (code: string, payload: string): void => {
        store(codeEntry + code, payload)
        store(payloadEntry + payload, code)
    }

    const request = async (url: string, init?: RequestInit): Promise<Answer | null> => {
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
    const savingFailureOf = (status: number | undefined): ShortCodeFailure => status === 404 ? 'refused' : failureOf(status)

    const read = async (code: string): Promise<ShortCodeResult<{ payload: string }>> => {
        const answer = await request(`${origin}/v1/${documents}/${COLLECTION}/${code}?${key}`)
        if (answer?.status !== 200) return fail(failureOf(answer?.status))
        const payload = payloadIn(answer.body)
        if (typeof payload !== 'string') return fail('unreachable')
        return isStored(payload) ? { ok: true, payload } : fail('mismatch')
    }

    const lookupOne = async (code: string): Promise<ShortCodeResult<{ code: string, payload: string }>> => {
        const known = recall(codeEntry + code)
        if (known !== null && isStored(known) && await opens(known) && (await tryFullCode(known))?.startsWith(code)) return { ok: true, code, payload: known }
        const found = await read(code)
        if (!found.ok) return found
        const full = await tryFullCode(found.payload)
        if (full === null) return fail('no-hashing')
        if (!full.startsWith(code) || !await opens(found.payload)) return fail('mismatch')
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

    let maker: Maker | null = null
    // Keeps one account per visit where storage is blocked or full.
    let lastRefreshToken: string | null = null

    const signedIn = (uid: unknown, idToken: unknown, refreshToken: unknown): ShortCodeResult<Maker> => {
        if (typeof uid !== 'string' || typeof idToken !== 'string' || typeof refreshToken !== 'string') return fail('unreachable')
        maker = { uid, idToken }
        lastRefreshToken = refreshToken
        store(makerEntry, refreshToken)
        return { ok: true, ...maker }
    }

    const signIn = async (): Promise<ShortCodeResult<Maker>> => {
        if (maker) return { ok: true, ...maker }
        const refreshToken = lastRefreshToken ?? recall(makerEntry)
        if (refreshToken !== null) {
            const renewed = await request(`${authPrefix}securetoken.googleapis.com/v1/token?${key}`, {
                method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
            })
            if (renewed?.status === 200) {
                const { user_id, id_token, refresh_token } = (renewed.body ?? {}) as Record<string, unknown>
                return signedIn(user_id, id_token, refresh_token)
            }
            // Only 400 rejects the token itself, and Google limits new accounts per address.
            if (renewed?.status !== 400) return fail(savingFailureOf(renewed?.status))
        }
        const created = await request(`${authPrefix}identitytoolkit.googleapis.com/v1/accounts:signUp?${key}`, {
            method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ returnSecureToken: true }),
        })
        if (created?.status !== 200) return fail(savingFailureOf(created?.status))
        const { localId, idToken, refreshToken: first } = (created.body ?? {}) as Record<string, unknown>
        return signedIn(localId, idToken, first)
    }

    const asMaker = async ({ idToken }: Maker, method: 'batchGet' | 'commit', body: unknown): Promise<Answer | null> => {
        const answer = await request(`${origin}/v1/${documents}:${method}?${key}`, {
            method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${idToken}` }, body: JSON.stringify(body),
        })
        // The server judges expiry, because the local clock can be wrong.
        if (answer?.status === 401 || answer?.status === 403) maker = null
        return answer
    }

    /* Also writes the counter. 'refused' is worth one more try, after reading the code again. */
    const save = async (code: string, payload: string): Promise<ShortCodeResult<object>> => {
        const signed = await signIn()
        if (!signed.ok) return signed
        const name = `${documents}/m/${signed.uid}`
        const counted = await asMaker(signed, 'batchGet', { documents: [name] })
        if (counted?.status !== 200) return fail(savingFailureOf(counted?.status))
        const [counter] = (Array.isArray(counted.body) ? counted.body : []) as {
            readTime?: string, found?: { fields?: { n?: { integerValue?: string }, d?: { timestampValue?: string } } }
        }[]
        if (!counter?.readTime) return fail('unreachable')
        const { n, d } = counter.found?.fields ?? {}
        const fresh = !counter.found || Date.parse(counter.readTime) - Date.parse(d?.timestampValue ?? '') >= WINDOW
        if (!fresh && Number(n?.integerValue) >= ALLOWANCE) return fail('allowance')
        const fields = { c: { stringValue: code }, ...(fresh && { n: { integerValue: '1' } }) }
        const saved = await asMaker(signed, 'commit', { writes: [
            { update: { name: `${documents}/${COLLECTION}/${code}`, fields: { p: { stringValue: payload } } }, currentDocument: { exists: false } },
            {
                update: { name, fields },
                updateMask: { fieldPaths: Object.keys(fields) },
                updateTransforms: [fresh ? { fieldPath: 'd', setToServerValue: 'REQUEST_TIME' } : { fieldPath: 'n', increment: { integerValue: '1' } }],
            },
        ] })
        if (saved?.status !== 200) return fail(savingFailureOf(saved?.status))
        return Array.isArray((saved.body as { writeResults?: unknown } | null)?.writeResults) ? { ok: true } : fail('unreachable')
    }

    /* Writes to the public database and may create an account, so call it only when the user asks for a short link. */
    const shorten = async (payload: string): Promise<ShortCodeResult<{ code: string }>> => {
        if (!isStored(payload) || !await opens(payload)) return fail('invalid-payload')
        const full = await tryFullCode(payload)
        if (full === null) return fail('no-hashing')
        const known = recall(payloadEntry + payload)
        if (known !== null && known.length >= SHORTEST && full.startsWith(known)) return { ok: true, code: known }
        for (let length = SHORTEST; length <= LONGEST; length += 1) {
            const code = full.slice(0, length)
            // Reading first keeps a reused code free of both an account and the allowance.
            let held = await read(code)
            for (let attempt = 0; !held.ok && held.reason === 'not-found'; attempt += 1) {
                // The second try is for an expired token, or for another tab or person writing at the same moment.
                if (attempt === 2) return fail('refused')
                const saved = await save(code, payload)
                if (!saved.ok && saved.reason !== 'refused' && saved.reason !== 'unreachable') return saved
                held = saved.ok ? { ok: true, payload } : await read(code)
                // A save whose answer got lost may still have landed.
                if (!saved.ok && saved.reason === 'unreachable' && !held.ok) return saved
            }
            if (!held.ok && held.reason !== 'mismatch') return held
            if (!held.ok || held.payload !== payload) continue
            remember(code, payload)
            return { ok: true, code }
        }
        return fail('taken')
    }

    return { lookup, shorten }
}
export type ShortCodes = ReturnType<typeof createShortCodes>
