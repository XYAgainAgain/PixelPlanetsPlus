import { Fn, length, uniform, varying, vec4 } from 'three/tsl'
import { createBandGeometry, createCorona } from '../star/corona/band.js'
import { createCoronaUniforms, writeCorona } from '../star/corona/card.js'
import { smoothTone } from '../star/corona/smooth.js'
import { MAP_SAMPLES } from '../star/far.js'
import { UNDER, flat, frontSpan, lit, withAngles } from './flat.js'

export const bakeCorona = ({ THREE, sceneOf, shape }, part, corona) => {
    const c = createCoronaUniforms()
    const bands = createCorona(c, c.knobs, corona, true)
    const spans = [0, 1].map(() => [uniform(0), uniform(1)])
    const scenes = [bands.behind, bands.front].map((each, i) => {
        const corner = varying(Fn(() => { const { level, edge, lap } = each.corner(); return vec4(level, edge, lap) })())
        const scene = sceneOf(shape('band', () => withAngles(THREE, createBandGeometry(THREE))), {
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
    return {
        scenes, front: corona.front,
        write: (entry, at, seconds) => {
            const { reach } = entry.corona
            spans.forEach((span, i) => { [span[0].value, span[1].value] = i ? frontSpan(corona, reach) : [UNDER, reach] })
            writeCorona(c, entry, MAP_SAMPLES, 0, at, seconds)
        },
    }
}
