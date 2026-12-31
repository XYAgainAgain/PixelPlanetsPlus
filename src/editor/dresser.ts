import type { Color } from '../palette'
import { parseHex } from '../ui/color'
import { takeOffStar, wearStar, type StarWear } from '../ui/slider'

/* Puts a type's drawings on its sliders, in its colors, for as long as `shown` holds. They load on the first show. */
export const createDresser = (what: string, load: () => Promise<StarWear['knobs']>, colorsOf: () => readonly Color[]) => {
    let knobs: StarWear['knobs'] | undefined
    let loading = false
    let shown = false
    let worn = ''
    const refresh = (): void => {
        if (!shown || !knobs) return
        const colors = colorsOf().map((color) => color.toHex())
        if (worn === colors.join()) return
        worn = colors.join()
        wearStar({ colors: colors.map((color) => parseHex(color)!), knobs })
    }
    const show = (next: boolean): void => {
        shown = next
        if (!shown) {
            takeOffStar(knobs)
            worn = ''
        } else if (knobs) refresh()
        else if (!loading) {
            loading = true
            void load().then((loaded) => {
                knobs = loaded
                refresh()
            }, (error: unknown) => {
                loading = false
                console.error(`The ${what}'s slider knobs did not load.`, error)
            })
        }
    }
    return { show, refresh }
}
