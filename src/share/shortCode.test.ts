import { afterEach, describe, expect, it, vi } from 'vitest'
import { createShortCodes, fullCode, normalizeCode } from './shortCode'

const PAYLOAD = '4k8Tz'
// Stands in for decodeShare
const UNOPENABLE = '00000'

const memory = () => {
    const entries = new Map<string, string>()
    return { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value) } }
}

/* A Firestore that holds codes; `taken` is its answer to a create over one. */
const server = (taken = 409) => {
    const codes = new Map<string, string>()
    const document = (payload: string): Response => Response.json({ fields: { p: { stringValue: payload } } })
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        const url = new URL(String(input))
        if (init?.method !== 'POST') {
            const held = codes.get(url.pathname.split('/').at(-1)!)
            return held === undefined ? Response.json({}, { status: 404 }) : document(held)
        }
        const code = url.searchParams.get('documentId')!
        if (codes.has(code)) return Response.json({}, { status: taken })
        const payload = JSON.parse(String(init.body)).fields.p.stringValue as string
        codes.set(code, payload)
        return document(payload)
    })
    return { codes, fetch }
}
const client = (fetch: typeof globalThis.fetch, storage: () => Pick<Storage, 'getItem' | 'setItem'> = memory, projectId = 'demo') =>
    createShortCodes({ projectId, apiKey: 'a key', opens: (payload) => payload !== UNOPENABLE, fetch, storage })

describe('short codes', () => {
    afterEach(() => { vi.restoreAllMocks() })

    it('reads typed codes, rude words included', () => {
        expect(normalizeCode('BALLS')).toBe('BALLS')
        expect(normalizeCode(' 7k9pm ')).toBe('7K9PM')
        expect(normalizeCode('b0l1s')).toBe('BOLIS')
        for (const typed of ['', 'BALL', 'BALLSBALL', 'BAL-S', 'BÄLLS', 'BALLſ', '../../x']) expect(normalizeCode(typed)).toBeNull()
    })

    it('always gives a payload the same code', async () => {
        expect(await fullCode(PAYLOAD)).toBe('KM75HX3F')
        for (let index = 0; index < 50; index += 1) expect(await fullCode(`payload${index}`)).toMatch(/^[2-9A-Z]{8}$/)
    })

    it('saves once, then answers both directions from storage', async () => {
        const { codes, fetch } = server()
        const code = (await fullCode(PAYLOAD)).slice(0, 5)
        const storage = memory()
        const saver = client(fetch, () => storage)
        expect(fetch).not.toHaveBeenCalled()
        for (let press = 0; press < 2; press += 1) expect(await saver.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(await saver.lookup(code.toLowerCase())).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(codes.get(code)).toBe(PAYLOAD)

        const openerStorage = memory()
        const opener = client(fetch, () => openerStorage)
        for (let visit = 0; visit < 2; visit += 1) expect(await opener.lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(await opener.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(fetch).toHaveBeenCalledTimes(2)

        // Another project shares the browser's storage but not its codes.
        expect(await client(fetch, () => storage, 'fork').shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(await client(fetch, () => storage, 'fork').lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(fetch).toHaveBeenCalledTimes(4)
    })

    it.each([409, 403])('lengthens a code another world holds, and finds its own again (%i)', async (taken) => {
        const { codes, fetch } = server(taken)
        const full = await fullCode(PAYLOAD)
        codes.set(full.slice(0, 5), 'another')
        for (let person = 0; person < 2; person += 1) expect(await client(fetch).shorten(PAYLOAD)).toEqual({ ok: true, code: full.slice(0, 6) })
        expect(codes.size).toBe(2)
        for (let length = 6; length <= 8; length += 1) codes.set(full.slice(0, length), 'another')
        expect(await client(fetch).shorten(PAYLOAD)).toEqual({ ok: false, reason: 'taken' })
    })

    it('says why it failed', async () => {
        const answering = (status: number) => client(async () => Response.json({}, { status }))
        const failing = client(async () => { throw new TypeError('Failed to fetch') })
        const code = (await fullCode(PAYLOAD)).slice(0, 5)
        for (const [codes, saving, opening] of [
            [failing, 'unreachable', 'unreachable'], [answering(503), 'unreachable', 'unreachable'], [answering(429), 'quota', 'quota'],
            [answering(403), 'refused', 'refused'], [answering(400), 'refused', 'refused'], [answering(404), 'refused', 'not-found'],
            [client(async () => new Response('<html>')), 'unreachable', 'unreachable'],
        ] as const) {
            expect(await codes.shorten(PAYLOAD)).toEqual({ ok: false, reason: saving })
            expect(await codes.lookup(code)).toEqual({ ok: false, reason: opening, code })
        }
        const { codes, fetch } = server()
        expect(await client(fetch).lookup('no!')).toEqual({ ok: false, reason: 'invalid-code' })
        expect(fetch).not.toHaveBeenCalled()
        codes.set(code, 'not the payload this code belongs to')
        expect(await client(fetch).lookup(code)).toEqual({ ok: false, reason: 'mismatch', code })
    })

    it('opens the first of several codes that exists', async () => {
        const { codes, fetch } = server()
        const code = (await fullCode(PAYLOAD)).slice(0, 5)
        codes.set(code, PAYLOAD)
        expect(await client(fetch).lookup(['DEBUG', code])).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(await client(fetch).lookup(['DEBUG', 'WORDS', 'WORDY', code])).toEqual({ ok: false, reason: 'not-found', code: 'WORDY' })
        expect(await client(fetch).lookup(['DEBUG', 'debug', ' DEBUG', 'no!', code])).toEqual({ ok: true, code, payload: PAYLOAD })
        const unopenable = (await fullCode(UNOPENABLE)).slice(0, 5)
        codes.set(unopenable, UNOPENABLE)
        expect(await client(fetch, () => ({ getItem: () => UNOPENABLE, setItem: () => {} })).lookup([unopenable, code])).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(await client(fetch).lookup([])).toEqual({ ok: false, reason: 'invalid-code' })
        const offline = vi.fn(async () => { throw new TypeError('Failed to fetch') })
        expect(await client(offline).lookup(['DEBUG', code])).toEqual({ ok: false, reason: 'unreachable', code: 'DEBUG' })
        expect(offline).toHaveBeenCalledTimes(1)
    })

    it('never hashes or sends a bad payload, and reports a failed hash', async () => {
        const { codes, fetch } = server()
        const code = (await fullCode(PAYLOAD)).slice(0, 5)
        codes.set(code, PAYLOAD)
        const digest = vi.spyOn(crypto.subtle, 'digest')
        for (const payload of ['', 'abcd', 'abc-de', 'abc\ud800de', 'a'.repeat(513), 'a'.repeat(5_000_000), UNOPENABLE]) {
            expect(await client(fetch).shorten(payload)).toEqual({ ok: false, reason: 'invalid-payload' })
            const stored = client(fetch, () => ({ getItem: () => payload, setItem: () => {} }))
            expect(await stored.lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        }
        expect(digest).toHaveBeenCalledTimes(7)
        expect(codes.size).toBe(1)
        digest.mockRejectedValue(new DOMException('failed', 'OperationError'))
        expect(await client(fetch).shorten(PAYLOAD)).toEqual({ ok: false, reason: 'no-hashing' })
        expect(await client(fetch).lookup(code)).toEqual({ ok: false, reason: 'no-hashing', code })
        vi.stubGlobal('crypto', undefined)
        expect(await client(fetch).shorten(PAYLOAD)).toEqual({ ok: false, reason: 'no-hashing' })
        vi.unstubAllGlobals()
    })

    it('works without storage and distrusts a spoiled one', async () => {
        const code = (await fullCode(PAYLOAD)).slice(0, 5)
        const { codes, fetch } = server()
        const blocked = client(fetch, () => { throw new DOMException('denied', 'SecurityError') })
        expect(await blocked.shorten(PAYLOAD)).toEqual({ ok: true, code })
        const spoiled = client(fetch, () => ({ getItem: () => 'nonsense', setItem: () => {} }))
        expect(await spoiled.lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(await spoiled.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(codes.size).toBe(1)
    })
})
