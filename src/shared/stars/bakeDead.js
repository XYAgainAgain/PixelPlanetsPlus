import { Fn, float, normalize, positionGeometry, vec4 } from 'three/tsl'
import { deadGlow } from '../deadStar/card.js'
import { createDeadUniforms, deadSurface, writeDead } from '../deadStar/surface.js'
import { createBandGeometry } from '../star/corona/band.js'
import { MAP_SAMPLES, mapDirection } from '../star/far.js'
import { UNDER, flat, lit, spot, withAngles } from './flat.js'

// Far enough that every sight line runs straight down
const AWAY = 1000

const flatDisc = (THREE) => {
    const geometry = withAngles(THREE, createBandGeometry(THREE))
    const place = geometry.getAttribute('position')
    for (let i = 0; i < place.count; i += 1) {
        const out = place.getZ(i) / 2
        place.setXYZ(i, place.getX(i) * out, place.getY(i) * out, out)
    }
    return geometry
}

export const bakeDead = ({ sceneOf, quad }, part, looks) => {
    const d = createDeadUniforms(looks)
    // Each place is looked at from right above it, so the darker edge stays out of the map
    const seen = Fn(() => {
        const at = normalize(mapDirection(spot)).toVar()
        const { screen, heat } = deadSurface(at, { ...d, eye: at.mul(AWAY) })
        return vec4(screen, heat)
    })()
    return { scene: sceneOf(quad, { name: `far ${part.key}`, fragmentNode: seen }), write: (entry) => { d.eye.value.set(0, 0, AWAY); writeDead(d, entry, MAP_SAMPLES, 0) } }
}

export const bakeGlow = ({ THREE, sceneOf, shape, nothing }, part, looks) => {
    const d = createDeadUniforms(looks)
    const glow = deadGlow(d)
    const outer = d.reach.add(1.0)
    const scene = sceneOf(shape('disc', () => flatDisc(THREE)), { name: `far glow ${part.key}`, vertexNode: flat(positionGeometry.z.mul(outer).sub(1.0), [float(UNDER), d.reach]), fragmentNode: Fn(() => lit(glow.screen))() })
    return { scenes: [scene, nothing], write: (entry, at) => { d.eye.value.copy(at); writeDead(d, entry, MAP_SAMPLES, 0) } }
}
