const jet = {
    blue: ['#0a0a30', '#28309a', '#4a7cf0', '#9ad8ff', '#ffffff'],
    indigo: ['#0c0828', '#3a2a9a', '#6a6af0', '#b0c0ff', '#ffffff'],
    orchid: ['#12082c', '#4a229a', '#9250ea', '#dcaaff', '#ffffff'],
    cyan: ['#04122c', '#0c4a8c', '#18a4d8', '#8cf0ff', '#ffffff'],
    green: ['#041a1c', '#0a5a4c', '#1cc088', '#a0ffc8', '#ffffff'],
    rose: ['#1c0624', '#7a1c6a', '#e0489c', '#ffb0cc', '#ffffff'],
}

export const LOOKS = ['body', 'banks', 'threads', 'flares', 'spiral', 'stream', 'ringlets', 'swirl']
export const LOOK_NAMES = { body: 'Body', banks: 'Banks', threads: 'Threads', flares: 'Hot Spots', spiral: 'Spiral', ringlets: 'Ringlets', stream: 'Stream', swirl: 'Swirl' }

const shared = { arms: 2, pitch: 0.5, armTurns: 0.5, spots: 4, jetFlow: 0.5, jetLight: 0.6, jetLength: 0, jetShape: [0.5, 0.16, 0.024], knots: 0, glow: 0.35, contrast: 0.5, falloff: 0.42, ring: 0.6, size: 1, speed: 1, spin: 1, seed: 1, inner: 3, heat: [0.9, 0.1, 1], shear: 1.5, twist: 0.12, tint: 0.4 }

// Body's slits and mist are drawn for these
const body = { shear: 0.9, twist: 0.34 }

export const KINDS = {
    hero: {
        ...shared, name: 'Supermassive Mama', look: 'body', bend: true,
        pose: { tilt: 0, tip: 25, pivot: 0 }, spin: -1, inner: 1.7, outer: 9.4, cycleSeconds: 5, cycles: 4, orbit: 1, shear: 0.9, twist: 0.34, tint: 0.08,
        brightness: 0.98, beaming: 0.5, contrast: 0.5, falloff: 0.7, heat: [1.05, 0.05, 0.5],
        fits: {
            spiral: { heat: [1, 0.24, 0.8], falloff: 0.55 },
            stream: { brightness: 0.84 },
            ringlets: { heat: [0.95, 0.24, 0.8], falloff: 0.5, brightness: 0.82 },
            swirl: { heat: [1.05, 0.5, 0.8], falloff: 0.5 },
        },
        palettes: {
            orchid: { name: 'Orchid', disk: ['#77675c', '#5d4070', '#6229aa', '#873fcc', '#cb74f2', '#ffb8f6'], night: '#07040f', flash: '#fff4ff', ring: '#ff6a34', jet: jet.orchid },
            ember: { name: 'Ember', disk: ['#8a1f3a', '#c22f2c', '#ee5a1e', '#ff8f24', '#ffc55a', '#fff0b8'], night: '#120308', jet: jet.indigo },
            lagoon: { name: 'Lagoon', disk: ['#b0603a', '#5a4a9a', '#2a5cc0', '#1f9ac8', '#5fe0d0', '#d8ffe8'], night: '#040a18', jet: jet.cyan },
            true: { name: 'True Color', kelvin: [2100, 9500], night: '#080406', jet: jet.indigo },
        },
    },
    quasar: {
        ...shared, name: 'Uncle Quasar', look: 'banks', bend: true,
        pose: { tilt: 26, tip: 24, pivot: 0 }, outer: 15, cycleSeconds: 5, cycles: 4, orbit: 1.1, brightness: 0.76, beaming: 0.55, glow: 0.9, jetLength: 28, contrast: 0.6,
        fits: { body: { ...body, brightness: 0.9 }, ringlets: { brightness: 0.66 } },
        palettes: {
            sapphire: { name: 'Sapphire', disk: ['#7a3a8a', '#4a4ad0', '#2f7cf0', '#5ab8ff', '#a8e4ff', '#f0fbff'], night: '#040618', jet: ['#0a0a30', '#28309a', '#4a7cf0', '#9ad8ff', '#ffffff'] },
            solar: { name: 'Solar', disk: ['#7a1f4a', '#c03038', '#f0641e', '#ffa528', '#ffdc70', '#fffbe0'], night: '#14040c', jet: ['#0c0828', '#3a2a9a', '#6a6af0', '#b0c0ff', '#ffffff'] },
            true: { name: 'True Color', kelvin: [2700, 22000], night: '#05060c', jet: ['#080a24', '#2a3a8a', '#5a84e0', '#b4d4ff', '#ffffff'] },
        },
    },
    lil: {
        ...shared, name: 'Lil Quasar', look: 'threads', bend: true,
        pose: { tilt: -24, tip: 22, pivot: 0 }, outer: 7.6, cycleSeconds: 1.4, cycles: 8, orbit: 1.3, brightness: 0.76, beaming: 0.6, glow: 0.7, contrast: 0.6, falloff: 0.34, heat: [1, 0.12, 0.9],
        jetLength: 17, jetShape: [0.34, 0.03, 0.005], jetFlow: 1, jetLight: 0.62, knots: 0.6, arms: 3, pitch: 0.7, armTurns: 0.34,
        fits: { body: { ...body, brightness: 0.94 }, ringlets: { brightness: 0.62 }, stream: { brightness: 0.72 } },
        palettes: {
            scarlet: { name: 'Scarlet', disk: ['#6a0c34', '#b81438', '#f4304a', '#ff7a84', '#e6d4ff', '#f4faff'], night: '#10030e', jet: jet.cyan },
            plasma: { name: 'Plasma', disk: ['#1c2a9c', '#4a20c8', '#a01fe0', '#f03cd0', '#ff9ae0', '#fff0ff'], night: '#08041a', jet: jet.green },
            true: { name: 'True Color', kelvin: [5200, 25000], night: '#04060e', jet: jet.indigo },
        },
    },
    hungry: {
        ...shared, name: 'Small & Hungry', look: 'stream', bend: true,
        pose: { tilt: 14, tip: 30, pivot: 0 }, outer: 9, cycleSeconds: 1.8, cycles: 6, orbit: 1.2, brightness: 0.62, beaming: 0.6, contrast: 0.6, arms: 3, pitch: 0.7, armTurns: 0.34, glow: 0.45,
        fits: { body: { ...body, brightness: 0.86 }, ringlets: { brightness: 0.54 }, swirl: { brightness: 0.7 } },
        palettes: {
            acid: { name: 'Acid', disk: ['#24406a', '#1f7a80', '#2cb878', '#9ae24a', '#e2f56a', '#f6ffb0'], night: '#030a10', jet: jet.green },
            candy: { name: 'Candy', disk: ['#4a2a8a', '#9a2fa8', '#f03c8c', '#ff7a6a', '#ffc870', '#fffce0'], night: '#0c0416', jet: jet.rose },
            true: { name: 'True Color', kelvin: [3000, 25000], night: '#04060e', jet: jet.indigo },
        },
    },
    quiet: {
        ...shared, name: 'Hiding in Plain Sight', look: null, bend: true,
        pose: { tilt: 0, tip: 14, pivot: 0 }, outer: 8.6, cycleSeconds: 7, cycles: 4, orbit: 1, brightness: 0.7, beaming: 0.45, ring: 0.75, glow: 0,
        fits: { body: { ...body, brightness: 0.86 }, stream: { brightness: 0.74 }, ringlets: { brightness: 0.52 } },
        palettes: {
            violet: { name: 'Violet', disk: ['#3c2c96', '#6a35b8', '#a43fd0', '#e86fd8', '#ffa4dc', '#ffe2f4'], night: '#0c0618', jet: jet.orchid },
            teal: { name: 'Teal', disk: ['#2a4a9a', '#1f7ac0', '#1fa8c8', '#5fe0d0', '#a0f4dc', '#e4fff0'], night: '#040a18', jet: jet.cyan },
            ember: { name: 'Ember', disk: ['#8a1f3a', '#c83428', '#ee5a1e', '#ff8f24', '#ffc55a', '#fff0b8'], night: '#120308', jet: jet.indigo },
        },
    },
    flat: {
        ...shared, name: 'Flat Disk', look: 'swirl', bend: false,
        pose: { tilt: -34, tip: 16, pivot: 0 }, inner: 3.1, outer: 10.5, cycleSeconds: 6, cycles: 4, orbit: 1, brightness: 0.74, beaming: 0.25, ring: 0.8, contrast: 0.6, glow: 0.2,
        fits: { body: { ...body, brightness: 0.88 }, stream: { brightness: 0.64 }, ringlets: { brightness: 0.58 } },
        palettes: {
            deepFold: { name: 'Deep-Fold', disk: ['#65233f', '#a8323a', '#e64539', '#ff8933', '#ffc85a', '#fff5d6'], night: '#16060f', jet: jet.indigo },
            mint: { name: 'Mint', disk: ['#2a3a6a', '#2a6a8a', '#2fa89a', '#70e0a0', '#b8f8b8', '#ecffd8'], night: '#050a14', jet: jet.green },
            true: { name: 'True Color', kelvin: [2000, 8000], night: '#0a0406', jet: jet.indigo },
        },
    },
}

export const specOf = (kind, look) => {
    const { fits, palettes, name, ...rest } = KINDS[kind]
    return { ...rest, ...fits?.[look], look }
}
