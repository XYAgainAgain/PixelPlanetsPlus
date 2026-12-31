/* The shape of a star that its partner pulls on, from the Roche potential. Free of three.js. */

/* Step n lies where sin(half the angle from the point) is n ÷ STEPS */
export declare const STEPS: number
export interface Shape {
    /* Center to edge in mean radii at each step, STEPS + 1 of them, in the orbit's plane and square to it */
    readonly plane: Float64Array
    readonly pole: Float64Array
}
/* `q` is the star's mass over its partner's, and `fill` its mean radius over that of the most it can hold, 0–1. At 1 the point is sharp. */
export declare const shapeOf: (q: number, fill: number) => Shape

/* The outline from one side, for writeTide() to pack. Vectors are unit: x right, y down, z to the viewer. */
export declare const outline: (
    shape: Shape,
    /* To the partner */
    toward: readonly [number, number, number],
    /* Out of the orbit's plane */
    axis: readonly [number, number, number],
    /* `toward` as seen, or any way when the point faces the viewer */
    along: readonly [number, number],
    /* Gets 2 × (STEPS + 1) distances: each step on one side of `along`, then on the other */
    out: Float64Array,
) => void
