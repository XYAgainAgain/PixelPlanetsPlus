import { Vector4 } from 'three/webgpu'
import { uniformArray } from 'three/tsl'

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
