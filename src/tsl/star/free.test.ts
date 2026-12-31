import { expect, it } from 'vitest'

const sources = import.meta.glob<string>('/src/**/*.{ts,js}', { query: '?raw', import: 'default', eager: true })
// These land in the app's first download, so three.js must stay out
const FREE = [
    'star/choice', 'star/classes', 'star/frame', 'star/looks/spec', 'star/motion', 'star/palettes', 'star/presets', 'star/prominences/growth', 'star/spec', 'disk/spec',
]

const importsOf = (path: string): string[] => {
    const source = sources[path]
    if (source === undefined) throw new Error(`No source at ${path}`)
    return [...source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm)].map(([, still, late]) => (still ?? late)!)
}
const resolve = (from: string, name: string): string => {
    const path = new URL(name, `file://${from}`).pathname
    if (path in sources) return path
    return `${path}.ts` in sources ? `${path}.ts` : `${path}/index.ts`
}
const reaches = (start: string): string[] => {
    const seen = new Set([start])
    const packages: string[] = []
    for (const path of seen) for (const name of importsOf(path)) {
        if (name.startsWith('.')) seen.add(resolve(path, name))
        else packages.push(`${path} → ${name}`)
    }
    return packages
}

it.each(FREE)('%s never loads three.js', (name) => {
    expect(reaches(`/src/tsl/${name}.ts`)).toEqual([])
})
it('sees three.js through another file', () => {
    expect(reaches('/src/tsl/star/scene.ts').some((found) => found.startsWith('/src/tsl/star/shape.ts → three'))).toBe(true)
})
