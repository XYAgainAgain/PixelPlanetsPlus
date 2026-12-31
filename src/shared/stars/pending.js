/* Work that may still run when its owner is disposed. What that work uses has to outlive it. */
export const createPending = () => {
    const busy = new Set()
    const after = (run) => {
        if (busy.size) Promise.allSettled([...busy]).then(() => after(run))
        else run()
    }
    return {
        track: (work) => {
            const done = () => { busy.delete(work) }
            busy.add(work)
            work.then(done, done)
            return work
        },
        after,
    }
}
