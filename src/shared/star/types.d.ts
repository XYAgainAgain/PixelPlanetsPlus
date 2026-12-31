import type { Node } from 'three/webgpu'

/* Every look reads all four. Ranges are the ones PPP uses. */
export interface StarKnobs {
    /* Convection cells per star radius, above 0: about 1 on a supergiant, 5.5 on the Sun */
    cells: Node<'float'>
    /* Whole, 1–7. Jet Streams, Marble, and Pebbles ignore `samples`, so the host lowers this until the finest octave is wider than a sample. */
    octaves: Node<'int'>
    /* −1 (dark lines) to 1 (bright lines) */
    threads: Node<'float'>
    /* 0–1, the strength of broad light and dark areas */
    patches: Node<'float'>
}
export interface CurlsKnobs extends StarKnobs {
    /* 0–1.4; the host applies contrast, and Curls reads it to calm a star with few cells */
    contrast: Node<'float'>
}
export interface CloudKnobs extends StarKnobs {
    /* 0–1, how much cloud hides the glow. A Cloud Deck wears no spots, whose cover is another number. */
    cover: Node<'float'>
}

/* Call it inside the host's Fn. Returns raw heat, 0 (darkest) to 1 (white-hot) and about 0.5 on average.
   The host's pass comes next: contrast, warmth, poles, and limb. */
export type StarLook<Knobs extends StarKnobs = StarKnobs> = (
    /* Unit, in the star's frame, with y through the poles. +y is down in PPP's picture, so a y-up sphere negates y to match it. */
    direction: Node<'vec3'>,
    /* From spreadSeed() in ../rng.js, because the octaves read the numbers after it */
    seed: Node<'uint'>,
    knobs: Knobs,
    /* The star's diameter on screen in pixels, or a baked map's width ÷ π. Finite, and 16 or more.
       One number for the whole star, because a per-pixel value tears some looks. */
    samples: Node<'float'>,
    /* Churn cycles; each whole one closes the loop. Wrap a long clock to 0–1, because Taffy reads it unwrapped. */
    time: Node<'float'>,
    /* For a star without a pixel grid: Cloud Deck and Curls soften their edges, and Chunky and Cyclone keep their scale at any size */
    soft?: boolean,
) => Node<'float'>
