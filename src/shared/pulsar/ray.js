import { dot, normalize } from 'three/tsl'

export const rayThrough = (point, eye) => {
    const way = normalize(eye.sub(point)).toVar()
    const here = dot(point, way).toVar()
    return { from: point.sub(way.mul(here)).toVar(), way, here, eye: dot(eye, way).toVar() }
}
