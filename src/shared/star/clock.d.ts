import type { Loop, StarSettings } from './numbers.js'
import type { StarEntry } from './surface.js'

/* What numbers.js takes */
export declare const knobsOf: (entry: Pick<StarEntry, 'settings'>) => StarSettings & StarEntry['settings']
/* Phase is the host's clock ÷ `seconds` */
export declare const starLoop: (entry: Pick<StarEntry, 'settings'>) => Loop
/* Radians, for a y-up mesh that PPP's camera would see from +z: `mesh.rotation.set(...meshAngles(entry, phase), 'ZXY')` */
export declare const meshAngles: (entry: Pick<StarEntry, 'settings' | 'pose'>, phase: number) => [x: number, y: number, z: number]
