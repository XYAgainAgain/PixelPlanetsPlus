import { uniform, vec3, vec4 } from 'three/tsl'
import { createFireParts, createFireUniforms, writeFire } from '../star/prominences/space.js'
import { card, hidingOf } from './near.js'
import { fireShare } from './size.js'

export const make = (THREE) => {
    const f = createFireUniforms(THREE)
    const [cover, hiding] = [uniform(1), uniform(1)]
    const meshes = createFireParts(f).map(({ geometry, position, color }) => card(THREE, geometry, position, color.mul(vec4(vec3(cover), hiding)), 2))
    return {
        meshes,
        write: (entry, { eye, across, phase, share, light, focal }) => {
            const lit = share * light * fireShare(across)
            for (const mesh of meshes) mesh.visible = lit > 0
            cover.value = lit
            hiding.value = share * hidingOf(light) * fireShare(across)
            if (lit > 0) writeFire(f, entry, focal, phase, eye)
        },
        // No other piece shares this geometry
        drop: () => { for (const mesh of meshes) mesh.geometry.dispose() },
    }
}
