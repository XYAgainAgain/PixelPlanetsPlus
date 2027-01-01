import { Fn, uniform, vec3 } from 'three/tsl'
import { deadGlow } from '../deadStar/card.js'
import { createDeadUniforms, deadSurface, writeDead } from '../deadStar/surface.js'
import { card, solidBall, solidOf, veiled } from './near.js'
import { createBalls, createSight } from './sphere.js'

export const make = (THREE, part, looks, shape) => {
    const d = createDeadUniforms(looks)
    const [cover, bright, solid] = [uniform(1), uniform(1), uniform(1)]
    const meshes = []
    let [fit, drop] = [null, null]
    if (part.ball) {
        const balls = shape('balls', () => createBalls(THREE))
        const geometry = balls.geometry()
        const { position, direction } = createSight(null, d.eye, vec3(1.0))
        meshes.push(solidBall(THREE, geometry, position, Fn(() => deadSurface(direction(), d).color)(), solid))
        fit = (across, away) => { balls.fit(geometry, across, away) }
        drop = () => { balls.giveBack(geometry) }
    }
    if (looks.glow) {
        const { position, color } = deadGlow(d)
        meshes.push(card(THREE, shape('plane', () => new THREE.PlaneGeometry(2, 2)), position, veiled(color, cover, bright, bright), 1))
    }
    return {
        meshes,
        write: (entry, { eye, across, samples, phase, share, light }) => {
            fit?.(across, eye.length())
            d.eye.value.copy(eye)
            writeDead(d, entry, samples, phase)
            cover.value = share
            bright.value = light
            solid.value = solidOf(share, light)
        },
        drop,
    }
}
