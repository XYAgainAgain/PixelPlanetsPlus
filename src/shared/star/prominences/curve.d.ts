/* A smoothstep on the CPU: 0 at `from`, 1 at `to`. `from` can be the larger one. */
export declare const ease: (from: number, to: number, x: number) => number
export declare const mix: (a: number, b: number, t: number) => number
