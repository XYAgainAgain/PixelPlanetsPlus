import type { RockSpec } from './field'
import type { BuiltRock } from './mesh'
import type { RockReply, RockRequest } from './rock.worker'

export interface RockClient {
    /* Replaces the last request; delivery is never synchronous. */
    request: (spec: RockSpec) => void
    /* Delivers nothing afterward; the last client out stops the worker. */
    close: () => void
}

interface Client {
    deliver: (rock: BuiltRock, spec: RockSpec) => void
    fail: (reason: unknown) => void
    wanted: RockSpec | null
    // Last delivered rock, shared with other clients
    held: { key: string, rock: BuiltRock } | null
}

interface Job {
    id: number
    key: string
    spec: RockSpec
    owner: Client
    workersTried: number
    watchdog?: ReturnType<typeof setTimeout>
}

// ms; the slowest rock takes about 1.5 s on a busy desktop
const WORKER_TIMEOUT = 20_000
// Workers tried before the page builds the rock
const WORKERS_PER_JOB = 2

export const rockKey = ({ seed, scale, detail, craters = 1 }: RockSpec): string => `${seed} ${scale} ${detail} ${craters}`

const clients = new Set<Client>()
let worker: Worker | null = null
let job: Job | null = null
let lastId = 0

const waitingFor = (key: string): Client[] =>
    [...clients].filter(({ wanted }) => wanted !== null && rockKey(wanted) === key)

// The owner still gets its rock after asking for a newer one, so a slider drag shows progress
const needed = ({ key, owner }: Job): boolean =>
    waitingFor(key).length > 0 || (clients.has(owner) && owner.wanted !== null)

const settle = (done: Job): Client[] => {
    clearTimeout(done.watchdog)
    job = null
    const waiting = waitingFor(done.key)
    for (const client of waiting) client.wanted = null
    startNext()
    return waiting
}

const finish = (done: Job, rock: BuiltRock): void => {
    const waiting = new Set(settle(done))
    if (clients.has(done.owner)) waiting.add(done.owner)
    for (const client of waiting) {
        client.held = { key: done.key, rock }
        client.deliver(rock, done.spec)
    }
}

const giveUp = (failed: Job, reason: unknown): void => {
    for (const client of settle(failed)) client.fail(reason)
}

// Rechecked before the build, which blocks the page
const buildHere = (current: Job): void => {
    import('./mesh').then(({ buildRock }) => job === current ? buildRock(current.spec) : null).then(
        (rock) => { if (rock && job === current) finish(current, rock) },
        (reason: unknown) => { if (job === current) giveUp(current, reason) },
    )
}

const stopWorker = (): void => {
    worker?.terminate()
    worker = null
}

const dropWorker = (reason: unknown): void => {
    console.warn('The asteroid worker failed.', reason)
    stopWorker()
    if (!job) return
    if (waitingFor(job.key).length > 0) run(job)
    else settle(job)
}

const openWorker = (): Worker | null => {
    if (worker) return worker
    try {
        const opened = new Worker(new URL('./rock.worker.ts', import.meta.url), { type: 'module' })
        opened.onmessage = ({ data }: MessageEvent<RockReply>) => { if (job?.id === data.id) finish(job, data.rock) }
        opened.onerror = (event) => { if (worker === opened) dropWorker(event.message) }
        worker = opened
    } catch (error) {
        console.warn('No asteroid worker here, so the page builds this one.', error)
    }
    return worker
}

const run = (current: Job): void => {
    clearTimeout(current.watchdog)
    const builder = current.workersTried < WORKERS_PER_JOB ? openWorker() : null
    if (!builder) {
        buildHere(current)
        return
    }
    current.workersTried += 1
    current.watchdog = setTimeout(() => { dropWorker('No answer') }, WORKER_TIMEOUT)
    builder.postMessage({ id: current.id, spec: current.spec } satisfies RockRequest)
}

const startNext = (): void => {
    if (job) {
        if (needed(job)) return
        clearTimeout(job.watchdog)
        job = null
        stopWorker()
    }
    // Newest client first, so an export waits on one other rock at most
    const owner = [...clients].reverse().find((client) => client.wanted !== null)
    if (!owner?.wanted) return
    job = { id: lastId += 1, key: rockKey(owner.wanted), spec: owner.wanted, owner, workersTried: 0 }
    run(job)
}

/* Clients share one worker and each other's rocks. */
export const openRockClient = (deliver: Client['deliver'], fail: Client['fail']): RockClient => {
    const client: Client = { deliver, fail, wanted: null, held: null }
    clients.add(client)
    return {
        request: (spec) => {
            client.wanted = spec
            const key = rockKey(spec)
            const held = [...clients].find((other) => other.held?.key === key)?.held
            if (!held) {
                startNext()
                return
            }
            queueMicrotask(() => {
                if (client.wanted !== spec || !clients.has(client)) return
                client.wanted = null
                client.held = held
                deliver(held.rock, spec)
            })
        },
        close: () => {
            clients.delete(client)
            startNext()
            if (clients.size === 0) stopWorker()
        },
    }
}
