import { Fn, abs, dot, length, normalize, positionGeometry, varyingProperty, vec3, vec4 } from 'three/tsl'

export const FLIP = vec3(1, -1, 1)
// Segments around, and half as many from pole to pole
const AROUND = [64, 96, 128, 192, 256]
// Pixels that the edge of a ball may be off
const OFF = 0.25
// Extra error at the edge for each unit of Outline, because bulges curve more tightly than the ball; measured at 0.05 and 0.17
const TIGHTER = 25

/* Half the depth of a flat facet in star radii, so that the edge is as far outside of the round ball as inside */
const halfFacet = (around) => (Math.PI / around) ** 2 / 2
const segmentsFor = (across, outline) => {
    const fits = AROUND.findIndex((around) => across / 2 * halfFacet(around) * (1 + TIGHTER * outline) < OFF)
    return fits < 0 ? AROUND.length - 1 : fits
}

/* Every size of ball in one pair of buffers. A geometry only picks its range, so another size needs no new shader. */
export const createBalls = ({ BufferAttribute, BufferGeometry, SphereGeometry }) => {
    const balls = AROUND.map((around) => new SphereGeometry(1 + halfFacet(around), around, around / 2))
    const total = (countOf) => balls.reduce((sum, ball) => sum + countOf(ball), 0)
    const position = new BufferAttribute(new Float32Array(3 * total((ball) => ball.getAttribute('position').count)), 3)
    const faces = new BufferAttribute(new Uint32Array(total((ball) => ball.index.count)), 1)
    let [corner, face] = [0, 0]
    const ranges = balls.map((ball) => {
        const [places, index] = [ball.getAttribute('position'), ball.index]
        position.array.set(places.array, 3 * corner)
        for (let i = 0; i < index.count; i += 1) faces.array[face + i] = index.array[i] + corner
        const range = [face, index.count]
        corner += places.count
        face += index.count
        return range
    })
    const [made, free] = [[], []]
    return {
        geometry: () => {
            if (free.length) return free.pop()
            const geometry = new BufferGeometry().setAttribute('position', position).setIndex(faces)
            made.push(geometry)
            return geometry
        },
        giveBack: (geometry) => { free.push(geometry) },
        fit: (geometry, across, away, outline = 0) => {
            // Up close, a point that stands out of the ball moves the edge by more than its share of the ball's size
            const share = Math.max(1 - 1 / away ** 2, 1e-6)
            geometry.setDrawRange(...ranges[segmentsFor(across / share, outline)])
        },
        dispose: () => { for (const geometry of made) geometry.dispose() },
    }
}

export const createSight = (pointOf, eye, scale) => {
    const seen = varyingProperty('vec4', 'v_ball')
    return {
        position: Fn(() => {
            const way = normalize(positionGeometry).mul(FLIP).toVar()
            const at = (pointOf ? pointOf(way) : way).toVar()
            const round = at.div(scale).toVar()
            // The facet's depth moves the point, and the bulge stays the ground's
            const out = length(positionGeometry)
            seen.assign(vec4(round.mul(out), length(round)))
            return at.mul(out).mul(FLIP)
        })(),
        direction: () => {
            const sight = normalize(seen.xyz.sub(eye.div(scale))).toVar()
            const along = dot(seen.xyz, sight).toVar()
            const under = seen.w.mul(seen.w).sub(dot(seen.xyz, seen.xyz)).toVar()
            // Nearly the way from the facet to the ground, but without its jump at the horizon, which a bulge can show from behind
            const step = under.mul(along).div(along.mul(along).mul(2.0).add(abs(under)).add(0.0000001))
            return normalize(seen.xyz.add(sight.mul(step))).toVar()
        },
    }
}
