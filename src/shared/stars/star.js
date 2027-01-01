import { compileFor } from './compile.js'
import { partsOf } from './looks.js'
import { createPending } from './pending.js'
import { fireShare, sizeOf } from './size.js'
import { createClock, createTurner, loopOf } from './turn.js'
import { PLACES, createWardrobe } from './wardrobe.js'

export { createClock, createTurner, loopOf } from './turn.js'

const arrange = (group, from, width, layer) => {
    group.traverse((each) => {
        if (each.isGroup) each.renderOrder = layer
        else if (each.isMesh) each.renderOrder = from + width * each.userData.place
    })
}

const createPulsarHost = (THREE, entry, build) => {
    const group = new THREE.Group()
    let [worn, gone, prepared, shown] = [null, false, null, 1]
    const { track, after } = createPending()
    const ready = Promise.resolve(partsOf(entry).pulsar && import('./pulsarStar.js')).then((file) => {
        if (gone || !file) return
        worn = file.make(THREE, entry)
        group.add(worn.group)
    })
    return {
        group, ready,
        prepare: (host) => prepared ??= (async () => {
            await ready
            const lost = []
            const meshes = worn?.meshes ?? []
            for (const mesh of meshes) {
                if (gone) return false
                // Without one of its layers it still looks like a pulsar, and it has no far picture to fall back on
                await build(() => track(compileFor(host, mesh))).catch((error) => { lost.push(error); mesh.removeFromParent() })
            }
            if (lost.length && lost.length === meshes.length) throw lost[0]
            for (const error of lost) console.error(error)
            return lost.length === 0
        })(),
        order: (...range) => { arrange(group, ...range) },
        restart: () => {},
        fade: (share, light = 1) => { shown = light },
        update: (seconds, camera, height, { calm = false, axis = null, delta } = {}) => worn?.write(seconds, camera, height, { light: shown, calm, axis, delta }) ?? { across: 0, share: 0 },
        dispose: () => {
            if (gone) return
            gone = true
            group.removeFromParent()
            after(() => { worn?.dispose() })
        },
    }
}

export const createStar = (THREE, entry, { wardrobe = null, build = (run) => run() } = {}) => {
    if (entry.type === 'pulsar') return createPulsarHost(THREE, entry, build)
    const closet = wardrobe ?? createWardrobe(THREE)
    const parts = closet.partsOf(entry)
    const group = new THREE.Group()
    const worn = {}
    const clock = createClock()
    const eye = new THREE.Vector3()
    const turnBy = createTurner(THREE)
    let [began, share, light, gone, host] = [null, 1, 1, false, null]
    let range = [0, PLACES, 0]

    const pieceOf = async (kind, part) => {
        try {
            const piece = await closet.take(kind, part)
            // Built while hidden, so that the first picture of it doesn't wait for a shader
            if (host && !gone) await build(() => closet.compile(piece, host))
            return piece
        } catch (error) {
            const other = closet.partsOf(entry)[kind]
            if (gone || other.key === part.key) throw error
            console.error(error)
            return pieceOf(kind, other)
        }
    }
    const dress = async (kind) => {
        if (gone) return
        const piece = await pieceOf(kind, parts[kind])
        if (gone) return closet.give(piece)
        group.add(...piece.meshes)
        if (kind === 'corona' && !parts.corona.back) piece.meshes[0].removeFromParent()
        worn[kind].piece = piece
        arrange(group, ...range)
    }
    const wear = (kind) => {
        if (!parts[kind]) return null
        worn[kind] ??= { piece: null, done: dress(kind) }
        return worn[kind].done
    }
    /* Without its prominences, a star is still whole enough, so a failure here only gives back false */
    const kindle = async () => {
        if (worn.fire?.failed) delete worn.fire
        try { await wear('fire') } catch (error) {
            worn.fire.failed = true
            if (!gone) console.error(error)
            return false
        }
        return true
    }
    // Later in this turn, so that prepare() can come first
    const ready = Promise.resolve().then(() => Promise.all(['ball', 'corona', 'dead'].map(wear)))

    return {
        group,
        ready,
        prepare: async (next, { flames = false } = {}) => {
            host = next
            const [whole] = await Promise.all([!flames || kindle(), ready])
            return whole
        },
        order: (...next) => {
            range = next
            arrange(group, ...range)
        },
        restart: () => { began = null },
        fade: (next, level = 1) => { [share, light] = [next, level] },
        update: (seconds, camera, height, { calm = false, crowd = 1, axis = null } = {}) => {
            const shown = clock(seconds, calm)
            began ??= shown
            turnBy(group.quaternion, entry, shown, axis)
            group.updateWorldMatrix(true, false)
            group.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld)).y *= -1
            const { across, samples } = sizeOf(eye, camera, height)
            const loop = loopOf(entry)
            const moment = { eye, across, samples, crowd, phase: (shown - began) / loop, turning: shown / loop, share, light, focal: height * camera.projectionMatrix.elements[5] / 2 }
            if (parts.fire && !worn.fire && share * light * fireShare(across) > 0) kindle()
            for (const kind of ['dead', 'corona', 'fire']) worn[kind]?.piece?.write(entry, moment)
            return { across, share, swell: worn.ball?.piece?.write(entry, moment) ?? 1 }
        },
        dispose: () => {
            if (gone) return
            gone = true
            group.removeFromParent()
            for (const each of Object.values(worn)) {
                if (each.piece) closet.give(each.piece)
                each.piece = null
            }
            if (!wardrobe) closet.dispose()
        },
    }
}
