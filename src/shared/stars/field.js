import { ease } from '../star/prominences/curve.js'
import { createFarStars } from './far.js'
import { partsOf } from './looks.js'
import { BUILD, FARTHER, NEARER, acrossOf, isBig } from './size.js'
import { createClock, createStar, createTurner, loopOf } from './star.js'
import { createWardrobe } from './wardrobe.js'

// Seconds a trade takes. Going out, the near star can be at the height of its pulse, and the far one never is.
const TRADE_IN = 0.33
const TRADE_OUT = 1
// Seconds over which a far star eases off the pulse that its near one had
const SETTLE = 0.5
// Seconds a near star stays dressed after it is small again
const KEEP = 4
// Seconds a new far star takes to light up
const LIGHT_UP = 0.6
// Seconds; a longer frame is a stall
const LONGEST = 0.1
// Seconds that the camera has to hold still before shaders nobody asked for get built
const QUIET = 0.25
// Turned by this many radians, or moved by this share of the way to the nearest star, the camera isn't still
const MOVED = 0.001
// Pixels across a ball from which its corona's motion shows
const LIVELY = 20
// Share of a near star's slot in the drawing order that its meshes take, before the cards that go over it
const BODY = 0.85
// Star radii between the eye and a ball's highest ground that a far card needs, because it stands in front of the ball
const ROOM = 0.12

const toward = (from, to, step) => (from < to ? Math.min(to, from + step) : Math.max(to, from - step))

export const createStarField = (THREE, renderer, stars, { target = null, order = 0, saved = null } = {}) => {
    const layered = () => Object.assign(new THREE.Group(), { renderOrder: order })
    const group = layered()
    const wardrobe = createWardrobe(THREE)
    const far = createFarStars(THREE, renderer, stars.map(({ entry }) => entry), saved)
    group.add(far.group)
    far.group.renderOrder = order
    // The farthest cards, then each star by distance with the cards over it, all inside one whole number
    const slot = 1 / (stars.length + 1)
    const orderAfter = (rank) => (rank < 0 ? order : order + (rank + 1 + (1 + BODY) / 2) * slot)
    const [eye, camAt, turn, matrix, way] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Matrix4(), new THREE.Matrix4()]
    const turnBy = createTurner(THREE)
    const UPRIGHT = new THREE.Vector3(0, 1, 0)
    const all = stars.map((from) => {
        const holder = layered()
        group.add(holder)
        // `share` is the far card's cover
        return { entry: from.entry, from, holder, near: null, work: null, whole: true, state: 'far', share: 1, swell: 1, lit: 0, shown: false, idle: 0, across: 0, away: 0, visible: false, opening: false }
    })
    const clock = createClock()
    const [view, seen, ball] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()]
    // Settles whatever a host still waits for when the field goes
    let end = null
    const ended = new Promise((resolve) => { end = () => { resolve([]) } })
    let [last, building, gone, host, loading, enlivening, warming] = [null, null, false, null, null, null, null]
    // `kindled` once the prominences' shader was tried
    let [quiet, kindling, kindled] = [0, null, false]
    const [stood, stoodAt] = [new THREE.Matrix4(), new THREE.Vector3()]
    const ranked = all.map((_, i) => i)
    const splits = (i) => { const star = all[i]; return star.entry.type === 'pulsar' ? star.near !== null && star.across > NEARER : star.share < 1 && star.visible }

    const build = (star, opening = false) => {
        star.state = 'building'
        star.near = createStar(THREE, star.entry, { wardrobe })
        const { near } = star
        building = near.prepare(host, { flames: opening }).then((whole) => {
            building = null
            if (gone || star.near !== near) return
            near.group.visible = false
            star.holder.add(near.group)
            Object.assign(star, { state: 'ready', opening, whole })
        })
        // A failed build leaves the far star up
        star.work = building.catch((error) => {
            building = null
            near.dispose()
            if (gone) return
            Object.assign(star, { near: null, state: 'failed' })
            console.error(error)
        })
    }
    const undress = (star) => {
        star.near.dispose()
        Object.assign(star, { near: null, state: 'far', idle: 0 })
    }
    /* The biggest on screen first, and those without light last */
    const bySize = (camera) => {
        camera.updateWorldMatrix(true, false)
        camAt.setFromMatrixPosition(camera.matrixWorld)
        const sizes = all.map(({ holder, from }) => {
            holder.position.copy(from.position)
            holder.updateWorldMatrix(true, false)
            return (from.light ?? 1) > 0 ? from.radius / eye.setFromMatrixPosition(holder.matrixWorld).distanceTo(camAt) : 0
        })
        return all.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a])
    }
    const isLit = ({ from }) => (from.light ?? 1) > 0
    // Places of stars that kept a saved corona, because a live one failed
    const still = new Set()
    /* False when any part of the opening star failed, flames included */
    const openOn = async (star) => {
        if (star.state === 'far') {
            build(star, true)
            await star.work
            return star.state !== 'failed' && star.whole
        }
        // It may be on its way already, and then without flames
        await star.work
        if (gone || !star.near) return false
        const whole = await star.near.prepare(host, { flames: true })
        if (star.state === 'ready') star.opening = true
        return whole
    }
    const lightUp = async (shown, first) => {
        for (const star of all) if (star.state === 'failed') star.state = 'far'
        still.clear()
        kindled = false
        const lost = far.load(bySize(host.camera), far.prepare(host), (i) => {
            all[i].shown = true
            shown?.(i)
        }, () => gone)
        const near = all[first] ? openOn(all[first]) : true
        // Without the cards' shader no far star can draw, and that is the one failure a host has to know
        try { await lost } catch (error) { if (!gone) throw error }
        const whole = await near
        if (gone) return []
        // Last, because it takes many shaders and shows nothing until they are all done
        const pulsar = all.find((star) => star.entry.type === 'pulsar')
        if (pulsar?.state === 'far' && isLit(pulsar) && !building) build(pulsar)
        return whole ? lost : [...new Set([...await lost, first])]
    }
    // One star at a time, because Firefox stops drawing while it builds
    const enliven = (i) => {
        enlivening ??= far.enliven(i, () => gone).then((live) => {
            if (live) still.delete(i)
            else still.add(i)
            enlivening = null
        })
        return enlivening
    }
    /* Builds a part without a star to wear it. The wardrobe keeps it for the next one. */
    const stock = async (kind, part) => {
        const piece = await wardrobe.take(kind, part)
        if (!gone) await wardrobe.compile(piece, host)
        wardrobe.give(piece)
    }
    const heldStill = (camera, gap) => {
        const nearest = Math.min(...all.map(({ away }) => away))
        const now = camera.matrixWorld.elements
        const turned = stood.elements.some((value, i) => i < 11 && Math.abs(value - now[i]) > MOVED)
        if (turned || stoodAt.distanceTo(camAt) > MOVED * nearest) {
            stood.copy(camera.matrixWorld)
            stoodAt.copy(camAt)
            quiet = 0
        } else quiet += gap
        return quiet >= QUIET
    }
    /* Waits out every build that the field tracks. The prominences go first, because every star that has them shares their one shader. */
    const getAhead = (calm) => {
        if (loading || warming || building || enlivening || kindling) return
        const fire = kindled ? null : all.filter(isLit).map(({ entry }) => partsOf(entry).fire).find(Boolean)
        if (fire) {
            kindled = true
            kindling = stock('fire', fire).catch((error) => { if (!gone) console.error(error) }).finally(() => { kindling = null })
        } else {
            const [next] = calm ? [] : far.still().filter((i) => all[i].visible && all[i].share > 0 && all[i].across >= LIVELY).sort((a, b) => all[b].across - all[a].across)
            if (next === undefined) return
            enliven(next)
        }
        // So that short builds don't start back to back
        quiet = 0
    }
    /* Every near shader that a lit star may need, but no pulsar's */
    const warmUp = async (atOnce) => {
        await loading
        await kindling
        for (let [i] = far.still(); !gone && i !== undefined; [i] = far.still()) await enliven(i)
        const lost = new Set(still)
        const wearers = new Map()
        for (const i of bySize(host.camera)) {
            if (!isLit(all[i])) continue
            for (const [kind, part] of Object.entries(partsOf(all[i].entry))) {
                if (!part || kind === 'pulsar') continue
                if (wearers.has(part.key)) wearers.get(part.key).who.push(i)
                else wearers.set(part.key, { kind, part, who: [i] })
            }
        }
        const make = async ({ kind, part, who }) => {
            try {
                await stock(kind, part)
            } catch (error) {
                if (gone) return
                who.forEach((i) => lost.add(i))
                console.error(error)
            }
        }
        const waiting = [...wearers.values()]
        const work = async () => { while (waiting.length && !gone) await make(waiting.shift()) }
        await Promise.all(Array.from({ length: Math.min(atOnce, waiting.length) }, work))
        return gone ? [] : [...lost]
    }
    const step = (star, i, camera, height, { seconds, shown, gap, calm, crowd }) => {
        const { entry, holder, from } = star
        holder.position.copy(from.position)
        holder.scale.setScalar(from.radius)
        holder.updateWorldMatrix(true, false)
        star.away = eye.setFromMatrixPosition(holder.matrixWorld).distanceTo(camAt)
        star.lit = star.opening ? 1 : star.shown ? toward(star.lit, 1, gap / LIGHT_UP) : 0
        const light = Math.min(1, Math.max(0, from.light ?? 1)) * star.lit
        const axis = from.axis ?? UPRIGHT
        if (entry.type === 'pulsar') {
            if (star.state === 'far' && light > 0 && !building && !loading) build(star)
            if (star.state !== 'ready') return
            star.opening = false
            // Inside a ball there is nothing to see, and no way toward the eye to draw with
            star.near.group.visible = light > 0 && holder.worldToLocal(eye.copy(camAt)).length() > 1
            if (!star.near.group.visible) return
            star.near.fade(1, light)
            star.across = star.near.update(seconds, camera, height, { calm, axis, delta: gap }).across
            return
        }
        matrix.makeRotationFromQuaternion(turnBy(turn, entry, shown, axis)).premultiply(holder.matrixWorld)
        eye.copy(camAt).applyMatrix4(way.copy(matrix).invert()).y *= -1
        const across = star.across = acrossOf(eye, camera, height)
        ball.center.setFromMatrixPosition(holder.matrixWorld)
        // Room for the ball, prominences up to 1.8 star radii tall, and the corona's reach on top
        ball.radius = holder.matrixWorld.getMaxScaleOnAxis() * (2.9 + (entry.corona?.reach ?? 0)) + star.away / height
        const { squash, outline } = entry.settings
        const out = Math.hypot(eye.x, eye.y / (squash ?? 1), eye.z) / star.swell - 1
        star.visible = light > 0 && out > 0 && view.intersectsSphere(ball)

        if (star.state === 'far' && across > BUILD && star.visible && !building) build(star)
        if (star.state === 'ready' && across > NEARER) {
            // The map holds the star's first moment, so the near one starts there
            if (star.share === 1) star.near.restart()
            star.state = 'near'
            // The view opens on it, so there is no far picture to trade with
            if (star.opening) star.share = 0
            star.opening = false
        } else if (star.state === 'near' && across < FARTHER) star.state = 'ready'
        star.share = star.state === 'near' ? toward(star.share, 0, gap / TRADE_IN) : toward(star.share, 1, gap / TRADE_OUT)
        const cover = ease(0, 1, star.share)
        if (star.share < 1 && star.visible) {
            star.near.fade(1 - cover, light)
            star.swell = star.near.update(shown, camera, height, { crowd, axis }).swell
        } else star.swell += (1 - star.swell) * Math.min(1, gap / SETTLE)
        if (star.near && star.state !== 'building') star.near.group.visible = star.share < 1 && star.visible
        star.idle = star.state === 'ready' && across < BUILD ? star.idle + gap : 0
        if (star.idle > KEEP) undress(star)
        far.place(i, matrix, eye, across, { light: star.visible && out > (outline ?? 0) + ROOM ? cover * light : 0, swell: star.swell, turning: shown / loopOf(entry) })
    }

    return {
        group,
        far,
        stars: all,
        wardrobe,
        load: (camera, scene, shown, { first = null } = {}) => {
            if (gone) return Promise.resolve([])
            host = { renderer, camera, scene, target }
            // A load that already runs doesn't know of this star
            if (loading && all[first]) {
                return Promise.race([ended, loading.then(async (lost) => (gone || await openOn(all[first]) ? lost : [...new Set([...lost, first])]))])
            }
            loading ??= Promise.race([ended, lightUp(shown, first)]).finally(() => { loading = null })
            return loading
        },
        warm: ({ atOnce = 1 } = {}) => {
            if (gone || !host) return Promise.resolve([])
            warming ??= Promise.race([ended, warmUp(atOnce)]).finally(() => { warming = null })
            return warming
        },
        update: (seconds, camera, height, scene, { calm = false, delta = null } = {}) => {
            if (gone) return
            host = { renderer, camera, scene, target }
            const now = performance.now() / 1000
            const gap = Math.min(LONGEST, Math.max(0, Number.isFinite(delta) ? delta : last === null ? 0 : now - last))
            last = now
            const shown = clock(seconds, calm)
            camera.updateWorldMatrix(true, false)
            camAt.setFromMatrixPosition(camera.matrixWorld)
            view.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
            let crowd = 0
            for (const { share, visible, across } of all) if (share < 1 && visible && isBig(across)) crowd += 1
            all.forEach((star, i) => { step(star, i, camera, height, { seconds, shown, gap, calm, crowd: Math.max(1, crowd) }) })
            if (heldStill(camera, gap)) getAhead(calm)
            far.refresh()

            ranked.sort((a, b) => all[b].away - all[a].away)
            ranked.forEach((i, rank) => { all[i].near?.order(order + (rank + 1) * slot, BODY * slot, order) })
            far.draw(ranked, splits, orderAfter)
        },
        dispose: () => {
            if (gone) return
            gone = true
            end()
            for (const star of all) star.near?.dispose()
            far.dispose()
            wardrobe.dispose()
            group.removeFromParent()
        },
    }
}
