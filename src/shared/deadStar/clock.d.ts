import type { Loop } from '../star/numbers.js'
import type { DeadEntry } from './surface.js'

/* Phase is the host's clock ÷ `seconds` */
export declare const deadLoop: (entry: Pick<DeadEntry, 'settings'>) => Loop
/* Radians, for a y-up mesh that PPP's camera would see from +z: `mesh.rotation.set(...deadAngles(entry, phase), 'ZXY')` */
export declare const deadAngles: (entry: Pick<DeadEntry, 'settings' | 'pose'>, phase: number) => [x: number, y: number, z: number]
