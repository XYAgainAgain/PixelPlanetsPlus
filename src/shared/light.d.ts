import type { Node } from 'three/webgpu'

/* What a material hands to its host. Most hosts blend linear light and encode it at the end. One whose renderer has the output
   color space LinearSRGBColorSpace blends finished screen values instead. The shader finds out when it is built, so nothing needs a setting. */

/* A finished screen color (sRGB, 0–1) */
export declare const hostColor: (color: Node<'vec3'>) => Node<'vec3'>
/* 0–1: a share of linear light. On screen values it grows, so that over black space it looks the same. */
export declare const hostCover: (cover: Node<'float'>) => Node<'float'>
/* Linear light */
export declare const hostLight: (light: Node<'vec3'>) => Node<'vec3'>
/* Linear light from a surface that lies over itself in many added layers */
export declare const hostPile: (light: Node<'vec3'>) => Node<'vec3'>
/* 0–1: what a layer of light hides of whatever is behind it. `light` is what the layer adds, in the host's colors. */
export declare const hostVeil: (cover: Node<'float'>, light: Node<'vec3'>) => Node<'float'>
