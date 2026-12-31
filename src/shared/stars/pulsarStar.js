import { uniform } from 'three/tsl'
import { createPulsar } from '../pulsar/pulsar.js'
import { finish } from './finish.js'

export const make = (THREE, entry) => {
    // Its group turns by the pose, so an axis has to undo that first
    const [leaning, up, axisAt] = [new THREE.Quaternion().setFromEuler(new THREE.Euler(entry.pose.tip, 0, -entry.pose.tilt, 'ZXY')).invert(), new THREE.Vector3(0, 1, 0), new THREE.Vector3()]
    const shine = uniform(1)
    const pulsar = createPulsar(entry)
    const meshes = []
    pulsar.group.traverse((each) => { if (each.isMesh) meshes.push(each) })
    for (const material of new Set(meshes.map((mesh) => mesh.material))) finish(THREE, material, shine)
    meshes.sort((a, b) => a.renderOrder - b.renderOrder).forEach((mesh, i) => {
        mesh.userData.place = i / meshes.length
        mesh.material.name ||= `pulsar ${i}`
    })
    const group = new THREE.Group().add(pulsar.group)
    // Its lengths are body widths, and every star here has a ball of radius 1
    group.scale.setScalar(1 / entry.settings.star)
    return {
        group, meshes,
        write: (seconds, camera, height, { light, calm, axis, delta }) => {
            shine.value = light
            if (axis) group.quaternion.setFromUnitVectors(up, axisAt.copy(axis)).multiply(leaning)
            else group.quaternion.identity()
            return pulsar.update(seconds, camera, height, { calm, open: delta })
        },
        dispose: () => { pulsar.dispose() },
    }
}
