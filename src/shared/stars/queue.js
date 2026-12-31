export const createQueue = () => {
    const [waiting, running] = [[], new Set()]
    let closed = false
    const start = (job) => {
        waiting.splice(waiting.indexOf(job), 1)
        running.add(job)
        Promise.resolve().then(job.run).then(job.resolve, job.reject).finally(() => {
            running.delete(job)
            fill()
        })
    }
    const fill = () => {
        for (;;) {
            let [first, best] = [null, Infinity]
            for (const job of [...waiting]) {
                const rank = closed ? null : job.rank()
                if (rank === null) {
                    waiting.splice(waiting.indexOf(job), 1)
                    job.resolve(null)
                } else if (rank < best) [first, best] = [job, rank]
            }
            if (!first || [...running].some(({ group }) => group !== first.group)) return
            start(first)
        }
    }
    return {
        ask: (run, rank, group = {}) => new Promise((resolve, reject) => {
            waiting.push({ run, rank, group, resolve, reject })
            fill()
        }),
        idle: () => running.size + waiting.length === 0,
        close: () => {
            closed = true
            fill()
        },
    }
}
