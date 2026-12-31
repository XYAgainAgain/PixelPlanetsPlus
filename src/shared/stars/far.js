import {
    Fn, If, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, float, int, length, max, min, mix, normalize, positionGeometry, sqrt, texture, uint, varying,
    vec2, vec3, vec4,
} from 'three/tsl'
import { hostColor, hostCover, hostLight } from '../light.js'
import { spreadSeed } from '../rng.js'
import { farColor, mapLevel, mapPlace } from '../star/far.js'
import { ease } from '../star/prominences/curve.js'
import { starBulge } from '../star/shape.js'
import { createBaker } from './bake.js'
import { compileFor } from './compile.js'
import { UNDER, frontSpan } from './flat.js'
import { partsOf, staysSaved } from './looks.js'
import { createPending } from './pending.js'

const COLORS = 7
const DEAD_COLORS = 6
// Turns a Dead Star's darker edge into the one that farColor() draws; the floor mirrors ../deadStar/heat.js
const DEAD_LIMB = 2
const DEAD_FLOOR = 0.36
// Seconds in which a live corona takes over from a saved one, on a star at least this many pixels across. On a smaller one the change doesn't show.
const FADE = 0.5
const FADES = 12
// Pixels across below which a star stays this size and gets dimmer instead, or it would blink between pixels
const LEAST = 2
// A floor that no star has, for one without its surface
const HIDDEN = -1
// Draw calls at most: one, and another for each near star with far ones in front of it
const RUNS = 6
// vec4s per star
const WIDTH = 7
const NAMES = ['rowX', 'rowY', 'rowZ', 'farEye', 'farShape', 'farEdge', 'farMore']

const hexOf = (text) => { const hex = parseInt(text.slice(1), 16); return [hex >> 16, hex >> 8 & 255, hex & 255] }
/* Seven colors on one scale. A Dead Star has six, so its scale is stretched over them. */
const rowOf = ({ type, colors }) => {
    if (type !== 'deadStar') return colors.slice(0, COLORS).map(hexOf)
    return Array.from({ length: COLORS }, (_, i) => {
        const at = Math.min(DEAD_COLORS - 1, Math.max(0, (i + 0.5) * DEAD_COLORS / COLORS - 0.5))
        const [low, high] = [Math.floor(at), Math.ceil(at)].map((step) => hexOf(colors[step]))
        return low.map((value, n) => Math.round(value + (high[n] - value) * (at - Math.floor(at))))
    })
}

const createCards = (THREE, most, material) => {
    const data = new THREE.InstancedInterleavedBuffer(new Float32Array(most * WIDTH * 4), WIDTH * 4, 1).setUsage(THREE.DynamicDrawUsage)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)).setIndex([0, 1, 2, 0, 2, 3])
    NAMES.forEach((name, i) => { geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, 4, i * 4)) })
    const mesh = Object.assign(new THREE.Mesh(geometry, material), { frustumCulled: false })
    let count = 0
    return {
        mesh,
        add: (row) => {
            data.array.set(row, count * WIDTH * 4)
            count += 1
        },
        count: () => count,
        /* Draws what add() got since the last send() */
        send: () => {
            mesh.visible = count > 0
            if (!count) return
            data.clearUpdateRanges()
            data.addUpdateRange(0, count * WIDTH * 4)
            data.needsUpdate = true
            geometry.instanceCount = count
            count = 0
        },
    }
}

const paint = (baker, palette, count) => {
    const flat = (name) => varying(attribute(name, 'vec4')).setInterpolation('flat')
    const [rowX, rowY, rowZ, eye, shape, edge, more] = NAMES.map((name) => attribute(name, 'vec4'))
    const [farEye, farShape, farEdge, farMore] = NAMES.slice(3).map(flat)
    /* The card's x and y and the way to the eye, for a round star of radius 1 */
    const axesOf = ({ x, y, z }) => {
        const wide = max(sqrt(x.mul(x).add(z.mul(z))), 0.000001).toVar()
        const long = sqrt(wide.mul(wide).add(y.mul(y))).toVar()
        const both = wide.mul(long)
        return { long, across: vec3(z.div(wide), 0.0, x.div(wide).negate()).toVar(), down: vec3(x.mul(y).div(both).negate(), wide.div(long), y.mul(z).div(both).negate()).toVar(), toward: vec3(x, y, z).div(long).toVar() }
    }
    const pixels = shape.w
    const level = varying(positionGeometry.xy.mul(max(edge.w, more.w).max(0.0).add(1.0).mul(shape.x.add(1.0)).add(float(3.0).div(pixels))))
    const vertexNode = Fn(() => {
        const { long, across, down, toward } = axesOf(eye)
        const tangent = long.div(sqrt(long.mul(long).sub(1.0)))
        // In front of the ball, which the near star may be drawing there
        const lift = shape.x.add(1.02)
        const at = across.mul(level.x).add(down.mul(level.y)).mul(tangent).mul(long.sub(lift).div(long)).add(toward.mul(lift))
        const placed = vec4(at.mul(vec3(1.0, shape.y.negate(), 1.0)).mul(shape.z), 1.0).toVar()
        return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(dot(rowX, placed), dot(rowY, placed), dot(rowZ, placed), 1.0))
    })()

    const layer = int(farEdge.z.add(0.5))
    const fragmentNode = Fn(() => {
        const { long, across, down, toward } = axesOf(farEye)
        const out = length(level).toVar()
        const way = level.div(max(out, 0.000001)).toVar()
        const near = float(1.0).div(long).toVar()
        const bulge = float(1.0).toVar()
        If(farShape.x.greaterThan(0.0), () => {
            const round = across.mul(way.x).add(down.mul(way.y)).mul(sqrt(near.mul(near).oneMinus())).add(toward.mul(near))
            const number = uint(farMore.x).add(uint(farMore.y).mul(65536))
            bulge.assign(starBulge(normalize(round.mul(vec3(1.0, farShape.y, 1.0))).toVar(), number, farShape.x, float(0.0)))
        })
        const radius = farShape.w.div(2.0)
        const cover = clamp(bulge.sub(out).mul(radius).add(0.5), 0.0, 1.0).mul(farEdge.y.lessThan(0.0).select(0.0, 1.0)).toVar()
        const high = out.div(bulge).sub(1.0).toVar()
        const turn = level.y.atan(level.x).div(2 * Math.PI).add(1.0).fract().toVar()
        /* Light and cover of one half of the corona */
        const rim = (part, from, to) => {
            const up = high.sub(from).div(max(to.sub(from), 0.0001)).toVar()
            const kept = texture(baker.rims, vec2(turn, up)).depth(layer.mul(2).add(part)).level(0).mul(up.greaterThan(0.0).and(up.lessThan(1.0)).select(1.0, 0.0)).toVar()
            return vec4(hostLight(kept.xyz), hostCover(kept.w)).toVar()
        }
        const back = rim(0, float(UNDER), farEdge.w)
        const seen = back.toVar()
        If(cover.greaterThan(0.0), () => {
            // A sight line passes this far from the center; the place it hits sits up from there, toward the eye
            const wide = min(out.div(bulge), 0.999).toVar()
            const slant = wide.div(sqrt(long.mul(long).sub(1.0))).toVar()
            const turned = float(1.0).div(sqrt(slant.mul(slant).add(1.0))).toVar()
            const off = slant.mul(long).mul(turned).toVar()
            const facing = sqrt(max(off.mul(off).oneMinus(), 0.0)).toVar()
            const side = across.mul(way.x).add(down.mul(way.y)).toVar()
            const place = side.mul(turned).add(toward.mul(slant).mul(turned)).mul(off).add(toward.mul(turned).sub(side.mul(slant).mul(turned)).mul(facing)).toVar()
            const texel = texture(baker.grounds, mapPlace(place)).depth(layer).level(mapLevel(farShape.w)).toVar()
            const colorAt = (at) => texture(palette, vec2(at, farEdge.z.add(0.5).div(count))).level(0).rgb
            const ground = hostColor(farColor(texel, facing, farEdge.x, farEdge.y, colorAt))
            seen.assign(mix(back, vec4(ground, 1.0), cover))
        })
        const front = rim(1, farMore.z, farMore.w)
        return front.add(seen.mul(front.w.oneMinus())).mul(farEye.w)
    })()
    return { vertexNode, fragmentNode }
}

export const createFarStars = (THREE, renderer, entries, saved = null) => {
    const count = entries.length
    const palette = new THREE.DataTexture(new Uint8Array(entries.flatMap((entry) => (entry.colors ? rowOf(entry) : Array(COLORS).fill([0, 0, 0])).flatMap((color) => [...color, 255]))), COLORS, count)
    Object.assign(palette, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true })
    const baker = createBaker(THREE, renderer, count, palette)
    const material = new THREE.MeshBasicNodeMaterial({ name: 'far stars', transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })
    Object.assign(material, paint(baker, palette, count))
    const runs = Array.from({ length: RUNS }, () => createCards(THREE, count, material))
    const group = new THREE.Group().add(...runs.map(({ mesh }) => mesh))
    const { track, after } = createPending()

    const stars = entries.map((entry, layer) => ({ entry, layer, made: null, tried: false, light: 0, shown: 1, row: new Float32Array(WIDTH * 4), at: new THREE.Vector3(), baked: null, across: 0, turning: 0 }))
    /* Pixels by which a star's corona is out of date */
    const stale = ({ at, across, baked, made, light }) => {
        if (!made?.rim || across < LEAST || !light) return 0
        if (!baked) return Infinity
        // A saved corona looks the same from every side, and only its blur goes by its size
        const turned = made.rim.saved ? 0 : Math.acos(Math.min(1, at.dot(baked.at) / at.length() / baked.at.length()))
        return across * (turned + 0.3 * Math.abs(Math.log2(across / baked.across)))
    }
    const refresh = (star) => {
        const { entry, layer, at, turning, across } = star
        baker.drawRim(star.made, entry, layer, at, turning, across, ease(0, 1, star.shown))
        star.baked = { at: at.clone(), across }
    }
    let [closed, loading] = [false, false]
    // Asked for once, and a file that is missing only means that every star gets baked here
    let known = Promise.resolve(saved).catch((error) => { if (!closed) console.error(error); return null })
    /* Also for a picture that is still loading */
    const release = () => {
        known?.then((kept) => { after(() => { baker.after(() => { kept?.image.close() }) }) })
        known = null
    }
    const letGo = () => {
        if (!known || loading || stars.some(({ made }) => made?.rim?.saved || made?.was)) return
        baker.tidy(true)
        release()
    }
    const picture = async ({ entry, layer }) => {
        const parts = partsOf(entry)
        const kept = await known
        return await baker.prepareSaved(kept, entry, parts, layer).catch((error) => { if (!closed) console.error(error); return null }) ?? baker.prepare(parts)
    }

    return {
        group,
        palette,
        load: async (order, ready, shown, stopped) => {
            // Until its end, because a star that waits for its turn may still draw from the saved picture
            loading = true
            const [lost, drawn] = [[], []]
            for (const star of stars) star.tried = false
            // All at once, because most drivers build several shaders at a time
            const jobs = order.map((i) => {
                const job = { star: stars[i], made: null, done: stars[i].entry.type === 'pulsar' || Boolean(stars[i].made?.whole) }
                job.ready = job.done ? null : picture(job.star).then((made) => { Object.assign(job, { made, done: true }) })
                return job
            })
            await ready
            for (const [n, { star, ready: built }] of jobs.entries()) {
                await built
                if (stopped()) return lost
                const { made } = jobs[n]
                if (made) {
                    baker.drawGround(made, star.entry, star.layer)
                    // Keeps only whether there is a ground, because tidy() disposes of what draws it
                    Object.assign(star, { made: { ...made, ground: Boolean(made.ground) }, baked: null, shown: 1 })
                    if (!made.whole) lost.push(star.layer)
                }
                drawn.push(star.layer)
                // The smaller copies are made for all layers together
                if (jobs[n + 1]?.done) continue
                baker.finishGrounds()
                for (const i of drawn.splice(0)) {
                    shown(i)
                    // The host may dispose of the field right there
                    if (stopped()) return lost
                }
            }
            baker.tidy(false)
            loading = false
            letGo()
            return lost
        },
        still: (all = false) => stars.filter(({ entry, made, tried }) => made?.rim?.saved && !tried && (all || !staysSaved(partsOf(entry)))).map(({ layer }) => layer),
        fetch: (i) => baker.fetchRim(partsOf(entries[i])).catch(() => {}),
        enliven: async (i, stopped) => {
            const star = stars[i]
            const rim = await baker.liveRim(partsOf(star.entry), [])
            if (stopped()) return true
            star.tried = true
            if (rim) Object.assign(star, { made: { ...star.made, rim, was: star.made.rim }, baked: null, shown: 0 })
            return Boolean(rim)
        },
        place: (i, matrix, eye, across, { light = 1, swell = 1, turning = 0 } = {}) => {
            const star = stars[i]
            const { entry, row, made } = star
            const { settings, corona } = entry
            const { outline = 0, squash = 1 } = settings
            const [limb, floor] = entry.type === 'deadStar' ? [settings.limb * DEAD_LIMB, DEAD_FLOOR] : [settings.limb, settings.floor]
            const m = matrix.elements
            star.at.copy(eye)
            Object.assign(star, { across, turning, light: made ? light : 0 })
            const size = Math.max(LEAST, across * swell)
            const seed = spreadSeed(settings.seed)
            const reach = made?.rim ? corona.reach : 0
            row.set([
                m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14],
                eye.x / swell, eye.y / squash / swell, eye.z / swell, star.light * Math.min(1, across * swell / LEAST) ** 2,
                outline, squash, swell * size / (across * swell), size,
                limb, made?.ground ? floor : HIDDEN, i, reach, seed & 65535, seed >>> 16, ...frontSpan(made?.rim?.front ? made.rim : undefined, reach),
            ])
        },
        refresh: (gap = Infinity) => {
            let [next, most] = [null, 0.5]
            for (const star of stars) {
                if (star.shown < 1) {
                    star.shown = star.light && star.across >= FADES ? Math.min(1, star.shown + gap / FADE) : 1
                    star.baked = null
                    if (star.shown === 1) {
                        star.made = { ...star.made, was: null }
                        letGo()
                    }
                }
                const off = stale(star)
                if (off === Infinity) refresh(star)
                else if (off > most) [next, most] = [star, off]
            }
            if (next) refresh(next)
        },
        draw: (ranked, splits, orderAfter) => {
            let [run, order] = [0, orderAfter(-1)]
            const send = () => {
                runs[run].mesh.renderOrder = order
                runs[run].send()
            }
            ranked.forEach((i, rank) => {
                if (splits(i)) {
                    if (runs[run].count() && run < RUNS - 1) {
                        send()
                        run += 1
                    }
                    order = orderAfter(rank)
                }
                if (stars[i].light > 0) runs[run].add(stars[i].row)
            })
            send()
            while (++run < RUNS) runs[run].send()
        },
        prepare: async (host) => { for (const { mesh } of runs) if (!closed) await track(compileFor(host, mesh)) },
        dispose: () => {
            closed = true
            group.removeFromParent()
            baker.stop()
            release()
            after(() => {
                for (const { mesh } of runs) mesh.geometry.dispose()
                material.dispose()
                // The cards' shader reads its pictures, and one that is still being built would make them again
                baker.dispose()
                baker.after(() => { palette.dispose() })
            })
        },
    }
}
