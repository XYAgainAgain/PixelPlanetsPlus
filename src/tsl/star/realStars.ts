import type { RealStarId } from './classes'

interface StarFacts {
    readonly spectralType: string
    readonly lightYears: number
    readonly constellation: string | null
    readonly fact: string
}

// Light-years: catalog parallaxes
export const STAR_FACTS: Readonly<Record<RealStarId, StarFacts>> = {
    sun: {
        spectralType: 'G2V', lightYears: 0.0000158, constellation: null,
        fact: 'Its light takes about 8 minutes and 20 seconds to reach Earth.',
    },
    sirius: {
        spectralType: 'A0mA1 Va', lightYears: 8.61, constellation: 'Canis Major',
        fact: 'The brightest star at night has a tiny companion smaller than Earth.',
    },
    proxima: {
        spectralType: 'M5.5Ve', lightYears: 4.246, constellation: 'Centaurus',
        fact: 'The nearest star after the Sun, yet far too faint to see without a telescope.',
    },
    rigel: {
        spectralType: 'B8 Ia', lightYears: 860, constellation: 'Orion',
        fact: 'In the Sun\'s place, Rigel would swallow Mercury at the closest point of its orbit.',
    },
    betelgeuse: {
        spectralType: 'M1–M2 Ia–Iab', lightYears: 550, constellation: 'Orion',
        fact: 'In the Sun\'s place, it would swallow Mars and reach into the asteroid belt.',
    },
    achernar: {
        spectralType: 'B6 Vpe', lightYears: 139, constellation: 'Eridanus',
        fact: 'It spins so fast that it is about 35% wider at the equator than pole to pole.',
    },
    hind: {
        spectralType: 'C7,6e', lightYears: 1490, constellation: 'Lepus',
        fact: 'Its discoverer compared its deep crimson to a drop of blood against the sky.',
    },
    hlTauri: {
        spectralType: 'K5', lightYears: 480, constellation: 'Taurus',
        fact: 'A baby star whose dust disk has rings and gaps where planets may be forming.',
    },
    wr124: {
        spectralType: 'WN8h', lightYears: 21000, constellation: 'Sagitta',
        fact: 'It races along at about 200 km/s, wrapped in gas it has thrown off.',
    },
    luhman16B: {
        spectralType: 'T0.5', lightYears: 6.51, constellation: 'Vela',
        fact: 'Astronomers have made a weather map of its patchy clouds.',
    },
    mira: {
        spectralType: 'M5–M9 IIIe', lightYears: 300, constellation: 'Cetus',
        fact: 'It drags a tail of shed gas 13 light-years long.',
    },
    betaPictoris: {
        spectralType: 'A6V', lightYears: 64, constellation: 'Pictor',
        fact: 'In 1984 it became the first star to have its dusty disk photographed.',
    },
    tabby: {
        spectralType: 'F3V', lightYears: 1450, constellation: 'Cygnus',
        fact: 'Its light has dipped by up to 20%, far more than any planet could block.',
    },
    trappist1: {
        spectralType: 'M8V', lightYears: 40.7, constellation: 'Aquarius',
        fact: 'Only a bit wider than Jupiter, it has seven Earth-sized planets.',
    },
    tauCeti: {
        spectralType: 'G8V', lightYears: 11.9, constellation: 'Cetus',
        fact: 'In 1960 it was one of the first stars searched for alien radio signals.',
    },
    vega: {
        spectralType: 'A0Va', lightYears: 25, constellation: 'Lyra',
        fact: 'It was the pole star around 12,000 BC, and it will be again.',
    },
    polaris: {
        spectralType: 'F7 Ib', lightYears: 447, constellation: 'Ursa Minor',
        fact: 'The North Star swells and shrinks about every four days.',
    },
    etaCarinae: {
        spectralType: 'LBV', lightYears: 7500, constellation: 'Carina',
        fact: 'An eruption in 1843 made it briefly the second-brightest star at night.',
    },
}
