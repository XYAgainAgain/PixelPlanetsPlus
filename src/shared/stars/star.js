import { uniform } from 'three/tsl'
import { deadAngles, deadLoop, writeDead } from '../deadStar/surface.js'
import { writeCorona } from '../star/corona/card.js'
import { writeFire } from '../star/prominences/space.js'
import { meshAngles, starLoop, writeStar } from '../star/surface.js'
import { compileFor } from './compile.js'
import { finish } from './finish.js'
import { partsOf } from './looks.js'
import { createPending } from './pending.js'
import { fireShare, sizeOf, surfaceSamples } from './size.js'
import { PLACES, createWardrobe, hidingOf, solidOf } from './wardrobe.js'

export const loopOf = (entry) => (entry.type === 'deadStar' ? deadLoop : starLoop)(entry).seconds
const anglesOf = (entry, seconds) => (entry.type === 'deadStar' ? deadAngles : meshAngles)(entry, seconds / loopOf(entry))
export const createTurner = (THREE) => {
    const [up, turn, angles, spun] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(), new THREE.Euler(), new THREE.Quaternion()]
    return (rotation, entry, seconds, axis = null) => {
        const [tip, around, tilt] = anglesOf(entry, seconds)
        if (!axis) return rotation.setFromEuler(angles.set(tip, around, tilt, 'ZXY'))
        return rotation.setFromUnitVectors(up, turn.copy(axis)).multiply(spun.setFromAxisAngle(up, around))
    }
}

export const createClock = () => {
    let [shown, last] = [null, 0]
    return (seconds, calm) => {
        shown = shown === null ? seconds : calm ? shown : shown + seconds - last
        last = seconds
        return shown
    }
}

const arrange = (group, from, width, layer) => {
    group.traverse((each) => {
        if (each.isGroup) each.renderOrder = layer
        else if (each.isMesh) each.renderOrder = from + width * each.userData.place
    })
}

const createPulsarHost = (THREE, entry) => {
    // Its group turns by the pose, so an axis has to undo that first
    const [leaning, up, axisAt] = [new THREE.Quaternion().setFromEuler(new THREE.Euler(entry.pose.tip, 0, -entry.pose.tilt, 'ZXY')).invert(), new THREE.Vector3(0, 1, 0), new THREE.Vector3()]
    const group = new THREE.Group()
    const shine = uniform(1)
    const parts = partsOf(entry)
    let [pulsar, gone, prepared] = [null, false, null]
    const meshes = []
    const { track, after } = createPending()
    const ready = Promise.resolve(parts.pulsar && import('../pulsar/pulsar.js')).then((file) => {
        if (gone || !file) return
        pulsar = file.createPulsar(entry)
        pulsar.group.traverse((each) => { if (each.isMesh) meshes.push(each) })
        for (const material of new Set(meshes.map((mesh) => mesh.material))) finish(THREE, material, shine)
        meshes.sort((a, b) => a.renderOrder - b.renderOrder).forEach((mesh, i) => { mesh.userData.place = i / meshes.length })
        // Its lengths are body widths, and every star here has a ball of radius 1
        group.add(new THREE.Group().add(pulsar.group))
        group.children[0].scale.setScalar(1 / entry.settings.star)
    })
    return {
        group, ready,
        prepare: (host) => prepared ??= (async () => {
            await ready
            const lost = []
            for (const mesh of meshes) {
                if (gone) return false
                // Without one of its layers it still looks like a pulsar, and it has no far picture to fall back on
                await track(compileFor(host, mesh)).catch((error) => { lost.push(error); mesh.removeFromParent() })
            }
            if (lost.length && lost.length === meshes.length) throw lost[0]
            for (const error of lost) console.error(error)
            return lost.length === 0
        })(),
        order: (...range) => { arrange(group, ...range) },
        restart: () => {},
        fade: (share, light = 1) => { shine.value = light },
        update: (seconds, camera, height, { calm = false, axis = null, delta } = {}) => {
            if (!pulsar) return { across: 0, share: 0 }
            const { quaternion } = group.children[0]
            if (axis) quaternion.setFromUnitVectors(up, axisAt.copy(axis)).multiply(leaning)
            else quaternion.identity()
            return pulsar.update(seconds, camera, height, { calm, open: delta })
        },
        dispose: () => {
            if (gone) return
            gone = true
            group.removeFromParent()
            after(() => { pulsar?.dispose() })
        },
    }
}

export const createStar = (THREE, entry, { wardrobe = null } = {}) => {
    if (entry.type === 'pulsar') return createPulsarHost(THREE, entry)
    const parts = partsOf(entry)
    const closet = wardrobe ?? createWardrobe(THREE)
    const group = new THREE.Group()
    const worn = {}
    const clock = createClock()
    const eye = new THREE.Vector3()
    const turnBy = createTurner(THREE)
    let [began, share, light, gone, host] = [null, 1, 1, false, null]
    let range = [0, PLACES, 0]

    const dress = async (kind) => {
        if (gone) return
        const piece = await closet.take(kind, parts[kind])
        // Built while hidden, so that the first picture of it doesn't wait for a shader
        if (host && !gone) await closet.compile(piece, host)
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
            const [ball, corona, dead, fire] = ['ball', 'corona', 'dead', 'fire'].map((kind) => worn[kind]?.piece)
            const loop = loopOf(entry)
            const phase = (shown - began) / loop
            if (dead) {
                dead.d.eye.value.copy(eye)
                writeDead(dead.d, entry, samples, phase)
                dead.share.value = share
                dead.light.value = light
                dead.solid.value = solidOf(share, light)
                return { across, share, swell: 1 }
            }
            if (ball) {
                ball.s.eye.value.copy(eye)
                ball.most.value = surfaceSamples(across, crowd)
                ball.solid.value = solidOf(share, light)
                writeStar(ball.s, entry, samples, phase)
            }
            if (corona) {
                writeCorona(corona.c, entry, samples, phase, eye, shown / loop)
                corona.share.value = share
                corona.light.value = light
                corona.hiding.value = hidingOf(light)
            }
            const lit = share * light * fireShare(across)
            if (lit > 0 && parts.fire && !worn.fire) kindle()
            if (fire) {
                for (const mesh of fire.meshes) mesh.visible = lit > 0
                fire.share.value = lit
                fire.hiding.value = share * hidingOf(light) * fireShare(across)
                if (lit > 0) writeFire(fire.f, entry, height * camera.projectionMatrix.elements[5] / 2, phase, eye)
            }
            return { across, share, swell: ball?.s.swell.value ?? 1 }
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
