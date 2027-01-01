import { Fn, uniform, vec3 } from 'three/tsl'
import { SWELL } from '../star/numbers.js'
import { starPoint } from '../star/shape.js'
import { createStarUniforms, starSurface, writeStar } from '../star/surface.js'
import { solidBall, solidOf } from './near.js'
import { surfaceSamples } from './size.js'
import { createBalls, createSight } from './sphere.js'

export const make = (THREE, part, [first, second], shape) => {
    const s = Object.assign(createStarUniforms(), { first: part.first })
    const most = uniform(1, 'int')
    const solid = uniform(1)
    const balls = shape('balls', () => createBalls(THREE))
    const geometry = balls.geometry()
    const { position, direction } = createSight((way) => starPoint(way, s), s.eye, vec3(1.0, s.squash, 1.0).mul(s.swell))
    const color = Fn(() => starSurface(direction(), s, first, second, most).color)()
    return {
        meshes: [solidBall(THREE, geometry, position, color, solid)],
        write: (entry, { eye, across, samples, crowd, phase, share, light }) => {
            const { outline, squash, pulse } = entry.settings
            // At the height of its pulse, or a star at rest would switch facets with every beat
            const peak = 1 + SWELL * pulse
            balls.fit(geometry, across * peak, Math.hypot(eye.x, eye.y / squash, eye.z) / peak, outline)
            s.eye.value.copy(eye)
            most.value = surfaceSamples(across, crowd)
            solid.value = solidOf(share, light)
            writeStar(s, entry, samples, phase)
            return s.swell.value
        },
        drop: () => { balls.giveBack(geometry) },
    }
}
