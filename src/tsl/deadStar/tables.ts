import { Vector3, Vector4 } from 'three/webgpu'
import { uniformArray } from 'three/tsl'
import { fraction } from '../star/motion'
import { cellAt } from '../star/pose'
import type { StarShared } from '../star/uniforms'

/* The same for every pixel, so the CPU fills them before each draw */
const createRows = (count: number) => uniformArray<'vec4'>(Array.from({ length: count }, () => new Vector4()), 'vec4')
export type Rows = ReturnType<typeof createRows>
export type Table = (count: number, fill: (rows: readonly Vector4[]) => void) => Rows
export const createTables = () => {
    const steps: (() => void)[] = []
    return {
        table: ((count, fill) => {
            const rows = createRows(count)
            steps.push(() => { fill(rows.array as Vector4[]) })
            return rows
        }) as Table,
        refresh: (): void => { for (const step of steps) step() },
    }
}

/* Mirrors salted in ../star/noise.ts */
export const saltAt = ({ salt }: StarShared, step: number): number => salt.value + step * 0x10001
/* Mirrors askew in ../star/noise.ts */
export const askewAt = ({ x, y, z }: Vector3): Vector3 => new Vector3(0.64 * x + 0.48 * y - 0.6 * z, -0.6 * x + 0.8 * y, 0.48 * x + 0.36 * y + 0.8 * z)
/* Mirrors drift in ../star/noise.ts */
export const driftAt = ({ phase, churns }: StarShared, laps: number, reach: number, start = 0): Vector3 => {
    const angle = fraction(phase.value * churns.value * laps) * 2 * Math.PI + start
    return new Vector3(Math.sin(angle), Math.cos(angle), Math.sin(angle + 2.1)).multiplyScalar(reach)
}
export const cellVector = (x: number, y: number, z: number, salt: number): Vector3 => new Vector3(...cellAt(x, y, z, salt).slice(0, 3) as [number, number, number])
