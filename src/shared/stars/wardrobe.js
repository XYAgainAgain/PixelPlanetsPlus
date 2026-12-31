import { Fn, normalize, positionGeometry, uniform, vec3, vec4 } from 'three/tsl'
import { deadGlow } from '../deadStar/card.js'
import { createDeadUniforms, deadSurface } from '../deadStar/surface.js'
import { createBandGeometry } from '../star/corona/band.js'
import { createCoronaCards, createCoronaUniforms } from '../star/corona/card.js'
import { createFireParts, createFireUniforms } from '../star/prominences/space.js'
import { starPoint } from '../star/shape.js'
import { createStarUniforms, starSurface } from '../star/surface.js'
import { compileFor } from './compile.js'
import { loadBall, loadCorona, loadDead } from './looks.js'
import { createPending } from './pending.js'

// The meshes are y-up, and the star's frame is y-down
const FLIP = vec3(1, -1, 1)
const direction = () => normalize(positionGeometry).mul(FLIP).toVar()
// Ball, corona behind, prominences, and corona in front
export const PLACES = 4
// Unworn pieces per key, kept so that the next star doesn't wait for a shader
const SPARES = 3

// At 1, a near corona under a far one like it would add up to exactly itself, but one that differs would vanish all at once
const MATCH = 0.97
const beneath = (alpha, share) => alpha.mul(share).div(share.oneMinus().mul(alpha).mul(MATCH).oneMinus())
// A dimmed star's front layers still hide its ball in full, down to this light, or the ball would shine through them
const HIDES = 0.25
export const hidingOf = (light) => Math.min(1, light / HIDES)
/* Light times cover, and what it hides */
const veiled = (color, share, light, hiding) => Fn(() => {
    const seen = color.toVar()
    return vec4(seen.xyz.mul(beneath(seen.w.mul(light).toVar(), share)), beneath(seen.w.mul(hiding).toVar(), share))
})()
/* The ball's cover, which needs no MATCH, because its far picture always fits it */
export const solidOf = (share, light) => light * share / Math.max(1e-6, 1 - (1 - share) * light)

/* Shaders and meshes by part. Everything that tells two stars apart is a uniform, so a part fits any star with the same key. */
export const createWardrobe = (THREE, { spares = SPARES } = {}) => {
    const { DoubleSide, Mesh, MeshBasicNodeMaterial } = THREE
    const plasma = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }
    const shapes = {}
    const shape = (name, make) => shapes[name] ??= make()
    const sphere = () => shape('sphere', () => new THREE.SphereGeometry(1, 256, 128))

    // Transparent, so that a star can fade out, but in depth it is as solid as any ball
    const solidBall = (color, solid, more) => Object.assign(new Mesh(sphere(), Object.assign(new MeshBasicNodeMaterial({ transparent: true }), { colorNode: vec4(color, solid), ...more })), { renderOrder: 0 })
    // A card's two sides are never both in view, so a second pass would only build every shader twice
    const card = (geometry, position, color, order, more) => {
        const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, ...more })
        material.positionNode = position.mul(FLIP)
        material.colorNode = color
        return Object.assign(new Mesh(geometry, material), { renderOrder: order, frustumCulled: false })
    }
    const make = {
        ball: async (part) => {
            const [first, second] = await loadBall(part)
            const s = Object.assign(createStarUniforms(), { first: part.first })
            const most = uniform(1, 'int')
            const solid = uniform(1)
            const color = Fn(() => starSurface(direction(), s, first, second, most).color)()
            return { s, most, solid, meshes: [solidBall(color, solid, { positionNode: Fn(() => starPoint(direction(), s).mul(FLIP))() })] }
        },
        corona: async (part) => {
            const c = createCoronaUniforms()
            const [share, light, hiding] = [uniform(1), uniform(1), uniform(1)]
            const meshes = createCoronaCards(c, await loadCorona(part)).map(({ position, color, refresh }, i) => {
                const mesh = card(shape('band', () => createBandGeometry(THREE)), position, veiled(color, share, light, i ? hiding : light), 1 + 2 * i, plasma)
                mesh.onBeforeRender = refresh
                return mesh
            })
            return { c, share, light, hiding, meshes }
        },
        fire: async () => {
            const f = createFireUniforms(THREE)
            const [share, hiding] = [uniform(1), uniform(1)]
            const meshes = createFireParts(f).map(({ geometry, position, color }) => card(geometry, position, color.mul(vec4(vec3(share), hiding)), 2, plasma))
            return { f, share, hiding, meshes }
        },
        dead: async (part) => {
            const looks = await loadDead(part)
            const d = createDeadUniforms(looks)
            const [share, light, solid] = [uniform(1), uniform(1), uniform(1)]
            const meshes = part.ball ? [solidBall(Fn(() => deadSurface(direction(), d).color)(), solid)] : []
            if (looks.glow) {
                const { position, color } = deadGlow(d)
                meshes.push(card(shape('plane', () => new THREE.PlaneGeometry(2, 2)), position, veiled(color, share, light, light), 1, plasma))
            }
            return { d, share, light, solid, meshes }
        },
    }

    const spare = []
    const drop = ({ meshes, f }) => {
        for (const mesh of meshes) mesh.material.dispose()
        if (f) for (const mesh of meshes) mesh.geometry.dispose()
    }
    let closed = false
    const { track, after } = createPending()
    const fresh = async (kind, part) => {
        const piece = Object.assign(await make[kind](part), { key: part.key, compiled: false })
        for (const mesh of piece.meshes) {
            mesh.userData.place = mesh.renderOrder / PLACES
            mesh.material.name = part.key
        }
        return piece
    }
    return {
        take: async (kind, part) => {
            const at = spare.findLastIndex(({ key }) => key === part.key)
            return at >= 0 ? spare.splice(at, 1)[0] : track(fresh(kind, part))
        },
        give: (piece) => {
            for (const mesh of piece.meshes) mesh.removeFromParent()
            if (closed) drop(piece)
            else if (spare.filter(({ key }) => key === piece.key).length < spares) spare.push(piece)
            else drop(piece)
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
            after(() => { for (const geometry of Object.values(shapes)) geometry.dispose() })
        },
    }
}
