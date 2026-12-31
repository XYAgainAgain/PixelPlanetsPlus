// Places in a star's list of 12 colors
export const HOT = [0, 1, 7, 8, 9]
export const FLAME = [1, 7, 8]
export const DARK = [8, 9, 5, 6]
export const DUST = [8, 9, 5]
export const SPILL = [1]

export const tone = (heat, steps, hatch = 0.5, cover = null) => ({ heat, steps, hatch, cover })

/* A tone the surface has: a darker one outlines the disc, a hotter one outshines it */
export const spill = (heat) => tone(heat.sub(0.6).mul(2.5), SPILL, 0.45)
