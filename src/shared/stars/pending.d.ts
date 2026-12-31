export interface Pending {
    /* Gives the promise back as it is */
    track: <Work extends Promise<unknown>>(work: Work) => Work
    /* Runs once no tracked work is left, or at once without any */
    after: (run: () => void) => void
}
export declare const createPending: () => Pending
