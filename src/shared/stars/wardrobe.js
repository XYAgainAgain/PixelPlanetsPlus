import { compileFor } from './compile.js'
import { loadBall, loadCorona, loadDead } from './looks.js'
import { createPending } from './pending.js'

// Ball, corona behind, prominences, and corona in front
export const PLACES = 4
// Unworn pieces per key, kept so that the next star doesn't wait for a shader
const SPARES = 3
const FILES = {
    ball: (part) => Promise.all([import('./ball.js'), loadBall(part)]),
    corona: (part) => Promise.all([import('./corona.js'), loadCorona(part)]),
    fire: () => Promise.all([import('./fire.js')]),
    dead: (part) => Promise.all([import('./dead.js'), loadDead(part)]),
}

/* Everything that tells two stars apart is a uniform, so a piece fits any star with the same key */
export const createWardrobe = (THREE, { spares = SPARES } = {}) => {
    const shapes = {}
    const shape = (name, make) => shapes[name] ??= make()
    const spare = []
    const stocking = new Map()
    const drop = ({ meshes, drop: dropped }) => {
        for (const mesh of meshes) mesh.material.dispose()
        dropped?.()
    }
    let closed = false
    const { track, after } = createPending()
    const fresh = async (kind, part) => {
        const [{ make }, looks] = await FILES[kind](part)
        const piece = Object.assign(make(THREE, part, looks, shape), { key: part.key, compiled: false })
        for (const mesh of piece.meshes) {
            mesh.userData.place = mesh.renderOrder / PLACES
            mesh.material.name = part.key
        }
        return piece
    }
    const take = async (kind, part) => {
        // One that is on its way comes sooner than another one would. If it fails, this one tells the star.
        await stocking.get(part.key)?.catch(() => {})
        const at = spare.findLastIndex(({ key }) => key === part.key)
        return at >= 0 ? spare.splice(at, 1)[0] : track(fresh(kind, part))
    }
    const give = (piece) => {
        for (const mesh of piece.meshes) mesh.removeFromParent()
        if (closed) drop(piece)
        else if (spare.filter(({ key }) => key === piece.key).length < spares) spare.push(piece)
        else drop(piece)
    }
    return {
        take,
        give,
        stock: (kind, part, build) => {
            const { key } = part
            if (!stocking.has(key)) {
                stocking.set(key, take(kind, part).then(async (piece) => {
                    await build(piece)
                    give(piece)
                }).finally(() => { stocking.delete(key) }))
            }
            return stocking.get(key)
        },
        compile: async (piece, host) => {
            if (piece.compiled) return
            try {
                for (const mesh of piece.meshes) if (!closed) await track(compileFor(host, mesh))
                piece.compiled = !closed
            } catch (error) {
                drop(piece)
                throw error
            }
        },
        spares: () => spare.length,
        dispose: () => {
            if (closed) return
            closed = true
            spare.splice(0).forEach(drop)
            after(() => { for (const each of Object.values(shapes)) each.dispose() })
        },
    }
}
