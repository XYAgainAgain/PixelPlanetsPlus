import { Fn, vec4 } from 'three/tsl'
import { hostLight, hostPile, hostVeil } from '../light.js'

/* Goes by the blending, because each kind keeps its light and its cover in another way */
export const finish = (THREE, material, light) => {
    const { fragmentNode: before, transparent, blending, blendEquation, side } = material
    // Two-sided ones lie over themselves in many layers
    const lit = side === THREE.DoubleSide ? hostPile : hostLight
    const written = (end) => Fn(() => { const seen = before.toVar(); return end(seen) })()
    if (!transparent) {
        material.transparent = true
        material.fragmentNode = written((seen) => vec4(hostLight(seen.xyz), light))
    } else if (blending === THREE.AdditiveBlending) {
        material.fragmentNode = written((seen) => vec4(lit(seen.xyz.mul(seen.w)).mul(light), 1.0))
    } else if (blendEquation === THREE.MaxEquation) {
        material.fragmentNode = written((seen) => vec4(hostLight(seen.xyz).mul(light), seen.w))
    } else material.fragmentNode = written((seen) => { const added = lit(seen.xyz).toVar(); return vec4(added, hostVeil(seen.w, added)).mul(light) })
}
