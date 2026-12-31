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
// Share of a near star's slot in the drawing order that its meshes take, before the cards that go over it
const BODY = 0.85
// Star radii between the eye and a ball's highest ground that a far card needs, because it stands in front of the ball
const ROOM = 0.12

const toward = (from, to, step) => (from < to ? Math.min(to, from + step) : Math.max(to, from - step))

export const createStarField = (THREE, renderer, stars, { target = null, order = 0 } = {}) => {
    const layered = () => Object.assign(new THREE.Group(), { renderOrder: order })
    const group = layered()
    const wardrobe = createWardrobe(THREE)
    const far = createFarStars(THREE, renderer, stars.map(({ entry }) => entry))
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
        return { entry: from.entry, from, holder, near: null, state: 'far', share: 1, swell: 1, lit: 0, shown: false, idle: 0, across: 0, away: 0, visible: false }
    })
    const clock = createClock()
    const [view, seen, ball] = [new THREE.Frustum(), new THREE.Matrix4(), new THREE.Sphere()]
    let [last, building, gone, host, loading] = [null, null, false, null, null]
    const ranked = all.map((_, i) => i)
    const splits = (i) => { const star = all[i]; return star.entry.type === 'pulsar' ? star.near !== null && star.across > NEARER : star.share < 1 && star.visible }

    const build = (star) => {
        star.state = 'building'
        star.near = createStar(THREE, star.entry, { wardrobe })
        const { near } = star
        building = near.prepare(host).then(() => {
            building = null
            if (gone || star.near !== near) return
            near.group.visible = false
            star.holder.add(near.group)
            star.state = 'ready'
        })
        // A failed build leaves the far star up
        building.catch((error) => {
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
    /* Shaders ahead of time, and only for stars that can be seen */
    const warm = async (star, built) => {
        if ((star.from.light ?? 1) <= 0) return
        for (const [kind, part] of Object.entries(partsOf(star.entry))) {
            if (!part || kind === 'pulsar' || built.has(part.key)) continue
            built.add(part.key)
            const piece = await wardrobe.take(kind, part)
            if (!gone) await wardrobe.compile(piece, host)
            wardrobe.give(piece)
            if (gone) return
        }
    }
    const lightUp = async (shown) => {
        // The one failure that no star can do without
        try { await far.prepare(host) } catch (error) { if (!gone) throw error }
        const [built, plainer] = [new Set(), new Set()]
        const lost = await far.load(async (i) => {
            const star = all[i]
            star.shown = true
            if (star.state === 'failed') star.state = 'far'
            try {
                shown?.(i)
                await warm(star, built)
            } catch (error) {
                plainer.add(i)
                console.error(error)
            }
        }, () => gone)
        for (const i of lost) plainer.add(i)
        return [...plainer]
    }
    const step = (star, i, camera, height, { seconds, shown, gap, calm, crowd }) => {
        const { entry, holder, from } = star
        holder.position.copy(from.position)
        holder.scale.setScalar(from.radius)
        holder.updateWorldMatrix(true, false)
        star.away = eye.setFromMatrixPosition(holder.matrixWorld).distanceTo(camAt)
        star.lit = star.shown ? toward(star.lit, 1, gap / LIGHT_UP) : 0
        const light = Math.min(1, Math.max(0, from.light ?? 1)) * star.lit
        const axis = from.axis ?? UPRIGHT
        if (entry.type === 'pulsar') {
            if (star.state === 'far' && light > 0 && !building) build(star)
            if (star.state !== 'ready') return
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
        load: (camera, scene, shown) => {
            if (gone) return Promise.resolve([])
            host = { renderer, camera, scene, target }
            loading ??= lightUp(shown).finally(() => { loading = null })
            return loading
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
            far.refresh()

            ranked.sort((a, b) => all[b].away - all[a].away)
            ranked.forEach((i, rank) => { all[i].near?.order(order + (rank + 1) * slot, BODY * slot, order) })
            far.draw(ranked, splits, orderAfter)
        },
        dispose: () => {
            if (gone) return
            gone = true
            for (const star of all) star.near?.dispose()
            far.dispose()
            wardrobe.dispose()
            group.removeFromParent()
        },
    }
}
