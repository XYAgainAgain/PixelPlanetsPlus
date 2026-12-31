/* Chenciner & Montgomery 2000 (arXiv:math/0011268), from Simó's start values */
const ACROSS = [[1, -1.1008412], [5, 0.0253920], [7, 0.0058761], [11, -0.0004231], [13, -0.0001230]]
const UP = [[2, -0.3388100], [4, -0.0559641], [8, 0.0030043], [10, 0.0008059]]
export const EIGHT_GAP = 0.6905266
export const EIGHT_REACH = 1.0810171

const TAU = 2 * Math.PI
const sum = (terms, share) =>
    terms.reduce((total, [wave, size]) => total + size * Math.sin(TAU * wave * share), 0)
export const eightAt = (share) => [sum(ACROSS, share), sum(UP, share)]
