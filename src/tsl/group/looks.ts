import type { NovaLook, StreamLook } from './contract'
import { spillOf } from './orbits'
import type { NovaId, StreamId, System } from './system'

const STREAMS: Readonly<Record<StreamId, () => Promise<{ readonly default: StreamLook }>>> = {
    silk: () => import('./streams/silk'),
    clots: () => import('./streams/clots'),
    braid: () => import('./streams/braid'),
}
export const NOVAS: Readonly<Record<NovaId, () => Promise<{ readonly default: NovaLook }>>> = {
    blast: () => import('./novas/blast'),
    bloom: () => import('./novas/bloom'),
    plain: () => import('./novas/plain'),
    petals: () => import('./novas/petals'),
    knots: () => import('./novas/knots'),
}

const streams: Partial<Record<StreamId, StreamLook>> = {}
export const streamLook = (id: StreamId): StreamLook | undefined => streams[id]
export const loadStream = (id: StreamId): Promise<void> => STREAMS[id]().then(({ default: look }) => { streams[id] = look })
export const streamOf = (system: System): StreamId | null => spillOf(system) && (system.streamLook ?? 'silk')
/* null when the system's gas can flow at once */
export const loadGas = (system: System): Promise<void> | null => {
    const id = streamOf(system)
    return id && !streams[id] ? loadStream(id) : null
}
