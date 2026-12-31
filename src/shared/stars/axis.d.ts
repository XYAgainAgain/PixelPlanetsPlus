import type { AnyStar } from './star.js'

/* The axis a star spins on among its planets: the average of their orbits' normals, each flipped to point up, or straight up without any. A round star
   leans up to 4° from it, by its seed. A squashed star and a pulsar don't lean. */
export declare const axisOf: (entry: Pick<AnyStar, 'type' | 'settings'>, normals?: readonly (readonly [number, number, number])[]) => [x: number, y: number, z: number]
