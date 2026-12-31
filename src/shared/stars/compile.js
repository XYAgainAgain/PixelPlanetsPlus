// A three.js upgrade has to check this file, because it reads private parts of r188. Where one is missing, three.js's plain way goes on.
const watched = new WeakMap()

/* On WebGL, three.js r188 waits for a build with requestAnimationFrame(), which stops in a hidden tab, and it waits forever for a program that was disposed */
const waitWithTimers = (backend) => {
    if (typeof backend.createRenderPipeline !== 'function' || typeof backend._completeCompile !== 'function' || typeof backend.has !== 'function') return
    const create = backend.createRenderPipeline.bind(backend)
    const complete = backend._completeCompile.bind(backend)
    const linked = async ({ programGPU }, pipeline, done) => {
        const waits = () => backend.has(pipeline) && !backend.gl.isContextLost()
        while (waits() && !backend.gl.getProgramParameter(programGPU, done)) await new Promise((resolve) => { setTimeout(resolve, 8) })
        return waits()
    }
    backend.createRenderPipeline = (object, promises) => {
        const { parallel } = backend
        if (!promises || !parallel) return create(object, promises)
        const { pipeline } = object
        Object.assign(backend, { parallel: null, _completeCompile: () => {} })
        try { create(object, null) } finally { Object.assign(backend, { parallel, _completeCompile: complete }) }
        promises.push(linked(backend.get(pipeline), pipeline, parallel.COMPLETION_STATUS_KHR).then((done) => { if (done) complete(object, pipeline) }))
        return undefined
    }
}

/* three.js r188 only logs a shader that the GPU refuses, and one draw with it loses the whole frame. So this keeps each material's pipeline. */
const keepPipelines = (renderer) => {
    const pipelines = renderer._pipelines
    if (typeof pipelines?.getForRender !== 'function' || typeof renderer.backend?.get !== 'function') return null
    const [made, building] = [new WeakMap(), new WeakMap()]
    const getForRender = pipelines.getForRender.bind(pipelines)
    pipelines.getForRender = (object, promises = null) => {
        const known = promises?.length ?? 0
        const pipeline = getForRender(object, promises)
        if (promises) {
            made.set(object.material, pipeline)
            // A second user of a pipeline has to wait for its build too, which three.js doesn't do
            if (promises.length > known) building.set(pipeline, promises.at(-1))
            else if (building.has(pipeline)) promises.push(building.get(pipeline))
        }
        return pipeline
    }
    return made
}
const watch = (renderer) => {
    if (!watched.has(renderer)) {
        if (renderer.backend?.gl) waitWithTimers(renderer.backend)
        watched.set(renderer, keepPipelines(renderer))
    }
    return watched.get(renderer)
}
const refused = ({ backend }, pipeline) => {
    const { error, programGPU } = backend.get(pipeline)
    return error === true || Boolean(backend.gl && programGPU && backend.gl.getProgramParameter(programGPU, backend.gl.LINK_STATUS) === false)
}

let log = null
export const logBuilds = () => log ??= []

export const checked = async (renderer, object, target, start) => {
    if (renderer.hasInitialized?.() === false) await renderer.init()
    const made = watch(renderer)
    const { depth, stencil } = renderer
    // compileAsync() goes by the renderer's settings, and render() by the target's, so r188 would build everything twice
    if (target) Object.assign(renderer, { depth: target.depthBuffer, stencil: target.stencilBuffer })
    let building
    const at = log && performance.now()
    try { building = start() } finally { Object.assign(renderer, { depth, stencil }) }
    await building
    object.traverse(({ material }) => {
        const pipeline = material && made?.get(material)
        if (material && at !== null) log.push({ name: material.name, key: pipeline?.cacheKey, at, took: performance.now() - at })
        if (pipeline && refused(renderer, pipeline)) throw new Error(`The GPU refused a shader of ${material.name || material.type}.`)
    })
}

export const compileFor = async ({ renderer, camera, scene, target = null }, object) => {
    await checked(renderer, object, target, () => {
        const [before, face, mip] = [renderer.getRenderTarget(), renderer.getActiveCubeFace(), renderer.getActiveMipmapLevel()]
        // A mesh that is hidden or out of view would be left out
        const kept = []
        object.traverse((each) => { kept.push([each, each.visible, each.frustumCulled]); Object.assign(each, { visible: true, frustumCulled: false }) })
        try {
            renderer.setRenderTarget(target)
            // It reads the target and the meshes before its first wait
            return renderer.compileAsync(object, camera, scene)
        } finally {
            for (const [each, visible, frustumCulled] of kept) Object.assign(each, { visible, frustumCulled })
            renderer.setRenderTarget(before, face, mip)
        }
    })
}
