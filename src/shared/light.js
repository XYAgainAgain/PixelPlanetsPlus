import { Fn, max, min, pow, sRGBTransferEOTF, sRGBTransferOETF, vec3 } from 'three/tsl'

// three.js's LinearSRGBColorSpace: a renderer that writes it encodes nothing at the end, so it blends screen values
const UNENCODED = 'srgb-linear'
const onScreen = ({ renderer }) => renderer.outputColorSpace === UNENCODED

export const hostColor = Fn(([color], builder) => (onScreen(builder) ? vec3(color) : sRGBTransferEOTF(color)))
export const hostCover = Fn(([cover], builder) => (onScreen(builder) ? sRGBTransferOETF(vec3(cover)).x : cover.toFloat()))
// Screen values of many thin layers add up to more than their light does, so the light of each is dimmed by this power.
// It lies between 1 ÷ 2.2, for a single layer, and 1, for countless ones.
const PILED = 0.8
export const hostPile = Fn(([light], builder) => {
    if (!onScreen(builder)) return vec3(light)
    const most = max(light.x, light.y, light.z, 0.00001).toVar()
    return sRGBTransferOETF(light.div(most)).mul(pow(most, PILED))
})
export const hostLight = Fn(([light], builder) => (onScreen(builder) ? sRGBTransferOETF(light) : vec3(light)))
// A target of screen values clips at white, so a layer that hid more than it adds would grey what is white already
export const hostVeil = Fn(([cover, light], builder) => (onScreen(builder) ? min(cover, light.x, light.y, light.z) : cover.toFloat()))
