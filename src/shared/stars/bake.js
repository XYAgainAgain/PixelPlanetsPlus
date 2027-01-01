import { Fn, clamp, ivec2, mix, sRGBTransferEOTF, texture, textureLoad, uniform, vec2, vec4 } from 'three/tsl'
import { MAP_WIDTH, heatColor } from '../star/far.js'
import { checked } from './compile.js'
import { AROUND, RIM_TEXEL, UP, spot } from './flat.js'
import { loadBall, loadCorona, loadDead, startsLive } from './looks.js'
import { createPending } from './pending.js'
import { CELL, HEAT_LOW, HEAT_SPAN, savedKey } from './saved.js'

// Rows of a cell under its heat
const CORONAS = CELL.height - CELL.heat

export const createBaker = (THREE, renderer, count, palette = null) => {
    const { Mesh, MeshBasicNodeMaterial, RenderTarget, Scene } = THREE
    const target = (width, height, more) => new RenderTarget(width, height, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false, ...more })
    const mips = { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }
    // WebGPU has no texture array of one layer
    const grounds = target(MAP_WIDTH, MAP_WIDTH / 2, { ...mips, depth: Math.max(2, count) })
    grounds.texture.mipmapsAutoUpdate = false
    // Behind and in front, by turns
    const rims = target(AROUND, UP, { depth: 2 * count })
    const [sharp, before] = [target(AROUND, UP, mips), target(AROUND, UP, mips)]

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const quad = new THREE.PlaneGeometry(2, 2)
    const shapes = {}
    const shape = (name, make) => shapes[name] ??= make()
    const clear = new THREE.Color()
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

    const [size, share] = [uniform(1), uniform(1)]
    // The picture is refreshed at the star's size, so it is blurred for that here and needs no smaller copies
    const copy = sceneOf(quad, { name: 'far corona blur', fragmentNode: mix(texture(before.texture, spot).level(size), texture(sharp.texture, spot).level(size), share) })
    const nothing = new Scene()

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
    // A live bake's file and look load only when a star needs them
    const kit = (sceneOf) => ({ THREE, sceneOf, quad, shape, nothing })
    const groundOf = (part) => once(`ground ${part.key}`, async (sceneOf) => {
        const [{ bakeBall }, looks] = await unlessStopped(Promise.all([import('./bakeBall.js'), loadBall(part)]))
        const ground = bakeBall(kit(sceneOf), part, looks)
        await compile(ground.scene, grounds)
        return ground
    })
    const coronaOf = (part) => once(part.key, async (sceneOf) => {
        const [{ bakeCorona }, corona] = await unlessStopped(Promise.all([import('./bakeCorona.js'), loadCorona(part)]))
        const rim = bakeCorona(kit(sceneOf), part, corona)
        await everything([...rim.scenes.map((scene) => compile(scene, sharp)), copied()])
        return rim
    })
    const deadGroundOf = (part) => once(`ground ${part.key}`, async (sceneOf) => {
        const [{ bakeDead }, looks] = await unlessStopped(Promise.all([import('./bakeDead.js'), loadDead(part)]))
        const ground = bakeDead(kit(sceneOf), part, looks)
        await compile(ground.scene, grounds)
        return ground
    })
    const deadGlowOf = (part) => once(`glow ${part.key}`, async (sceneOf) => {
        const [{ bakeGlow }, looks] = await unlessStopped(Promise.all([import('./bakeDead.js'), loadDead(part)]))
        const rim = bakeGlow(kit(sceneOf), part, looks)
        await everything([compile(rim.scenes[0], sharp), copied()])
        return rim
    })

    // The whole saved picture, and then only its coronas
    let [atlas, coronas, copies] = [null, null, true]
    const pictureOf = (picture) => Object.assign(picture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, flipY: false, needsUpdate: true })
    const coronasOf = ({ image: { width, height } }) => {
        const rows = height / CELL.height
        const kept = pictureOf(new THREE.DataTexture(new Uint8Array(4 * width * rows * CORONAS), width, rows * CORONAS))
        try {
            for (let row = 0; row < rows; row += 1) {
                const top = row * CELL.height + CELL.heat
                renderer.copyTextureToTexture(atlas, kept, new THREE.Box2(new THREE.Vector2(0, top), new THREE.Vector2(width, top + CORONAS)), new THREE.Vector2(0, row * CORONAS))
            }
            return kept
        } catch (error) {
            // The coronas can draw from the whole picture too
            console.error(error)
            kept.dispose()
            copies = false
            return null
        }
    }
    const fromSaved = () => once('saved', async (sceneOf) => {
        const [cell, rimCell, size, layer, half] = [uniform('vec2'), uniform('vec2'), uniform('vec2'), uniform(0), uniform(0)]
        const picture = texture(atlas)
        const ground = sceneOf(quad, { name: 'saved ground', fragmentNode: Fn(() => {
            const heat = textureLoad(atlas, ivec2(spot.mul(vec2(CELL.width, CELL.heat)).add(cell))).x.mul(HEAT_SPAN).add(HEAT_LOW).toVar()
            return vec4(heatColor(heat, (at) => texture(palette, vec2(at, layer.add(0.5).div(count))).level(0).rgb), heat)
        })() })
        const { width, height } = CELL.corona
        const read = (part) => {
            const at = clamp(spot.mul(vec2(width, height)), 0.5, vec2(width - 0.5, height - 0.5)).add(vec2(part * width, half.mul(height)))
            return picture.sample(at.add(rimCell).div(size)).level(0)
        }
        const corona = sceneOf(quad, { name: 'saved corona', fragmentNode: Fn(() => vec4(sRGBTransferEOTF(read(0).rgb), read(1).x))() })
        await everything([compile(ground, grounds), compile(corona, sharp), copied()])
        const write = (place, i) => {
            const [x, row] = [place % CELL.across * CELL.width, Math.floor(place / CELL.across)]
            cell.value.set(x, row * CELL.height)
            rimCell.value.set(x, coronas ? row * CORONAS : row * CELL.height + CELL.heat)
            picture.value = coronas ?? atlas
            size.value.set(picture.value.image.width, picture.value.image.height)
            layer.value = i
        }
        return { ground, corona, write, turnTo: (i) => { half.value = i } }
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
            atlas ??= pictureOf(new THREE.Texture(saved.image))
            const lost = []
            const [{ ground, corona: kept, write, turnTo }, live] = await Promise.all([fromSaved(), startsLive(corona) ? rimOf({ corona }, lost) : null])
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
        fetchRim: async ({ corona, dead }) => {
            if (corona) await Promise.all([import('./bakeCorona.js'), loadCorona(corona)])
            else if (dead?.parts.glow) await Promise.all([import('./bakeDead.js'), loadDead(dead)])
        },
        drawRim: ({ rim, was, back }, entry, layer, at, turning, across, shown = 1) => {
            if (!rim) return
            size.value = Math.max(0, Math.log2(2 / Math.max(across, 1) / RIM_TEXEL))
            share.value = shown
            for (const one of [rim, was]) one?.write(entry, at, turning)
            for (const i of [0, 1]) {
                for (const [one, to] of [[rim, sharp], [was, before]]) {
                    if (!one) continue
                    one.turnTo?.(i)
                    draw(i || back ? one.scenes[i] : nothing, to)
                }
                draw(copy, rims, 2 * layer + i)
            }
        },
        tidy: (keepSaved) => {
            for (const key of [...made.keys()]) if (key.startsWith('ground ') || (!keepSaved && key === 'saved')) forget(key)
            if (!keepSaved) {
                coronas?.dispose()
                coronas = null
            } else if (atlas) {
                if (copies) coronas = coronasOf(atlas)
                if (!coronas) return false
            }
            atlas?.dispose()
            atlas = null
            return true
        },
        stop: () => { closed = true },
        after,
        dispose: () => {
            closed = true
            after(() => { for (const each of [...[atlas, coronas].filter(Boolean), grounds, rims, sharp, before, quad, ...Object.values(shapes), ...materials]) each.dispose() })
        },
    }
}
