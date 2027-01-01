import { expect, it } from 'vitest'

const files = import.meta.glob<string>('/src/shared/**/*.js', { query: '?raw', import: 'default', eager: true })
const withImports = (file: string, all = new Set<string>()) => {
    if (all.has(file)) return all
    all.add(file)
    const text = files[`/src/shared/${file}`]
    if (text === undefined) throw new Error(`There is no ${file}.`)
    for (const [, name = ''] of text.matchAll(/^(?:import|export)\b[^'"(]*['"](\.[^'"]+)['"]/gm)) {
        withImports(new URL(name, `https://shared/${file}`).pathname.slice(1), all)
    }
    return all
}

// A host without a build step asks for each of these before the first star shows
it('starts the far stars without a file that only near stars or live bakes need', () => {
    expect([...withImports('stars/saved.js', withImports('stars/field.js'))].sort()).toEqual([
        'deadStar/clock.js', 'light.js', 'noise.js', 'rng.js',
        'star/clock.js', 'star/far.js', 'star/heat.js', 'star/numbers.js', 'star/parts.js', 'star/prominences/curve.js', 'star/ramp.js', 'star/shape.js',
        'stars/bake.js', 'stars/compile.js', 'stars/far.js', 'stars/field.js', 'stars/flat.js', 'stars/looks.js', 'stars/pending.js', 'stars/queue.js',
        'stars/saved.js', 'stars/size.js', 'stars/star.js', 'stars/turn.js', 'stars/wardrobe.js',
    ])
})

it('bakes the corona of a round star without the files of a stretched one', () => {
    expect([...withImports('stars/bakeCorona.js')].filter((file) => /tide|roche/.test(file))).toEqual([])
})
