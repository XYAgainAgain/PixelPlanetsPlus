export interface Queue {
    /* Runs `run` when it is its turn, and gives back what that gives, or null when the job dropped out.
       The lowest `rank` goes first, and null drops the job. A rank is read many times, so it may only read: it can't throw, or ask for or close anything. Jobs of the same `group` run side by side, and any other job waits for them. */
    ask: <Result>(run: () => Promise<Result> | Result, rank: () => number | null, group?: object) => Promise<Result | null>
    /* Nothing runs or waits */
    idle: () => boolean
    /* Drops every job that waits, now and later. The running ones go on. */
    close: () => void
}
export declare const createQueue: () => Queue
