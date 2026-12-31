import type { RealId } from './system'

/* Apart from the systems, because the preset menu needs them before a group's code loads */
export const REAL_NAMES: Readonly<Record<RealId, { readonly label: string, readonly seed: number, readonly fact: string, readonly stars: readonly string[] }>> = {
    algol: {
        label: 'Algol', seed: 5, stars: ['Algol A', 'Algol B'],
        fact: 'The big orange star was once the heavier one, until it lost most of its mass to its partner.',
    },
    sirius: {
        label: 'Sirius', seed: 3, stars: ['Sirius A', 'Sirius B'],
        fact: 'Sirius B weighs as much as the Sun and is smaller than Earth.',
    },
    alphaCentauri: {
        label: 'Alpha Centauri', seed: 4, stars: ['Alpha Centauri A', 'Alpha Centauri B', 'Proxima Centauri'],
        fact: 'Proxima, the third star, is the closest star to the Sun.',
    },
    albireo: {
        label: 'Albireo', seed: 8, stars: ['Albireo A', 'Albireo B'],
        fact: 'Nobody has proved that these two orbit each other at all.',
    },
    antares: {
        label: 'Antares', seed: 9, stars: ['Antares A', 'Antares B'],
        fact: 'The small blue star plows through gas that the red supergiant blew off.',
    },
    mira: {
        label: 'Mira', seed: 26, stars: ['Mira A', 'Mira B'],
        fact: 'A bridge of gas runs from the red giant to its white dwarf.',
    },
    polaris: {
        label: 'Polaris', seed: 23, stars: ['Polaris Aa', 'Polaris Ab', 'Polaris B'],
        fact: 'The North Star is three stars, and the big one swells and shrinks every four days.',
    },
    etaCarinae: {
        label: 'Eta Carinae', seed: 11, stars: ['Eta Carinae A', 'Eta Carinae B'],
        fact: 'In 1843 it flared up to become one of the brightest stars in the sky.',
    },
}
