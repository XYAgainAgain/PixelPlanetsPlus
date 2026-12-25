import type { Node } from 'three/webgpu'
import type { FungalPlace } from './fungal.js'

export type SkinLook = 'loam' | 'pores' | 'gills' | 'folds' | 'slime' | 'blisters'

export interface SkinKnobs {
    /* 0–1; the finest layer comes in from 0 to ⅓ */
    detail: Node<'float'>
    /* A loop's phase */
    time: Node<'float'>
}

export interface FungalSkin {
    /* About 0–1 */
    height: Node<'float'>
    /* Along the ground, in planet radii up per radius across, so the normal is `at` minus this */
    slope: Node<'vec3'>
    /* 0–1; holes and creases that no light reaches */
    pit: Node<'float'>
    /* 0–1, where a glint can land */
    wet: Node<'float'>
    /* 0 or 1, where a film of another color lies over the ground */
    coat: Node<'float'>
}

/* Run it inside the host's Fn. `look` picks code, so a new look is a new shader. */
export declare function fungalSkin(look: SkinLook, place: FungalPlace, knobs: SkinKnobs): FungalSkin
