import { ease } from '../star/prominences/curve.js'
import { createFarStars } from './far.js'
import { partsOf } from './looks.js'
import { createQueue } from './queue.js'
import { BUILD, FARTHER, NEARER, acrossOf, isBig } from './size.js'
import { createStar } from './star.js'
import { createClock, createTurner, loopOf } from './turn.js'
import { createWardrobe } from './wardrobe.js'

// Seconds a trade takes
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
// The order of builds: the star that the view opens on, a hint and then its live corona, stars that came close, a pulsar, and quiet moments
const [FIRST, HINT, HINT_FAR, NEAR, PULSAR, IDLE] = [0, 1, 2, 3, 5, 6]
// A star that shrank below this share of BUILD before it was done isn't built any further
const PASSED = 0.8
// Pixels across a star that a flight to another one passes, from which it builds before the camera rests
const PASSING = 160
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
    // Not on WebGL2, where a borrowed ball costs up to 11% of a frame
    const wardrobe = createWardrobe(THREE, { entries: renderer.backend?.gl ? [] : stars.map(({ entry }) => entry) })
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
        return { entry: from.entry, from, holder, near: null, work: null, first: false, state: 'far', share: 1, swell: 1, lit: 0, shown: false, idle: 0, across: 0, away: 0, visible: false, opening: false }
    })
    const clock = createClock()
    const [view, seen, ball] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()]
    // Settles whatever a host still waits for when the field goes
    let end = null
    const ended = new Promise((resolve) => { end = () => { resolve([]) } })
    const queue = createQueue()
    let [last, gone, host, loading, warming] = [null, false, null, null, null]
    // `arrived` once the camera rested at the hinted star
    let [hinted, arrived] = [null, false]
    // By place: the build of a live corona, and the rank it has without a hint
    const enlivening = new Map()
    // `kindled` once the prominences' shader was tried
    let [quiet, kindled, stocking] = [0, false, null]
    const [stood, stoodAt] = [new THREE.Matrix4(), new THREE.Vector3()]
    const ranked = all.map((_, i) => i)
    const splits = (i) => { const star = all[i]; return star.entry.type === 'pulsar' ? star.near !== null && star.across > NEARER : star.share < 1 && star.visible }

    const rankOf = (star) => {
        if (star.first) return FIRST
        if (star === hinted) return HINT
        // The bigger one first
        return star.entry.type === 'pulsar' ? PULSAR : NEAR + 1 / (1 + star.across)
    }
    const build = (star, flames = false) => {
        star.state = 'building'
        const near = star.near = createStar(THREE, star.entry, { wardrobe, build: (run) => queue.ask(run, () => (star.near === near ? rankOf(star) : null), star) })
        star.work = near.prepare(host, { flames }).then(() => {
            if (gone || star.near !== near) return
            near.group.visible = false
            star.holder.add(near.group)
            Object.assign(star, { state: 'ready', opening: star.first })
        }).catch((error) => {
            // A failed build leaves the far star up
            near.dispose()
            if (gone || star.near !== near) return
            Object.assign(star, { near: null, state: 'failed' })
            console.error(error)
        })
    }
    const isWanted = (star) => star.first || star === hinted
    /* A star that builds because it came close. The next one waits for it. */
    const isComing = (star) => star.state === 'building' && star.entry.type !== 'pulsar' && !isWanted(star)
    const undress = (star) => {
        star.near.dispose()
        Object.assign(star, { near: null, state: 'far', idle: 0 })
    }
    const dropPassed = (star) => { if (isComing(star) && star.across < BUILD * PASSED) undress(star) }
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
    /* Builds a star with its flames, and gives back whether all of it worked */
    const readyUp = async (star) => {
        if (star.state === 'far') build(star, true)
        // It may be on its way already, and then without flames
        const { near } = star
        const [whole] = await Promise.all([near?.prepare(host, { flames: true }).catch(() => false), star.work])
        return !gone && near !== null && star.near === near && whole
    }
    const openOn = async (star) => {
        star.first = true
        const whole = await readyUp(star)
        star.first = false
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
        if (pulsar?.state === 'far' && isLit(pulsar)) build(pulsar)
        return whole ? lost : [...new Set([...await lost, first])]
    }
    /* An `asked` one builds without a hint too, and `atOnce` skips the queue, because warm() may block */
    const enliven = (i, { asked = true, atOnce = false } = {}) => {
        const known = enlivening.get(i)
        if (known) {
            known.asked ||= asked
            return known.work
        }
        const one = { asked, work: null }
        enlivening.set(i, one)
        const run = () => far.enliven(i, () => gone)
        const rank = () => (all[i] === hinted ? HINT_FAR : one.asked ? IDLE : null)
        // Its files first, so that no other build waits for the network
        one.work = far.fetch(i).then(() => (atOnce ? run() : queue.ask(run, rank))).then((live) => {
            enlivening.delete(i)
            if (live) still.delete(i)
            else if (live === false) still.add(i)
        })
        return one.work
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
    /* The prominences go first, because every star that has them shares their one shader */
    const getAhead = (calm) => {
        if (loading || warming || stocking || enlivening.size || all.some(({ state }) => state === 'building')) return
        const fire = kindled ? null : all.filter(isLit).map(({ entry }) => partsOf(entry).fire).find(Boolean)
        if (fire) {
            kindled = true
            // A star that came close meanwhile waits for it, and lends it its rank
            const rank = () => Math.min(IDLE, ...all.filter(({ near, entry }) => near && partsOf(entry).fire).map(rankOf))
            stocking = wardrobe.stock('fire', fire, (piece) => queue.ask(() => wardrobe.compile(piece, host), rank))
                .catch((error) => { if (!gone) console.error(error) }).finally(() => { stocking = null })
        } else {
            const [next] = calm ? [] : far.still().filter((i) => all[i].visible && all[i].share > 0 && all[i].across >= LIVELY).sort((a, b) => all[b].across - all[a].across)
            if (next === undefined) return
            enliven(next)
        }
        // So that short builds don't start back to back
        quiet = 0
    }
    const warmUp = async (atOnce) => {
        await loading
        await stocking
        for (let [i] = far.still(true); !gone && i !== undefined; [i] = far.still(true)) await enliven(i, { atOnce: true })
        const lost = new Set(still)
        const [wearers, waiting] = [new Map(), []]
        const wear = (i, kind, part) => {
            if (!wearers.has(part.key)) {
                wearers.set(part.key, { kind, part, who: [] })
                waiting.push(wearers.get(part.key))
            }
            wearers.get(part.key).who.push(i)
        }
        for (const i of bySize(host.camera)) {
            if (!isLit(all[i])) continue
            for (const [kind, part] of Object.entries(wardrobe.partsOf(all[i].entry))) if (part && kind !== 'pulsar') wear(i, kind, part)
        }
        const make = async ({ kind, part, who }) => {
            try {
                await wardrobe.stock(kind, part, (piece) => (gone ? null : wardrobe.compile(piece, host)))
            } catch (error) {
                if (gone) return
                for (const i of who) {
                    const other = wardrobe.partsOf(all[i].entry)[kind]
                    if (other.key === part.key) lost.add(i)
                    else wear(i, kind, other)
                }
                console.error(error)
            }
        }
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
            if (star.state === 'far' && light > 0 && !loading) build(star)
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

        const passing = hinted && !arrived && quiet < QUIET
        if (star.state === 'far' && across > (passing ? PASSING : BUILD) && star.visible && !all.some(isComing)) build(star)
        dropPassed(star)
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
        star.idle = star.state === 'ready' && across < BUILD && !isWanted(star) ? star.idle + gap : 0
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
        focus: (index) => {
            const star = all[index] ?? null
            const before = hinted
            if (star !== before) [hinted, arrived] = [star, false]
            if (before) dropPassed(before)
            if (gone || !host || !star || !isLit(star)) return Promise.resolve(false)
            const whole = Promise.race([ended.then(() => false), readyUp(star)])
            if (far.still().includes(index)) enliven(index, { asked: false })
            return whole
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
            if (heldStill(camera, gap)) {
                arrived ||= hinted?.state === 'near'
                getAhead(calm)
            }
            far.refresh(gap)

            ranked.sort((a, b) => all[b].away - all[a].away)
            ranked.forEach((i, rank) => { all[i].near?.order(order + (rank + 1) * slot, BODY * slot, order) })
            far.draw(ranked, splits, orderAfter)
        },
        dispose: () => {
            if (gone) return
            gone = true
            end()
            queue.close()
            for (const star of all) star.near?.dispose()
            far.dispose()
            wardrobe.dispose()
            group.removeFromParent()
        },
    }
}
