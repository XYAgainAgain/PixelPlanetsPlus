import {
    LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, NearestFilter, OrthographicCamera,
    PlaneGeometry, RenderTarget, Scene, Vector3, type WebGPURenderer,
} from 'three/webgpu'
import {
    Discard, Fn, If, cameraProjectionMatrix, dot, float, floor, fract, ivec2, max, mix, modelViewMatrix, screenCoordinate,
    select, smoothstep, sqrt, step, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { buildFailed } from '../../gpu'
import type { NF, NV2, NV3 } from '../common'
import { coverThreshold, createShadowMaterial, gridPoint, type SceneUniforms } from './common'

const MIN_MAP_SIDE = 64
const MAX_MAP_SIDE = 1024
const DEPTH_STEPS = 65_535
const UP = new Vector3(0, 1, 0)
const POLE_UP = new Vector3(0, 0, 1)

const createLightMap = () => {
    const target = new RenderTarget(1, 1, {
        depthBuffer: true, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
    })
    target.texture.colorSpace = LinearSRGBColorSpace
    return {
        target,
        map: texture(target.texture),
        direction: uniform(new Vector3(0, 0, 1)),
        right: uniform(new Vector3(1, 0, 0)),
        up: uniform(new Vector3(0, 1, 0)),
    }
}

export const createRockShadow = (scene: SceneUniforms, slot: number, placed: () => NV3) => {
    const casters = new Scene()
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0)
    const maps = scene.handles.map(createLightMap)
    const mapSide = uniform(MIN_MAP_SIDE)
    const lights = uniform(0)
    const diameter = uniform(1)
    const drawDirection = uniform(new Vector3(0, 0, 1))

    const material = new MeshBasicNodeMaterial({ toneMapped: false })
    const point = placed().toVar()
    const closest = varying(dot(point, drawDirection), 'vRockLightDepth')
    material.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(point, 1.0))
    material.fragmentNode = Fn(() => {
        // Two bytes retain depth precision with a color format both backends can render to.
        const packed = floor(closest.div(scene.depth.mul(2)).add(0.5).clamp(0, 1).mul(DEPTH_STEPS).add(0.5)).toVar()
        const high = floor(packed.div(256)).toVar()
        return vec4(high.div(255), packed.sub(high.mul(256)).div(255), 1, 1)
    })()

    const sample = (receiver: NV3, light: number, facingOnly: boolean): NF => {
        const { map, direction, right, up } = maps[light]!
        const coverage = float(0).toVar()
        const toward = dot(receiver, direction).toVar()
        const where = vec2(dot(receiver, right), dot(receiver, up).negate()).toVar()
        const inside = max(where.x.abs(), where.y.abs()).lessThan(diameter.mul(0.5))
        If(lights.greaterThan(light).and(facingOnly ? toward.greaterThan(0) : inside), () => {
            const center = where.div(diameter).add(0.5).mul(mapSide).sub(0.5).toVar()
            const base = floor(center).toVar()
            const fraction = fract(center).toVar()
            const bias = max(diameter.div(mapSide).mul(0.5), scene.depth.mul(2 / DEPTH_STEPS))
            const test = (x: number, y: number) => {
                const texel = ivec2(base.add(vec2(x, y)).clamp(0, mapSide.sub(1)))
                const pixel = map.load(texel).toVar()
                const depth = pixel.r.mul(256).add(pixel.g).mul(255 / DEPTH_STEPS).sub(0.5).mul(scene.depth.mul(2))
                return select(pixel.b.greaterThan(0.5).and(depth.greaterThan(toward.add(bias))), 1, 0)
            }
            const upper = mix(test(0, 0), test(1, 0), fraction.x)
            const lower = mix(test(0, 1), test(1, 1), fraction.x)
            coverage.assign(mix(upper, lower, fraction.y).mul(facingOnly ? smoothstep(0.0, 0.12, toward) : 1))
        })
        return coverage
    }

    const resolveMaterial = createShadowMaterial()
    resolveMaterial.toneMapped = false
    resolveMaterial.fragmentNode = Fn(() => {
        const cell = floor(screenCoordinate.xy).sub(scene.origin).toVar()
        const spot = gridPoint(cell, scene.pixels).toVar()
        const bulge = scene.radius.mul(scene.radius).sub(dot(spot, spot)).toVar()
        If(bulge.lessThanEqual(0), () => { Discard() })
        const receiver = vec3(spot, sqrt(max(bulge, 0))).toVar()
        const threshold = coverThreshold(cell, scene.rig.ditherMode, slot).toVar()
        const shadows = maps.map((_, i) => step(threshold, sample(receiver, i, true)))
        return vec4(shadows[0]!, shadows[1]!, shadows[2]!, 1)
    })()
    const resolve = new Mesh(new PlaneGeometry(1, 1), resolveMaterial)
    resolve.frustumCulled = false
    resolve.name = 'Rocky ring shadow mask'

    const pointCamera = (index: number): void => {
        const { direction, right, up } = maps[index]!
        direction.value.copy(scene.handles[index]!.value).normalize()
        camera.up.copy(Math.abs(direction.value.y) > 0.99 ? POLE_UP : UP)
        right.value.crossVectors(camera.up, direction.value).normalize()
        up.value.crossVectors(direction.value, right.value)
        drawDirection.value.copy(direction.value)
        const radius = diameter.value / 2
        camera.left = camera.bottom = -radius
        camera.right = camera.top = radius
        camera.far = scene.depth.value * 2
        camera.position.copy(drawDirection.value).multiplyScalar(scene.depth.value)
        camera.lookAt(0, 0, 0)
        camera.updateProjectionMatrix()
    }

    return {
        casters, camera, material, resolve,
        setExtent: (radius: number): void => { diameter.value = radius * 2 },
        shadePeer: (cell: NV2, point: NV3, light: number): NF =>
            step(coverThreshold(cell, scene.rig.ditherMode, slot), sample(point, light, false)),
        target: maps[0]!.target,
        pointCamera,
        shrink: (from: number): void => {
            for (let i = from; i < maps.length; i += 1) maps[i]!.target.setSize(1, 1)
        },
        draw: (renderer: WebGPURenderer, count: number, art: number, live: boolean): void => {
            lights.value = count
            mapSide.value = Math.min(MAX_MAP_SIDE, Math.max(MIN_MAP_SIDE, 2 ** Math.ceil(Math.log2(art * diameter.value))))
            const prior = renderer.getRenderTarget()
            const depth = renderer.depth
            try {
                renderer.depth = true
                for (let i = 0; i < count; i += 1) {
                    pointCamera(i)
                    const { target } = maps[i]!
                    target.setSize(mapSide.value, mapSide.value)
                    renderer.setRenderTarget(target)
                    renderer.setClearColor(0x000000, 0)
                    renderer.render(casters, camera)
                    if (!live && buildFailed(renderer, material)) throw new Error('The rocky ring shadow failed to build.')
                }
            } finally {
                renderer.depth = depth
                renderer.setRenderTarget(prior)
            }
        },
        dispose: (): void => {
            for (const { target } of maps) target.dispose()
            material.dispose()
            resolveMaterial.dispose()
            resolve.geometry.dispose()
        },
    }
}

