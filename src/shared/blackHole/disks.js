import { abs, cos, exp, float, fract, max, min, select, smoothstep } from 'three/tsl'

const body = ({ streaks, visible, wound, fine: fineOf }) => (at, u) => {
    const place = wound(at, u.twist)
    const wide = streaks(place, 4, 1.6, 31).toVar()
    const mid = streaks(place, 11, 3.0, 32, wide.y.mul(0.2)).toVar()
    const grain = streaks(place, 25, 7.0, 33, mid.y.mul(0.1)).toVar()
    const fine = grain.mul(visible(place, 25, 7)).toVar()
    const hair = fineOf(place, 61, 10.0, 34, fine.y.mul(0.05))
    const slit = smoothstep(0.62, 0.86, grain.y.add(hair.y.mul(0.2))).mul(smoothstep(0.04, 0.3, place.share)).mul(smoothstep(0.62, 0.85, place.share).mul(-0.75).add(1.0))
    const hot = exp(place.share.mul(-6.5)).toVar()
    const edge = smoothstep(0.66, 1.0, place.share.add(wide.x.mul(0.05)).add(mid.x.mul(0.07))).toVar()
    return {
        base: { light: hot.mul(0.42).add(0.57).sub(edge.mul(0.78)), heat: hot.mul(0.56).add(0.44).sub(place.share.mul(0.06)).sub(edge.mul(0.55)) },
        light: wide.x.mul(0.12).add(mid.x.mul(0.22)).add(fine.x.mul(0.13)).add(hair.x.mul(0.07)).sub(slit.mul(0.95).mul(place.open)),
        heat: mid.x.mul(0.05).add(fine.x.mul(0.05)),
    }
}

const banks = ({ streaks, visible, wound, fine: fineOf }) => (at, u) => {
    const place = wound(at, u.twist)
    const wide = streaks(place, 5, 1.7, 1).toVar()
    const mid = streaks(place, 14, 2.6, 2, wide.y.mul(0.25)).toVar()
    const fine = streaks(place, 34, 5.0, 3, mid.y.mul(0.12)).mul(visible(place, 34, 5)).toVar()
    const hair = fineOf(place, 79, 9.0, 4, fine.y.mul(0.05))
    const bank = wide.x.mul(0.55).add(mid.x.mul(0.6)).toVar()
    const cuts = streaks(place, 27, 4.6, 23, wide.x.mul(0.2)).toVar()
    const deep = smoothstep(0.12, 0.6, place.share)
    const slash = smoothstep(0.2, 0.55, cuts.x.add(fine.y.mul(0.35))).mul(deep.mul(0.95).add(0.15))
    return {
        light: bank.mul(0.8).add(fine.x.mul(0.42)).add(hair.x.mul(0.3)).mul(u.contrast).sub(slash.mul(0.95).mul(place.open)),
        heat: bank.mul(-0.2).add(fine.x.mul(-0.1)),
    }
}

const threads = ({ streaks, visible, fine: fineOf }) => (place, u) => {
    const wide = streaks(place, 2, 4.5, 5).toVar()
    const mid = streaks(place, 4, 13, 6, wide.y.mul(0.05)).toVar()
    const fine = streaks(place, 7, 34, 7, mid.y.mul(0.02)).mul(visible(place, 7, 34)).toVar()
    const hair = fineOf(place, 12, 88, 8)
    const lane = smoothstep(0.02, 0.34, abs(mid.y.add(wide.x.mul(0.3)))).oneMinus()
    return {
        light: wide.x.mul(0.35).add(mid.x.mul(0.5)).add(fine.x.mul(0.5)).add(hair.x.mul(0.34)).sub(lane.mul(0.5)).mul(u.contrast),
        heat: mid.x.mul(0.16).add(wide.y.mul(0.14)),
    }
}

const flares = ({ streaks, visible }) => (place, u) => {
    const wide = streaks(place, 3, 5, 9).toVar()
    const mid = streaks(place, 6, 17, 10, wide.y.mul(0.05)).toVar()
    const fine = streaks(place, 13, 46, 11, mid.y.mul(0.02)).mul(visible(place, 13, 46)).toVar()
    const hot = float(0.0).toVar()
    for (const spot of u.spots) {
        const turns = fract(spot.x.sub(place.turn)).toVar()
        const behind = select(turns.greaterThan(0.93), turns.sub(1.0), turns).toVar()
        const tail = max(behind, 0.0).toVar()
        const off = place.folds.sub(spot.y).sub(tail.mul(0.42)).div(spot.z.mul(tail.mul(2.0).add(1.0))).toVar()
        const nose = min(behind, 0.0).mul(42.0)
        const along = exp(tail.mul(-7.5).sub(nose.mul(nose))).mul(smoothstep(0.6, 0.93, tail).oneMinus())
        hot.assign(max(hot, exp(off.mul(off).negate()).mul(along).mul(spot.w)))
    }
    const ragged = hot.mul(fine.x.mul(0.7).add(mid.x.mul(0.6)).add(1.0))
    return {
        light: wide.x.mul(0.36).add(mid.x.mul(0.38)).add(fine.x.mul(0.34)).mul(u.contrast).sub(0.28).add(ragged.mul(1.15)),
        heat: mid.x.mul(0.12).add(ragged.mul(0.8)),
    }
}

const spiral = ({ streaks, visible }) => (place, u) => {
    const wide = streaks(place, 4, 4, 12).toVar()
    const mid = streaks(place, 9, 13, 13, wide.y.mul(0.08)).toVar()
    const fine = streaks(place, 19, 38, 14, mid.y.mul(0.03)).mul(visible(place, 19, 38)).toVar()
    const arm = fract(place.turn.mul(u.arms).add(place.folds.mul(u.pitch).mul(u.arms)).sub(u.armPhase).add(wide.x.mul(0.1)).add(mid.x.mul(0.045))).toVar()
    const crest = exp(arm.mul(-3.4)).mul(smoothstep(0.0, 0.07, arm)).toVar()
    const second = exp(fract(arm.add(0.62)).mul(-7.0)).mul(0.35)
    return {
        light: crest.mul(1.15).add(second).sub(0.42).add(wide.x.mul(0.2).add(mid.x.mul(0.34)).add(fine.x.mul(0.36)).mul(crest.mul(0.7).add(0.55))).mul(u.contrast),
        heat: crest.mul(0.5).sub(0.2).add(mid.x.mul(0.1)),
    }
}

const ringlets = ({ streaks, visible }) => (place, u) => {
    const wide = streaks(place, 3, 5, 15).toVar()
    const fine = streaks(place, 8, 40, 16).mul(visible(place, 8, 40)).toVar()
    const bent = place.folds.add(wide.y.mul(0.014)).toVar()
    const clear = visible(place, 1, 7)
    const rings = cos(bent.mul(19.0).add(cos(bent.mul(7.3).add(u.arms)).mul(2.1))).mul(clear).toVar()
    const gap = smoothstep(-0.92, -0.5, rings)
    const pulse = fract(place.folds.mul(1.5).sub(u.armPhase)).toVar()
    const wave = exp(pulse.oneMinus().mul(-9.0)).add(exp(pulse.mul(-40.0)))
    return {
        light: rings.mul(place.open.mul(0.2).add(0.12)).add(wide.x.mul(0.3)).add(fine.x.mul(0.42)).add(wave.mul(0.62)).sub(gap.oneMinus().mul(1.4).mul(place.open)).mul(u.contrast),
        heat: rings.mul(0.12).add(wave.mul(0.4)),
    }
}

const stream = ({ streaks, visible }) => (place, u) => {
    const wide = streaks(place, 4, 6, 17).toVar()
    const mid = streaks(place, 8, 17, 18, wide.y.mul(0.05)).toVar()
    const fine = streaks(place, 17, 44, 19, mid.y.mul(0.02)).mul(visible(place, 17, 44)).toVar()
    // 0 where the ribbon enters, 1 a whole turn on, the way that the gas falls
    const lag = fract(place.turn.sub(u.armPhase)).toVar()
    const path = max(lag.oneMinus(), 0.0001).pow(1.6).mul(0.63).add(0.31).toVar()
    const width = lag.oneMinus().mul(0.105).add(0.03)
    const off = place.share.sub(path).div(width).toVar()
    const inside = off.mul(off).oneMinus().max(0.0).toVar()
    // Its second image is only a scrap under the disk
    const ribbon = inside.mul(place.direct).mul(smoothstep(0.0, 0.1, lag)).mul(smoothstep(0.8, 0.98, lag).oneMinus()).toVar()
    const [along, over] = [lag.sub(0.83).mul(11.0).toVar(), place.share.sub(0.33).mul(8.0).toVar()]
    const strike = exp(along.mul(along).add(over.mul(over)).negate()).toVar()
    const disk = smoothstep(0.3, 0.56, place.share).oneMinus()
    const calm = place.share.mul(-0.7).add(0.62).add(wide.x.mul(0.2)).add(mid.x.mul(0.22)).add(fine.x.mul(0.24)).sub(disk.oneMinus().mul(0.75))
    const flow = ribbon.sqrt().mul(0.62).add(lag.mul(0.2)).add(mid.x.mul(0.07)).add(fine.x.mul(0.1)).sub(smoothstep(0.0, 0.16, lag).oneMinus().mul(0.9))
    return {
        base: { light: max(calm, select(ribbon.greaterThan(0.0), flow, -2.0)).add(strike.mul(0.6)), heat: place.share.mul(-0.75).add(0.86).add(ribbon.mul(0.2)).add(strike.mul(0.6)) },
        light: float(0.0),
        heat: mid.x.mul(0.08),
    }
}

/* After Deep-Fold's disk */
const swirl = ({ streaks, visible }) => (place, u) => {
    const wide = streaks(place, 3, 2.4, 20).toVar()
    const mid = streaks(place, 8, 7, 21, wide.y.mul(0.12)).toVar()
    const fine = streaks(place, 15, 21, 22, mid.y.mul(0.05)).mul(visible(place, 15, 21)).toVar()
    const knots = min(abs(wide.x.add(mid.x.mul(0.6))), 1.0)
    return {
        light: knots.mul(-1.05).add(0.3).add(mid.y.mul(0.3)).add(fine.x.mul(0.34)).mul(u.contrast),
        heat: knots.mul(-0.35).add(mid.x.mul(0.12)),
    }
}

export const TALL_LOOKS = new Set(['body'])
export const DISK_LOOKS = { body, banks, threads, flares, spiral, ringlets, stream, swirl }
