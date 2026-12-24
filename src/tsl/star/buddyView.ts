import { DataTexture, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu'
import { texture, uv } from 'three/tsl'
import type { DitherMode } from '../settings'
import { SCALE_BUDDY, spriteBox, type BuddyPlace } from './buddy'
import { paintBuddy } from './buddyArt'

// ms a frame
const STAGE_BUDGET = 5

export const createBuddyView = () => {
    let map = new DataTexture(new Uint8Array(4), 1, 1)
    const picture = texture(map, uv().flipY())
    const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
    material.fragmentNode = picture
    const mesh = new Mesh(new PlaneGeometry(1, 1), material)
    mesh.visible = false
    // An export's layer passes set the group's visibility, so `mesh` holds the toggle's
    const group = Object.assign(new Group(), { name: SCALE_BUDDY, renderOrder: 5000 })
    group.add(mesh)
    let started = ''
    let painting: ReturnType<typeof paintBuddy> | null = null
    let slices = 0
    return {
        group,
        show: (on: boolean): void => { mesh.visible = on },
        /* The stage paints a big buddy over several frames and shows the last picture meanwhile */
        write: (place: BuddyPlace, pixels: number, dither: DitherMode, onStage: boolean): void => {
            const key = JSON.stringify([place, pixels, dither, onStage])
            if (key !== started) {
                started = key
                painting = paintBuddy(place, dither, !onStage)
            }
            if (!painting) return
            const end = onStage ? performance.now() + STAGE_BUDGET : Infinity
            let step = painting.next()
            while (!step.done && performance.now() < end) step = painting.next()
            slices += 1
            if (!step.done) return
            painting = null
            const { x, y, width, height } = spriteBox(place, !onStage)
            map.dispose()
            map = new DataTexture(new Uint8Array(step.value.buffer), width, height)
            map.needsUpdate = true
            picture.value = map
            mesh.scale.set(width / pixels, height / pixels, 1)
            mesh.position.set((x + width / 2) / pixels, -(y + height / 2) / pixels, 0)
        },
        /* Grows with each slice, so a still star keeps drawing until its buddy is done */
        revision: (): number => slices,
        dispose: (): void => { map.dispose() },
    }
}
