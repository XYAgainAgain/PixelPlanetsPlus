import type { Node } from 'three/webgpu'
import type { QuakeUniforms } from './quakes.js'
import type { NeutronKnobs } from './types.js'

/* Radians, `laps` whole rounds per churn cycle */
export declare const beat: (time: Node<'float'>, laps: number, start?: number) => Node<'float'>
/* The straight distance between two unit directions, 0–2 */
export declare const chord: (a: Node<'vec3'>, b: Node<'vec3'>) => Node<'float'>
/* 0–1, at both magnetic poles */
export declare const hotSpots: (at: Node<'vec3'>, knobs: Pick<NeutronKnobs, 'cells' | 'hot'>) => Node<'float'>

/* `power` is 0–1 */
export declare const eachQuake: (quakes: QuakeUniforms, body: (place: Node<'vec3'>, age: Node<'float'>, power: Node<'float'>) => void) => void
/* x: the shake, strongest at the quake. y: the front running outward. Both 0–1. */
export declare const shockAt: (at: Node<'vec3'>, quakes: QuakeUniforms) => Node<'vec2'>
/* Heat to add: a ring that spreads over a white dwarf */
export declare const ringAt: (at: Node<'vec3'>, quakes: QuakeUniforms) => Node<'float'>
/* Heat to add: a patch that spreads over a neutron star */
export declare const patchAt: (at: Node<'vec3'>, quakes: QuakeUniforms) => Node<'float'>
