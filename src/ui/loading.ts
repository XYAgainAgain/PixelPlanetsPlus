export const LOADING_COPY = {
    start: [
        'a tiny world will spin here soon',
        'gathering star stuff',
        'revving up the supernovas',
        'warming stellar nurseries',
        'spilling stars',
    ],
    first: [
        'terraforming the circles',
        'making round stuff outta squares',
        'doodling cool space stuff',
        'huffing star stuff',
        'blowing your mind',
    ],
    fallback: [
        'whoops hang on sorry lol',
        'falling back to alternate renderer!',
        "let's try this with WebGL instead",
        'wait a sec, making it work',
    ],
    planet: [
        'going to warp',
        'entering hyperspace',
        'engaging FTL drive',
        'making jump',
        'spinning up new world',
        'folding spacetime',
    ],
    asteroid: [
        'chiseling space rocks',
        'sprinkling regolith',
        'encrusting with ice',
        'tumbling for smoothness',
        'bit-crushing silicates',
    ],
    classic: [
        'splashing space juice around',
        'carefully applying nostalgia',
    ],
    bands: [
        'rendering flat donut',
        'frisbee incoming!',
        'combing debris field',
    ],
    dust: [
        'pixelating allergens',
        'shaking out cosmic rugs',
        'emptying space vacuum lmao',
        'blowing on VHS tapes',
        'gesundheit',
    ],
    braid: [
        'squiggling',
        'left over right over left',
        'crap, other way around',
        'try some space challah',
        'French or Dutch?',
        "omg it's beautiful",
    ],
    rubble: [
        'making big rocks into lil rocks',
        'smashing asteroids',
        'renting extra gravel',
        'counterfeiting pebbles',
        'emptying dumptruck',
    ],
    disk: [
        'spreading dust everywhere',
        'tossing space pizza dough',
        'losing baby planets in the couch',
    ],
    broken: [
        'attracting mistakes',
        'screwing up an orbit',
        'throwing junk',
    ],
    ice: [
        'zipping up jacket',
        'applying frosting',
        'cooling your device',
    ],
    shadow: [
        'shooing dark globules',
        'attracting attention',
        'aligning solar panels',
        'checking old colony ships',
        'adjusting dramatic lighting',
    ],
    slow: [
        'ah jeez, sorry about the loading times!',
        'yikes, this is taking a bit, sorry!',
        'pls hold, still gathering star stuff!',
        'hAvE pAtIeNcE...',
    ],
} satisfies Record<string, string | readonly string[]>

type Message = keyof typeof LOADING_COPY
export type LoadingKey = Exclude<Message, 'slow'>
type Copy = Record<Message, string | readonly string[]>

const stage = () => {
    const placeholder = document.getElementById('stage-placeholder')!
    const start = document.getElementById('loading-start-text')!
    const chip = document.getElementById('loading-chip')!
    const label = document.getElementById('loading-chip-text')!
    return (startup: boolean, text: string) => {
        placeholder.hidden = !startup
        chip.hidden = startup || !text
        if (startup) start.textContent = text
        else label.textContent = text
    }
}

export const createLoading = (render = stage(), copy: Copy = LOADING_COPY) => {
    const last = new Map<Message, string>()
    const pick = (key: Message): string => {
        const pool = copy[key]
        if (typeof pool === 'string') return pool
        const choices = pool.filter((line) => line !== last.get(key))
        const next = choices[Math.floor(Math.random() * choices.length)] ?? pool[0] ?? ''
        last.set(key, next)
        return next
    }

    let current: LoadingKey | null = null
    let delay: ReturnType<typeof setTimeout> | undefined
    let slow: ReturnType<typeof setTimeout> | undefined
    let visible = false
    const show = (key: LoadingKey | null): void => {
        if (current === key) return
        current = key
        clearTimeout(delay)
        clearTimeout(slow)
        if (!key) {
            visible = false
            render(false, '')
            return
        }
        const startup = key === 'start' || key === 'first' || key === 'fallback'
        let line = ''
        const reveal = (): void => {
            line = pick(key)
            visible = true
            render(startup, line)
        }
        if (startup || visible) reveal()
        else delay = setTimeout(reveal, 400)
        slow = setTimeout(() => render(startup, line + '\n' + pick('slow')), 5000)
    }
    show('start')
    return { show, dispose: () => show(null) }
}
