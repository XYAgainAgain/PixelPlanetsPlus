// Each import names its file in full, because a bundler can't follow a name put together at run time
const FROM = {
    chunky: () => import('../star/chunky.js'),
    cloudDeck: () => import('../star/cloudDeck.js'),
    curls: () => import('../star/curls.js'),
    cyclone: () => import('../star/cyclone.js'),
    jetStreams: () => import('../star/jetStreams.js'),
    marble: () => import('../star/marble.js'),
    mommyship: () => import('../star/mommyship.js'),
    pebbles: () => import('../star/pebbles.js'),
    taffy: () => import('../star/taffy.js'),
    bubbly: () => import('../star/corona/bubbly.js'),
    envelope: () => import('../star/corona/envelope.js'),
    glow: () => import('../star/corona/glow.js'),
    soot: () => import('../star/corona/soot.js'),
    streamers: () => import('../star/corona/streamers.js'),
    wind: () => import('../star/corona/wind.js'),
    bells: () => import('../deadStar/bells.js'),
    caps: () => import('../deadStar/caps.js'),
    cutGem: () => import('../deadStar/cutGem.js'),
    halo: () => import('../deadStar/halo.js'),
    kintsugi: () => import('../deadStar/kintsugi.js'),
    lightning: () => import('../deadStar/lightning.js'),
    liquid: () => import('../deadStar/liquid.js'),
    magma: () => import('../deadStar/magma.js'),
    plates: () => import('../deadStar/plates.js'),
    pond: () => import('../deadStar/pond.js'),
    shatter: () => import('../deadStar/shatter.js'),
    silk: () => import('../deadStar/silk.js'),
    sparkle: () => import('../deadStar/sparkle.js'),
}
const load = async (name) => {
    if (!name) return null
    if (!FROM[name]) throw new Error(`No star part is called ${name}.`)
    return (await FROM[name]())[name]
}

const bare = ({ corona }) => !corona || corona.reach <= 0 || corona.strength <= 0
const DEAD_PARTS = ['ripples', 'crystal', 'neutron', 'crust']

export const partsOf = (entry) => {
    const { type, look, corona, off = [] } = entry
    const without = (layer) => off.includes(layer)
    const style = without('Corona') || bare(entry) ? null : corona.style.charAt(0).toLowerCase() + corona.style.slice(1)
    if (type === 'pulsar') return { pulsar: without('Pulsar') ? null : { key: 'pulsar' } }
    if (type === 'deadStar') {
        const parts = Object.fromEntries([...DEAD_PARTS.map((part) => [part, look[part] ?? null]), ['glow', style]].filter(([, name]) => name))
        const ball = !without('Surface')
        return { dead: ball || style ? { parts, ball, key: `dead ${ball} ${JSON.stringify(parts)}` } : null }
    }
    // A Cloud Deck that comes first wears no spots, so its order counts
    const pair = [look.first, look.second ?? null]
    const [first, second] = pair.includes(null) || pair.includes('cloudDeck') ? pair : pair.sort()
    return {
        ball: without('Surface') ? null : { first, second, key: `ball ${first} ${second}` },
        corona: style && { style, back: !without('CoronaBack'), key: `corona ${style}` },
        fire: !without('Prominences') && corona?.activity > 0 ? { key: 'fire' } : null,
    }
}
/* Of several balls that a star with one look can borrow, it gets the one that the most stars can */
export const sharedPartsOf = (entries, failed = new Set()) => {
    const balls = entries.map((entry) => partsOf(entry).ball).filter(Boolean)
    const pairs = balls.filter(({ first, second }) => second && ![first, second].includes('cloudDeck'))
    const borrowers = ({ first, second }) => balls.filter((ball) => !ball.second && [first, second].includes(ball.first)).length
    const pairFor = (look) => pairs.filter(({ first, second, key }) => !failed.has(key) && [first, second].includes(look)).sort((a, b) => borrowers(b) - borrowers(a))[0]
    return (entry) => {
        const parts = partsOf(entry)
        return parts.ball && !parts.ball.second ? { ...parts, ball: pairFor(parts.ball.first) ?? parts.ball } : parts
    }
}
// A corona with a few big arms would visibly jump when a live one replaces its saved picture from another side
const ONE_SIDED = ['wind']
export const startsLive = (corona) => ONE_SIDED.includes(corona?.style)
export const staysSaved = ({ dead }) => dead?.parts.glow === 'sparkle'

export const loadBall = async ({ first, second }) => Promise.all([load(first), load(second)])
export const loadCorona = ({ style }) => load(style)
export const loadDead = async ({ parts }) => Object.fromEntries(await Promise.all(Object.entries(parts).map(async ([part, name]) => [part, await load(name)])))
