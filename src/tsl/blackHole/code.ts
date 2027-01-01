import type * as Code from './choice'

/* Loads with the first black hole that opens, to keep the first download small */
let code: typeof Code | null = null
export const holeCode = (): typeof Code => {
    if (!code) throw new Error('loadHole comes before a black hole.')
    return code
}
/* null once loaded */
export const loadHole = (): Promise<void> | null => code ? null : import('./choice').then((loaded) => { code = loaded })
