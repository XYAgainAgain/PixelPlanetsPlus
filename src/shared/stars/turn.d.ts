import type { Quaternion } from 'three/webgpu'
import type { AnyStar, Point, ThreeModule } from './star.js'

type Turning = Exclude<AnyStar, { readonly type: 'pulsar' }>
/* Seconds in one of the star's loops */
export declare const loopOf: (entry: Turning) => number
/* Turns a star as Star.update() does: by its pose, or with `axis` around that instead of the pose's Tilt and Tip */
export declare const createTurner: (THREE: ThreeModule) => (rotation: Quaternion, entry: Turning, seconds: number, axis?: Point | null) => Quaternion
/* The seconds that stars show, which stop while `calm` is set */
export declare const createClock: () => (seconds: number, calm: boolean) => number
