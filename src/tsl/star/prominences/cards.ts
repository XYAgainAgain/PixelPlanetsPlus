import { Mesh, MeshBasicNodeMaterial, type InstancedBufferGeometry } from 'three/webgpu'
import {
    Discard, Fn, If, abs, atan, clamp, cos, depth, dot, float, floor, length, max, min, mix, normalize, positionGeometry, select, sin, smoothstep, step,
    varying, vec2, vec3, vec4,
} from 'three/tsl'
import { CARD_STEPS, HOOP_SIDE, ROOT, cardBreath, cardRoom, drawCard, readCard } from '../../../shared/star/prominences/cards.js'
import { edgeBound } from '../../../shared/star/tide.js'
import type { NV2 } from '../../common'
import { discDepth, discTall, edgeColor, flat, levelToArt, placeCorner, starToLevel, toDisc } from './parts'
import type { FireKnobs } from '.'
import { RIM_CUT, artRank } from '../shape'
import type { StarShared } from '../uniforms'

/* Each patch follows the outline, so its feet never leave the star */
export const createCards = (u: StarShared, knobs: FireKnobs, geometry: InstancedBufferGeometry): Mesh => {
    const card = readCard()
    const squashed = vec3(1.0, u.squash, 1.0)
    const headroom = cardRoom(knobs.thickness)

    // On the unit disc: direction, distance from the middle, and depth toward the viewer
    const foot = Fn(() => {
        const at = card.at.xyz
        const level = starToLevel(u, at.mul(squashed)).toVar()
        const disc = vec2(level.x, level.y.div(discTall(u))).toVar()
        const far = length(disc).toVar()
        const toward = starToLevel(u, normalize(at.div(squashed))).z
        return vec4(disc.div(max(far, 0.0001)), min(far, 1.0), toward)
    })()
    // Half-width as seen, height as seen, 1 in front, and how far it has stood up
    const shape = Fn(() => {
        const { x: dx, y: dy, w: toward } = foot
        const way = starToLevel(u, card.way.xyz)
        const facing = mix(0.82, 1.0, abs(way.y.mul(dx).sub(way.x.mul(dy)))).toVar()
        const front = step(0.0, toward).toVar()
        const up = select(front.greaterThan(0.5), float(1.0).sub(smoothstep(knobs.rim, knobs.face, toward)), float(1.0)).toVar()
        return vec4(card.size.x.mul(facing), card.size.y.mul(cardBreath(card, u.phase)).mul(up).mul(facing), front, up)
    })()

    const corner = Fn(() => {
        const flame = max(card.at.w, 0.0).toVar()
        const tall = discTall(u).toVar()
        const pad = knobs.slack.add(3.0).mul(2.0).div(u.pixels).div(tall).toVar()
        const wide = min(shape.x.mul(mix(HOOP_SIDE, 1.0, flame)).add(shape.y.mul(flame).mul(1.05)).add(0.03).add(pad).div(max(foot.z, 0.3)), Math.PI).toVar()
        const bump = edgeBound(u).add(1.0)
        // Star radii per disc radius on the way out, below 1 toward a flattened pole
        const slim = length(vec2(foot.x, foot.y.mul(tall))).toVar()
        const low = max(foot.z.sub(float(ROOT).div(slim)), 0.0).mul(max(float(1.0).sub(edgeBound(u)), 0.0))
        const dome = mix(1.0, 0.45, smoothstep(0.5, 1.0, abs(positionGeometry.x)))
        const rise = shape.y.mul(mix(headroom, 1.0, flame)).div(slim).toVar()
        const high = foot.z.add(rise.mul(dome)).add(0.02).mul(bump).div(cos(wide.div(CARD_STEPS)))
        const turn = wide.mul(positionGeometry.x).toVar()
        const [c, s] = [cos(turn), sin(turn)]
        const way = vec2(foot.x.mul(c).sub(foot.y.mul(s)), foot.x.mul(s).add(foot.y.mul(c)).mul(tall))
        const far = select(positionGeometry.y.lessThan(0.5), max(low.sub(pad), 0.0), high.add(pad))
        // Under 3 art pixels tall it is only a stray dot
        const hidden = shape.w.lessThan(0.02).or(shape.y.mul(u.pixels).lessThan(6.0)).or(foot.w.lessThan(0.0).and(foot.z.add(rise).add(0.02).mul(bump).div(cos(wide.div(CARD_STEPS))).lessThan(float(1.0).sub(edgeBound(u)))))
        return select(hidden, vec2(0.0), levelToArt(u, way.mul(far)))
    })()
    const { raw, position } = placeCorner(u, corner)
    const a = flat(foot)
    const b = flat(shape)
    const size = flat(card.size)
    const odds = flat(card.odds)
    const kind = varying(vec2(card.at.w, card.way.w)).setInterpolation('flat') as unknown as NV2

    const material = new MeshBasicNodeMaterial({ transparent: true })
    material.positionNode = position

    const [white, bright, warm, shade] = u.colors
    const ember = u.colors[10]!
    material.fragmentNode = Fn(() => {
        const texel = floor(raw.mul(u.frame)).toVar()
        const rank = artRank(u, raw).toVar()
        const heat = float(-1.0).toVar()
        const leg = float(1.0).toVar()
        const { disc, swell } = toDisc(u, texel)
        const x = atan(a.x.mul(disc.y).sub(a.y.mul(disc.x)), dot(a.xy, disc)).toVar()
        const tall = length(vec2(a.x, a.y.mul(discTall(u)))).toVar()
        const far = length(disc).toVar()
        const front = b.z.greaterThan(0.5).toVar()
        // Bulges move a pixel by at most the outline
        const near = far.div(edgeBound(u).add(1.0)).sub(a.z).mul(tall).lessThan(b.y.mul(headroom))
        const above = far.div(max(float(1.0).sub(edgeBound(u)), 0.1)).sub(a.z).mul(tall).greaterThan(-ROOT)
        const beside = abs(x).lessThan(select(kind.x.greaterThan(0.5), b.y, b.x.mul(HOOP_SIDE)))
        If(near.and(above).and(beside).and(front.or(far.greaterThan(float(1.0).sub(edgeBound(u))))), () => {
            If(edgeBound(u).greaterThan(0.0), () => { disc.divAssign(swell()) })
            const deep = discDepth(disc).toVar()
            const bared = clamp(knobs.face.sub(deep).div(knobs.face.sub(knobs.rim)), 0.0, 1.0).greaterThanEqual(rank.mul(0.98).add(0.01))
            const up = length(disc).sub(a.z).mul(tall).toVar()
            If(deep.lessThanEqual(RIM_CUT).or(front.and(bared)).and(up.greaterThan(-ROOT)), () => {
                const drawn = drawCard({ x, up, wide: b.x, tall: b.y, kind: kind.x, heat: kind.y, salt: size.z, breaths: size.w, odds, phase: u.phase, samples: u.pixels }, knobs)
                heat.assign(drawn.heat)
                leg.assign(drawn.leg)
            })
        })

        // The outer edge never dithers, because that scatters lone pixels
        If(heat.mul(3.3).lessThan(0.5), () => { Discard() })
        const level = max(floor(heat.mul(3.3).add(0.55).add(rank.sub(0.5).mul(knobs.hatch))), 1.0).toVar()
        const broad = select(kind.x.greaterThan(0.5), 1.0, smoothstep(0.3, 0.8, knobs.thickness)).mul(smoothstep(40.0, 80.0, b.x.mul(u.pixels)))
        const color = vec4(edgeColor(u, knobs.soft, broad, rank, level), 1.0).toVar()
        const put = (least: number, paint: typeof ember): void => { If(level.greaterThanEqual(least), () => { color.assign(paint) }) }
        put(2, ember)
        put(3, warm!)
        put(4, bright!)
        put(5, white!)
        If(leg.add(rank.sub(0.5).mul(0.12)).lessThan(0.26), () => { color.assign(select(level.greaterThanEqual(5.0), white!, select(level.greaterThanEqual(3.0), bright!, shade!))) })
        depth.assign(float(0.8).sub(clamp(heat.mul(0.4), 0.0, 0.6))).toStack()
        return vec4(color.xyz, 1.0)
    })()

    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    return mesh
}
