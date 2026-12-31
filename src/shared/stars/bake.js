import { Fn, attribute, clamp, float, ivec2, length, max, positionGeometry, texture, textureLoad, uniform, uv, varying, vec2, vec4, normalize, sRGBTransferEOTF } from 'three/tsl'
import { deadGlow } from '../deadStar/card.js'
import { createDeadUniforms, deadSurface, writeDead } from '../deadStar/surface.js'
import { createBandGeometry, createCorona } from '../star/corona/band.js'
import { createCoronaUniforms, writeCorona } from '../star/corona/card.js'
import { smoothTone } from '../star/corona/smooth.js'
import { MAP_SAMPLES, MAP_WIDTH, heatColor, mapDirection } from '../star/far.js'
import { createStarUniforms, starMap, writeStar } from '../star/surface.js'
import { checked } from './compile.js'
import { loadBall, loadCorona, loadDead } from './looks.js'
import { createPending } from './pending.js'
import { CELL, HEAT_LOW, HEAT_SPAN, savedKey } from './saved.js'

// A corona's picture: around the star, and from its lowest point to its reach
export const AROUND = 256
export const UP = 32
export const RIM_TEXEL = 2 * Math.PI / AROUND
export const UNDER = -0.05
const TURN = 2 * Math.PI
// Coronas with a few big arms, which would visibly jump when a live one replaces the picture from another side
const ONE_SIDED = ['wind']
// Where a quad's pixel reads in a texture, whose rows run down
const spot = vec2(uv().x, uv().y.oneMinus())
// Far enough that every sight line runs straight down
const AWAY = 1000

export const frontSpan = ({ front: [from, to] } = { front: [-1, 0] }, reach) => [from, to === null ? reach : 0.04]

/* The star's edge laid out flat, once around from left to right */
const withAngles = (THREE, geometry) => {
    const place = geometry.getAttribute('position')
    // Every segment's second row of vertices is a step further, and the last is a whole turn
    const angles = Float32Array.from({ length: place.count }, (_, i) => (Math.floor(i / 6) + Math.floor(i % 6 / 3)) / (place.count / 6))
    return geometry.setAttribute('around', new THREE.BufferAttribute(angles, 1))
}
const flatDisc = (THREE) => {
    const geometry = withAngles(THREE, createBandGeometry(THREE))
    const place = geometry.getAttribute('position')
    for (let i = 0; i < place.count; i += 1) {
        const out = place.getZ(i) / 2
        place.setXYZ(i, place.getX(i) * out, place.getY(i) * out, out)
    }
    return geometry
}

export const createBaker = (THREE, renderer, count, palette = null) => {
    const { Mesh, MeshBasicNodeMaterial, RenderTarget, Scene } = THREE
    const target = (width, height, more) => new RenderTarget(width, height, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false, ...more })
    const mips = { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }
    const grounds = target(MAP_WIDTH, MAP_WIDTH / 2, { ...mips, depth: count })
    grounds.texture.mipmapsAutoUpdate = false
    // Behind and in front, by turns
    const rims = target(AROUND, UP, { depth: 2 * count })
    const sharp = target(AROUND, UP, mips)

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const quad = new THREE.PlaneGeometry(2, 2)
    const [band, disc] = [withAngles(THREE, createBandGeometry(THREE)), flatDisc(THREE)]
    const clear = new THREE.Color()
    const eye = new THREE.Vector3()
    const plain = { depthTest: false, depthWrite: false, blending: THREE.NoBlending, side: THREE.DoubleSide }
    const materials = new Set()
    const sceneOf = (geometry, nodes) => {
        const material = Object.assign(new MeshBasicNodeMaterial(plain), nodes)
        materials.add(material)
        return new Scene().add(Object.assign(new Mesh(geometry, material), { frustumCulled: false }))
    }

    const onto = (to, layer, run) => {
        const { autoClear } = renderer
        const [before, cube, mip, alpha] = [renderer.getRenderTarget(), renderer.getActiveCubeFace(), renderer.getActiveMipmapLevel(), renderer.getClearAlpha()]
        renderer.getClearColor(clear)
        renderer.setRenderTarget(to, layer)
        renderer.setClearColor(0x000000, 0)
        renderer.autoClear = true
        try { return run() } finally {
            renderer.setClearColor(clear, alpha)
            renderer.autoClear = autoClear
            renderer.setRenderTarget(before, cube, mip)
        }
    }
    const draw = (scene, to, layer = 0) => onto(to, layer, () => { renderer.render(scene, camera) })
    const { track, after } = createPending()
    let closed = false
    const compile = async (scene, to) => { if (!closed) await checked(renderer, scene, to, () => onto(to, 0, () => renderer.compileAsync(scene, camera))) }

    const size = uniform(1)
    // The picture is refreshed at the star's size, so it is blurred for that here and needs no smaller copies
    const copy = sceneOf(quad, { name: 'far corona blur', fragmentNode: texture(sharp.texture, spot).level(size) })
    const nothing = new Scene()

    const flat = (level, [low, high]) => vec4(attribute('around', 'float').mul(2.0).sub(1.0), level.sub(low).div(high.sub(low)).mul(-2.0).add(1.0), 0.0, 1.0)
    // Kept as linear light, whatever the host blends, because these pictures get blurred
    const lit = (seen) => { const { xyz, w } = seen.toVar(); return vec4(sRGBTransferEOTF(xyz).mul(w), w) }

    const made = new Map()
    /* `make` gets a sceneOf(), whose materials go when it fails or when forget() is called */
    const once = (key, make) => {
        if (!made.has(key)) {
            const mine = []
            const free = () => { for (const material of mine) { material.dispose(); materials.delete(material) } }
            const making = track(make((...parts) => {
                const scene = sceneOf(...parts)
                mine.push(scene.children[0].material)
                return scene
            }))
            made.set(key, { making, free })
            // So that another load tries again
            making.catch(() => { made.delete(key); free() })
        }
        return made.get(key).making
    }
    const forget = (key) => {
        const { making, free } = made.get(key)
        made.delete(key)
        making.then(free, () => {})
    }
    /* Waits for all of them, even after one failed, because their materials are only free then */
    const everything = async (works) => {
        const failed = (await Promise.allSettled(works)).find(({ status }) => status === 'rejected')
        if (failed) throw failed.reason
    }
    const unlessStopped = async (file) => {
        const got = await file
        if (closed) throw new Error('The baker was stopped.')
        return got
    }
    const copied = () => once('copy', () => compile(copy, rims).catch((error) => {
        // three.js would keep the refused shader
        copy.children[0].material.dispose()
        throw error
    }))
    const groundOf = (part) => once(`ground ${part.key}`, async (sceneOf) => {
        const looks = await unlessStopped(loadBall(part))
        const s = Object.assign(createStarUniforms(), { first: part.first })
        const scene = sceneOf(quad, { name: `far ${part.key}`, fragmentNode: Fn(() => starMap(mapDirection(spot), s, ...looks))() })
        await compile(scene, grounds)
        return { scene, write: (entry) => { writeStar(s, entry, MAP_SAMPLES, 0) } }
    })
    const coronaOf = (part) => once(part.key, async (sceneOf) => {
        const corona = await unlessStopped(loadCorona(part))
        const c = createCoronaUniforms()
        const bands = createCorona(c, c.knobs, corona, true)
        const spans = [0, 1].map(() => [uniform(0), uniform(1)])
        const scenes = [bands.behind, bands.front].map((each, i) => {
            const corner = varying(Fn(() => { const { level, edge, lap } = each.corner(); return vec4(level, edge, lap) })())
            const scene = sceneOf(band, {
                name: `far ${part.key}`,
                vertexNode: flat(length(corner.xy).div(corner.z).sub(1.0), spans[i]),
                fragmentNode: Fn(() => {
                    const out = vec4(0.0).toVar()
                    each.visit({ level: corner.xy, edge: corner.z, lap: corner.w }, (place, paint, fade) => {
                        const { color, alpha } = smoothTone(paint(place), c.colors)
                        out.assign(vec4(color, fade ? alpha.mul(fade) : alpha))
                    })
                    return lit(out)
                })(),
            })
            scene.children[0].onBeforeRender = each.refresh
            return scene
        })
        await everything([...scenes.map((scene) => compile(scene, sharp)), copied()])
        return {
            scenes, front: corona.front,
            write: (entry, at, seconds) => {
                const { reach } = entry.corona
                spans.forEach((span, i) => { [span[0].value, span[1].value] = i ? frontSpan(corona, reach) : [UNDER, reach] })
                writeCorona(c, entry, MAP_SAMPLES, 0, at, seconds)
            },
        }
    })
    const deadGroundOf = (part) => once(`ground ${part.key}`, async (sceneOf) => {
        const d = createDeadUniforms(await unlessStopped(loadDead(part)))
        // Each place is looked at from right above it, so the darker edge stays out of the map
        const seen = Fn(() => {
            const at = normalize(mapDirection(spot)).toVar()
            const { screen, heat } = deadSurface(at, { ...d, eye: at.mul(AWAY) })
            return vec4(screen, heat)
        })()
        const scene = sceneOf(quad, { name: `far ${part.key}`, fragmentNode: seen })
        await compile(scene, grounds)
        return { scene, write: (entry) => { d.eye.value.copy(eye.set(0, 0, AWAY)); writeDead(d, entry, MAP_SAMPLES, 0) } }
    })
    const deadGlowOf = (part) => once(`glow ${part.key}`, async (sceneOf) => {
        const d = createDeadUniforms(await unlessStopped(loadDead(part)))
        const glow = deadGlow(d)
        const outer = d.reach.add(1.0)
        const scene = sceneOf(disc, { name: `far glow ${part.key}`, vertexNode: flat(positionGeometry.z.mul(outer).sub(1.0), [float(UNDER), d.reach]), fragmentNode: Fn(() => lit(glow.screen))() })
        await everything([compile(scene, sharp), copied()])
        return { scenes: [scene, nothing], write: (entry, at) => { d.eye.value.copy(at); writeDead(d, entry, MAP_SAMPLES, 0) } }
    })

    let atlas = null
    const fromSaved = () => once('saved', async (sceneOf) => {
        const [cell, layer, half] = [uniform('vec2'), uniform(0), uniform(0)]
        const ground = sceneOf(quad, { name: 'saved ground', fragmentNode: Fn(() => {
            const heat = textureLoad(atlas, ivec2(spot.mul(vec2(CELL.width, CELL.heat)).add(cell))).x.mul(HEAT_SPAN).add(HEAT_LOW).toVar()
            return vec4(heatColor(heat, (at) => texture(palette, vec2(at, layer.add(0.5).div(count))).level(0).rgb), heat)
        })() })
        const [size, { width, height }] = [vec2(atlas.image.width, atlas.image.height), CELL.corona]
        const read = (part) => {
            const at = clamp(spot.mul(vec2(width, height)), 0.5, vec2(width - 0.5, height - 0.5)).add(vec2(part * width, half.mul(height).add(CELL.heat)))
            return texture(atlas, at.add(cell).div(size)).level(0)
        }
        const corona = sceneOf(quad, { name: 'saved corona', fragmentNode: Fn(() => vec4(sRGBTransferEOTF(read(0).rgb), read(1).x))() })
        await everything([compile(ground, grounds), compile(corona, sharp), copied()])
        const cellOf = (place) => { cell.value.set(place % CELL.across * CELL.width, Math.floor(place / CELL.across) * CELL.height) }
        return { ground, corona, write: (place, i) => { cellOf(place); layer.value = i }, turnTo: (i) => { half.value = i } }
    })

    // One color and its heat, for a star whose surface couldn't be built
    const [bare, HEAT, SHADE] = [uniform('vec4'), 0.64, 2]
    const flatGround = {
        scene: sceneOf(quad, { fragmentNode: bare }),
        write: ({ colors }) => {
            const hex = parseInt(colors[SHADE].slice(1), 16)
            bare.value.set((hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255, HEAT)
        },
    }
    /* What a failed part leaves behind instead of an error */
    const orElse = async (making, instead, lost) => {
        try { return await making } catch (error) {
            if (!closed) console.error(error)
            lost.push(error)
            return instead
        }
    }

    const rimOf = async ({ corona, dead }, lost) => {
        if (corona) return orElse(coronaOf(corona), null, lost)
        return dead?.parts.glow ? orElse(deadGlowOf(dead), null, lost) : null
    }

    return {
        grounds: grounds.texture,
        rims: rims.texture,
        prepare: async ({ ball, corona, dead }) => {
            if (closed) return { ground: null, rim: null, back: true, whole: false }
            const lost = []
            const [ground, rim] = await Promise.all([
                ball ? orElse(groundOf(ball), flatGround, lost) : dead?.ball ? orElse(deadGroundOf(dead), flatGround, lost) : null,
                rimOf({ corona, dead }, lost),
            ])
            return { ground, rim, back: corona?.back ?? true, whole: lost.length === 0 }
        },
        prepareSaved: async (saved, entry, { ball, corona, dead }, layer) => {
            const found = saved?.stars[savedKey(entry)]
            if (!found || closed) return null
            atlas ??= Object.assign(new THREE.Texture(saved.image), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, flipY: false, needsUpdate: true })
            const lost = []
            const [{ ground, corona: kept, write, turnTo }, live] = await Promise.all([fromSaved(), ONE_SIDED.includes(corona?.style) ? rimOf({ corona }, lost) : null])
            const [place, front] = found
            const paint = () => { write(place, layer) }
            return {
                ground: ball || dead?.ball ? { scene: ground, write: paint } : null,
                rim: live ?? (corona || dead?.parts.glow ? { scenes: [kept, kept], front, write: paint, turnTo, saved: true } : null),
                back: corona?.back ?? true, whole: lost.length === 0,
            }
        },
        liveRim: (parts, lost) => rimOf(parts, lost),
        drawGround: ({ ground }, entry, layer) => {
            if (!ground) return
            ground.write(entry)
            draw(ground.scene, grounds, layer)
        },
        finishGrounds: () => { renderer.backend.generateMipmaps(grounds.texture) },
        drawRim: ({ rim, back }, entry, layer, at, turning, across) => {
            if (!rim) return
            rim.write(entry, at, turning)
            size.value = Math.max(0, Math.log2(2 / Math.max(across, 1) / RIM_TEXEL))
            rim.scenes.forEach((scene, i) => {
                rim.turnTo?.(i)
                draw(i || back ? scene : nothing, sharp)
                draw(copy, rims, 2 * layer + i)
            })
        },
        tidy: (last) => {
            for (const key of [...made.keys()]) if (key.startsWith('ground ') || (last && key === 'saved')) forget(key)
            if (!last || !atlas) return
            atlas.dispose()
            atlas = null
        },
        stop: () => { closed = true },
        dispose: () => {
            closed = true
            after(() => { for (const each of [...(atlas ? [atlas] : []), grounds, rims, sharp, quad, band, disc, ...materials]) each.dispose() })
        },
    }
}
