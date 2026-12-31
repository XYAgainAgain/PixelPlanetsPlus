import { describe, expect, it } from 'vitest'
import { fromHsv, parseHex, toHex, toHsv } from './color'
import * as gasKnobs from './gasKnobs'
import { settleNumber } from './numberField'
import { STRIP_FRAMES } from './knobSet'
import * as pulsarKnobs from './pulsarKnobs'
import * as orbitKnobs from './orbitKnobs'
import * as ringKnobs from './ringKnobs'
import * as starKnobs from './starKnobs'

describe('color picker math', () => {
    it('brings every picked color back unchanged', () => {
        for (let color = 0; color <= 0xffffff; color += 4099) expect(toHex(fromHsv(toHsv(color)))).toBe(toHex(color))
    })

    it('keeps the hue when a color turns grey', () => {
        expect(toHsv(0x808080, 210).h).toBe(210)
    })

    it('reads 3 or 6 digits and refuses anything else', () => {
        expect(parseHex('f80')).toBe(0xff8800)
        expect(parseHex(' #4FA4B8 ')).toBe(0x4fa4b8)
        for (const text of ['', '#12', '#12345', 'zzzzzz', '#12345678']) expect(parseHex(text)).toBeNull()
    })
})

describe('settleNumber', () => {
    const range = { min: 12, max: 2048, step: 1 }

    it('clamps, snaps, and refuses blanks and words', () => {
        expect(settleNumber('99999', range)).toBe(2048)
        expect(settleNumber('-5', range)).toBe(12)
        expect(settleNumber('100.6', range)).toBe(101)
        expect(settleNumber(' ', range)).toBeNull()
        expect(settleNumber('1e999', range)).toBeNull()
    })

    it('keeps decimals clean and never snaps past the maximum', () => {
        expect(settleNumber('0.30000001', { min: 0, max: 1, step: 0.1 })).toBe(0.3)
        for (const max of [0.3, 0.6, 0.7]) expect(settleNumber(String(max), { min: 0, max, step: 0.1 })).toBe(max)
        expect(settleNumber('10', { min: 0, max: 10, step: 4 })).toBe(8)
        expect(settleNumber('0.123456', { min: 0, max: 1, step: NaN })).toBe(0.123456)
    })
})

it('draws every star, pulsar, Gas Giant, ring, and orbit knob in its colors, and repaints it when they change', () => {
    const sun = [0xffffff, 0xfff7be, 0xffe168, 0xffbb36, 0xee8329, 0xae5035, 0x5d2c42, 0xffea90, 0xffa73e, 0xc44d3b, 0xff8b52, 0xd04b36]
    const blue = sun.map((color) => color >> 8 | (color & 0xff) << 16)
    for (const { STAR_KNOBS, STRIPS, starKnobPicture } of [starKnobs, pulsarKnobs, gasKnobs, ringKnobs, orbitKnobs]) for (const [name, paint] of Object.entries(STAR_KNOBS)) for (const [at, value] of [[0, 0], [0.5, 3], [1, 6]] as const) {
        const { width, height, cells } = paint({ at, value, colors: sun })
        expect([18, 21, 22], name).toContain(height)
        expect(width, name).toBe(height * (STRIPS.has(name) ? STRIP_FRAMES : 1))
        expect(cells.every((color) => color >= -1 && color <= 0xffffff), name).toBe(true)
        expect(paint({ at, value, colors: blue }).cells, name).not.toEqual(cells)
        expect(starKnobPicture(name, { at, value, colors: blue })).not.toBe(starKnobPicture(name, { at, value, colors: sun }))
    }
})
