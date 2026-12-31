/* Mulberry32, matching Cosmorph's seeds */
export function createRng(seed) {
    let s = seed | 0
    function next() {
        s |= 0; s = s + 0x6D2B79F5 | 0
        let t = Math.imul(s ^ s >>> 15, 1 | s)
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
        return ((t ^ t >>> 14) >>> 0) / 4294967296
    }
    function gauss() {
        let u
        do { u = next() } while (u === 0)
        const v = next()
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    }
    return { next, gauss }
}

export function deriveSeed(rootSeed, salt) {
    // XOR sees only the low 32 bits, so the rest of a long seed mixes in separately.
    const high = Math.floor(rootSeed / 2 ** 32)
    const rng = createRng((rootSeed ^ Math.imul(high, 0x85EBCA6B) ^ Math.imul(salt, 0x9E3779B1)) | 0)
    return Math.floor(rng.next() * 0x7FFFFFFF)
}

export function spreadSeed(seed) {
    return Math.imul(seed, 0x9E3779B1) >>> 0
}
