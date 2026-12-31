const watched = new WeakMap()

/* three.js r188 only logs a shader that the GPU refuses, and one draw with it loses the whole frame. So this keeps each material's pipeline. */
const watch = (renderer) => {
    if (watched.has(renderer)) return watched.get(renderer)
    const pipelines = renderer._pipelines
    // Without these parts of three.js, a refused shader goes unnoticed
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
    watched.set(renderer, made)
    return made
}
const refused = ({ backend }, pipeline) => {
    const { error, programGPU } = backend.get(pipeline)
    return error === true || Boolean(backend.gl && programGPU && backend.gl.getProgramParameter(programGPU, backend.gl.LINK_STATUS) === false)
}

export const checked = async (renderer, object, target, start) => {
    const made = watch(renderer)
    const { depth, stencil } = renderer
    // compileAsync() goes by the renderer's settings, and render() by the target's, so r188 would build everything twice
    if (target) Object.assign(renderer, { depth: target.depthBuffer, stencil: target.stencilBuffer })
    let building
    try { building = start() } finally { Object.assign(renderer, { depth, stencil }) }
    await building
    object.traverse(({ material }) => {
        const pipeline = material && made?.get(material)
        if (pipeline && refused(renderer, pipeline)) throw new Error(`The GPU refused a shader of ${material.name || material.type}.`)
    })
}

export const compileFor = async ({ renderer, camera, scene, target = null }, object) => {
    if (renderer.hasInitialized?.() === false) await renderer.init()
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
