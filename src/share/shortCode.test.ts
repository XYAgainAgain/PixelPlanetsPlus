import { afterEach, describe, expect, it, vi } from 'vitest'
import { ALLOWANCE, createShortCodes, fullCode, normalizeCode } from './shortCode'

const PAYLOAD = '4k8Tz'
// Stands in for decodeShare
const UNOPENABLE = '00000'

const memory = () => {
    const entries = new Map<string, string>()
    return { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value) } }
}

/* Holds codes, accounts, and counters. `taken` is its answer to a create over a code, and a `late` code appears just after its first read. */
const server = (taken = 409) => {
    const codes = new Map<string, string>()
    const late = new Set<string>()
    const counters = new Map<string, { n: number, d: string }>()
    const calls: string[] = []
    const clock = { now: Date.parse('2030-01-01T00:00:00Z') }
    /* Statuses to answer with instead, by call and in order. */
    const refusals: Record<string, number[]> = {}
    let accounts = 0
    let tokens = 0
    const session = (uid: string) => ({ uid, idToken: `${uid} ${tokens += 1}`, refreshToken: `${uid} refresh` })
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        const url = new URL(String(input))
        const call = /signUp|token|batchGet|commit/.exec(url.pathname)?.[0] ?? 'read'
        calls.push(call)
        const refusal = refusals[call]?.shift()
        if (refusal) return Response.json({}, { status: refusal })
        if (call === 'read') {
            const code = url.pathname.split('/').at(-1)!
            const held = late.delete(code) ? undefined : codes.get(code)
            return held === undefined ? Response.json({}, { status: 404 }) : Response.json({ fields: { p: { stringValue: held } } })
        }
        if (call === 'signUp') {
            const { uid, ...rest } = session(`maker${accounts += 1}`)
            return Response.json({ localId: uid, ...rest })
        }
        if (call === 'token') {
            const uid = /^(maker\d+) refresh$/.exec((init!.body as URLSearchParams).get('refresh_token')!)?.[1]
            if (!uid) return Response.json({}, { status: 400 })
            const { idToken, refreshToken } = session(uid)
            return Response.json({ user_id: uid, id_token: idToken, refresh_token: refreshToken })
        }
        const uid = /^Bearer (maker\d+) \d+$/.exec(new Headers(init!.headers).get('Authorization')!)![1]!
        const counter = counters.get(uid)
        const now = new Date(clock.now).toISOString()
        if (call === 'batchGet') {
            const fields = counter && { n: { integerValue: String(counter.n) }, d: { timestampValue: counter.d } }
            return Response.json([{ readTime: now, ...(fields ? { found: { fields } } : { missing: uid }) }])
        }
        const [code, count] = JSON.parse(String(init!.body)).writes
        const name = code.update.name.split('/').at(-1) as string
        if (codes.has(name)) return Response.json({}, { status: taken })
        codes.set(name, code.update.fields.p.stringValue)
        counters.set(uid, count.update.fields.n ? { n: 1, d: now } : { n: counter!.n + 1, d: counter!.d })
        return Response.json({ writeResults: [{}, {}] })
    })
    return { codes, late, counters, calls, clock, refusals, fetch }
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
        const { codes, calls, fetch } = server()
        const code = (await fullCode(PAYLOAD)).slice(0, 5)
        const storage = memory()
        const saver = client(fetch, () => storage)
        expect(fetch).not.toHaveBeenCalled()
        for (let press = 0; press < 2; press += 1) expect(await saver.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(await saver.lookup(code.toLowerCase())).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(calls).toEqual(['read', 'signUp', 'batchGet', 'commit'])
        expect(codes.get(code)).toBe(PAYLOAD)
        calls.length = 0

        const openerStorage = memory()
        const opener = client(fetch, () => openerStorage)
        for (let visit = 0; visit < 2; visit += 1) expect(await opener.lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(await opener.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(calls).toEqual(['read'])

        // Another project shares the browser's storage but not its codes.
        expect(await client(fetch, () => storage, 'fork').shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(await client(fetch, () => storage, 'fork').lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(calls).toEqual(['read', 'read'])
    })

    it.each([409, 403])('lengthens a code another world holds, and finds its own again (%i)', async (taken) => {
        const { codes, late, calls, fetch } = server(taken)
        const full = await fullCode(PAYLOAD)
        codes.set(full.slice(0, 5), 'another')
        late.add(full.slice(0, 5))
        for (let person = 0; person < 2; person += 1) expect(await client(fetch).shorten(PAYLOAD)).toEqual({ ok: true, code: full.slice(0, 6) })
        expect(codes.size).toBe(2)
        expect(calls.filter((call) => call === 'signUp')).toHaveLength(1)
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

    it('counts codes against the allowance by the server clock', async () => {
        const { codes, counters, calls, clock, fetch } = server()
        const storage = memory()
        for (let index = 1; index <= ALLOWANCE; index += 1) expect(await client(fetch, () => storage).shorten(`payload${index}`)).toMatchObject({ ok: true })
        const maker = client(fetch, () => storage)
        expect(await maker.shorten(PAYLOAD)).toEqual({ ok: false, reason: 'allowance' })
        const code = (await fullCode('someone')).slice(0, 5)
        codes.set(code, 'someone')
        expect(await maker.shorten('someone')).toEqual({ ok: true, code })
        clock.now += 24 * 60 * 60 * 1000
        expect(await maker.shorten(PAYLOAD)).toMatchObject({ ok: true })
        expect([...counters]).toEqual([['maker1', { n: 1, d: new Date(clock.now).toISOString() }]])
        expect(calls.filter((call) => call === 'signUp')).toHaveLength(1)
    })

    it('renews an account, replaces a rejected one, and leaves the rest alone', async () => {
        const saving = async (refusals: Record<string, number[]>, storage = memory()) => {
            const host = server()
            Object.assign(host.refusals, refusals)
            const { ok } = await client(host.fetch, () => storage).shorten(PAYLOAD)
            return [ok, ...host.calls]
        }
        const known = () => {
            const storage = memory()
            storage.setItem('ppp:https://firestore.googleapis.com/demo:maker', 'maker1 refresh')
            return storage
        }
        const paid = ['batchGet', 'commit']
        expect(await saving({}, known())).toEqual([true, 'read', 'token', ...paid])
        expect(await saving({ token: [400] }, known())).toEqual([true, 'read', 'token', 'signUp', ...paid])
        for (const token of [403, 429, 503]) expect(await saving({ token: [token, token] }, known())).not.toContain('signUp')
        for (const expired of [401, 403]) {
            expect(await saving({ batchGet: [expired] })).toEqual([true, 'read', 'signUp', 'batchGet', 'read', 'token', ...paid])
            expect(await saving({ commit: [expired] })).toEqual([true, 'read', 'signUp', ...paid, 'read', 'token', ...paid])
        }
        expect(await saving({ commit: [409] })).toEqual([true, 'read', 'signUp', ...paid, 'read', ...paid])
        expect(await saving({ commit: [403, 403] })).toEqual([false, 'read', 'signUp', ...paid, 'read', 'token', ...paid, 'read'])
        expect(await saving({ signUp: [400, 400] })).toEqual([false, 'read', 'signUp', 'read', 'signUp', 'read'])
        expect(await saving({ commit: [503] })).toEqual([false, 'read', 'signUp', ...paid, 'read'])
    })

    it('finds a code that was saved but whose answer got lost', async () => {
        const { fetch } = server()
        const lossy: typeof globalThis.fetch = async (input, init) => {
            const answer = await fetch(input, init)
            return String(input).includes(':commit') ? Response.json({}, { status: 503 }) : answer
        }
        expect(await client(lossy).shorten(PAYLOAD)).toEqual({ ok: true, code: (await fullCode(PAYLOAD)).slice(0, 5) })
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
        const { codes, calls, fetch } = server()
        const blocked = client(fetch, () => { throw new DOMException('denied', 'SecurityError') })
        expect(await blocked.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(await blocked.shorten('payload')).toMatchObject({ ok: true })
        expect(calls.filter((call) => call === 'signUp')).toHaveLength(1)
        const spoiled = client(fetch, () => ({ getItem: () => 'nonsense', setItem: () => {} }))
        expect(await spoiled.lookup(code)).toEqual({ ok: true, code, payload: PAYLOAD })
        expect(await spoiled.shorten(PAYLOAD)).toEqual({ ok: true, code })
        expect(await spoiled.shorten('third')).toMatchObject({ ok: true })
        expect(codes.size).toBe(3)
    })
})
