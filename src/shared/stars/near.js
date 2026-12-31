import { Fn, vec4 } from 'three/tsl'
import { FLIP } from './sphere.js'

// At 1, a near corona under a far one like it would add up to exactly itself, but one that differs would vanish all at once
const MATCH = 0.97
const beneath = (alpha, share) => alpha.mul(share).div(share.oneMinus().mul(alpha).mul(MATCH).oneMinus())
// A dimmed star's front layers still hide its ball in full, down to this light, or the ball would shine through them
const HIDES = 0.25
export const hidingOf = (light) => Math.min(1, light / HIDES)
export const veiled = (color, share, light, hiding) => Fn(() => {
    const seen = color.toVar()
    return vec4(seen.xyz.mul(beneath(seen.w.mul(light).toVar(), share)), beneath(seen.w.mul(hiding).toVar(), share))
})()
/* The ball's cover, which needs no MATCH, because its far picture always fits it */
export const solidOf = (share, light) => light * share / Math.max(1e-6, 1 - (1 - share) * light)

// Transparent, so that a star can fade out, but in depth it is as solid as any ball
export const solidBall = ({ Mesh, MeshBasicNodeMaterial }, geometry, positionNode, color, solid) =>
    Object.assign(new Mesh(geometry, Object.assign(new MeshBasicNodeMaterial({ transparent: true }), { colorNode: vec4(color, solid), positionNode })), { renderOrder: 0 })

// A card's two sides are never both in view, so a second pass would only build every shader twice
export const card = (THREE, geometry, position, color, order) => {
    const plasma = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, ...plasma })
    material.positionNode = position.mul(FLIP)
    material.colorNode = color
    return Object.assign(new THREE.Mesh(geometry, material), { renderOrder: order, frustumCulled: false })
}
