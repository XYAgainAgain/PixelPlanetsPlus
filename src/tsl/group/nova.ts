import { AlwaysDepth, Group, type Mesh } from 'three/webgpu'
import { createRng } from '../../rng'
import type { UV4 } from '../common'
import { levelToStar } from '../deadStar/pose'
import { DEGREE } from '../star/pose'
import type { StarShared } from '../star/uniforms'
import { NOVA_SECONDS, type NovaLook } from './contract'
import { createSheath } from './impact'
import type { LitSide } from './litSide'
import { SHELL, atDepth, materialOf, type Stand } from './marks'
import { NOVA_ROOM, type MeasuredStar } from './measure'
import { createNovaView } from './novaView'
import { axisOf, ease, planeToView, type Layout, type Vector } from './orbits'
import { layer, viewToLevel, type Ready } from './star'
import { copyPalette, createPalette } from './stream'
import type { Pose } from './system'

const TAU = 2 * Math.PI
// Radii a second that the blast runs over a star it hits
const SWEEPS = 1.7
// Draw orders: behind every star, and then inside a star's slot
const BEHIND = 60
const FRONT = 50
const LATE = 90
const SHEATH = 94

interface NovaStar { readonly u: Pick<StarShared, 'colors' | 'tip' | 'turn'>, readonly lit: LitSide }
interface Burst {
    readonly stars: readonly MeasuredStar[]
    readonly layout: Layout
    readonly orbit: Pose
    readonly spots: readonly (readonly [number, number])[]
    // Star indexes from back to front
    readonly byDepth: readonly number[]
    readonly slotOf: (i: number) => number
    // Each star's drawn Tilt, in degrees
    readonly tilts: readonly number[]
    readonly across: number
    readonly cells: number
    readonly phase: number
    readonly salt: number
    readonly dither: number
}

/* The shell that `burster` throws off, and what it does to the stars in its way */
export const createNova = (look: NovaLook, members: readonly NovaStar[], burster: number, donor: number) => {
    const palette = createPalette()
    const view = createNovaView(look, members[burster]!.u.colors, palette, members.length - 1)
    Object.assign(materialOf(view.front), { depthTest: true, depthWrite: true, depthFunc: AlwaysDepth })
    atDepth(materialOf(view.front), SHELL)
    const front = layer(0).add(view.front)
    const late = view.late.map(({ mesh }) => layer(0).add(mesh))
    const shellRoot = new Group().add(layer(BEHIND).add(view.behind), front, ...late)
    const sheaths = members.map(({ u, lit }, i) => {
        if (i === burster) return null
        const sheath = createSheath(lit.impact, u.colors as readonly UV4[], members[burster]!.u.colors)
        const [far, near] = [layer(0).add(sheath.far), layer(0).add(sheath.near)]
        return { ...sheath, farAt: far, nearAt: near, root: new Group().add(far, near) }
    })
    const root = new Group().add(shellRoot, ...sheaths.flatMap((each) => each ? [each.root] : []))
    const meshes: Mesh[] = []
    root.traverse((object) => { if ((object as Mesh).isMesh) meshes.push(object as Mesh) })
    // The age at which the blast hit each star. On a stretched orbit the star moves on, so its distance can't tell.
    const hits = new Map<number, number>()

    const roomOf = (across: number): number => Math.min(look.reach, NOVA_ROOM) * across
    /* The age at which the shell comes `far` from its star, or null before that; lengths in shares of the room */
    const contactAge = (age: number, far: number, star: number): number | null => {
        if (look.shell(age, star) <= far) return null
        let [early, end] = [0, age]
        for (let i = 0; i < 16; i += 1) {
            const middle = (early + end) / 2
            if (look.shell(middle, star) > far) end = middle
            else early = middle
        }
        return end
    }
    let twins: readonly Mesh[] | null = null
    const calm = (): void => { for (const { lit } of members) lit.impact.power.value = 0 }

    return {
        look, burster, donor, root, meshes,
        /* The shell's depth, for rings. Their parent has to move as `shellRoot` does. */
        stand: (at: Stand): readonly Mesh[] => twins ??= view.stand(at),
        /* The shell's radius in art pixels */
        shellAt: (age: number, stars: readonly MeasuredStar[], across: number): number => roomOf(across) * look.shell(age, stars[burster]!.ball / 2 / roomOf(across)) + 2,
        rest: (): void => {
            hits.clear()
            root.visible = false
            for (const mesh of meshes) mesh.visible = false
            calm()
        },
        /* `age` is 0–1 */
        dress: (age: number, { stars, layout, orbit, spots, byDepth, slotOf, tilts, across, cells, phase, salt, dither }: Burst, meets: (i: number) => boolean, ready: Ready): void => {
            root.visible = true
            const room = roomOf(across)
            const axis = axisOf(orbit)
            const place = (group: Group, i: number): void => {
                group.scale.setScalar(cells / across)
                group.position.set(spots[i]![0] / across, -spots[i]![1] / across, 0)
            }
            sheaths.forEach((sheath, i) => {
                if (!sheath) return
                const one = stars[i]!
                const { u, lit: { impact } } = members[i]!
                const [a, b] = [layout.places[i]!, layout.places[burster]!]
                const way: Vector = [b.x - a.x, b.y - a.y, b.z - a.z]
                const [apart, ball] = [Math.hypot(...way), one.ball / 2]
                const toward = way.map((value) => value / apart) as unknown as Vector
                const tall = layout.tides[i]!.length
                const gap = apart * across / ball - tall
                const hit = hits.get(i) ?? contactAge(age, gap * ball / room, stars[burster]!.ball / 2 / room)
                if (hit !== null) hits.set(i, hit)
                const since = hit === null ? 0 : (age - hit) * NOVA_SECONDS
                impact.away.value = gap + tall
                impact.tall.value = tall
                impact.wave.value = gap + since * SWEEPS
                impact.power.value = ease(0, 0.15, since) * (1 - ease(1.6, 4.2, since))
                impact.salt.value = one.star.seed % 4000
                impact.from.value.set(...levelToStar({ tilt: 0, tip: u.tip.value, turn: u.turn.value }, viewToLevel(tilts[i]!, toward)))
                for (const mesh of [sheath.far, sheath.near]) mesh.visible = impact.power.value > 0 && ready(mesh)
                place(sheath.root, i)
                const along: Vector = [axis[1] * toward[2] - axis[2] * toward[1], axis[2] * toward[0] - axis[0] * toward[2], axis[0] * toward[1] - axis[1] * toward[0]]
                // No blast is even, so its bow stands off the straight way, to the side where it is strongest
                const skew = createRng(one.star.seed + 71)
                const [turn, much] = [skew.next() * TAU, 0.45 + 0.35 * skew.next()]
                sheath.lop.value.set(Math.cos(turn) * much, Math.sin(turn) * much)
                sheath.side.value.set(...along)
                sheath.pole.value.set(...axis)
                sheath.toward.value.set(...toward).addScaledVector(sheath.side.value, 0.3 * sheath.lop.value.x).addScaledVector(sheath.pole.value, 0.3 * sheath.lop.value.y).normalize()
                sheath.frame.value = cells
                sheath.ball.value = ball
                sheath.age.value = age
                sheath.apex.value = tall + 0.1
                sheath.ditherMode.value = dither
                sheath.farAt.renderOrder = slotOf(i) + 0.7
                sheath.nearAt.renderOrder = slotOf(i) + SHEATH
            })

            copyPalette(palette, members[donor]!.u.colors as readonly UV4[])
            for (const mesh of [view.behind, view.front]) mesh.visible = ready(mesh)
            front.renderOrder = slotOf(burster) + FRONT
            const here = layout.places[burster]!
            const others = byDepth.filter((j) => j !== burster)
            const nearer = (j: number): boolean => byDepth.indexOf(j) > byDepth.indexOf(burster)
            const off = (j: number): readonly [number, number] => [(spots[j]![0] - spots[burster]![0]) / room, (spots[j]![1] - spots[burster]![1]) / room]
            view.others.forEach((other, n) => {
                const j = others[n]
                const before = view.drawn[n]!.value
                if (j === undefined) { other.value.set(0, 0, 0, 0); before.copy(other.value); return }
                other.value.set(...off(j), (layout.places[j]!.z - here.z) * across / room, stars[j]!.ball / 2 / room)
                before.copy(other.value)
                // A stretched star is narrower than its mean radius at the sides
                before.w = nearer(j) ? 0 : other.value.w * 0.9
            })
            view.late.forEach(({ front: near, over, mesh }, n) => {
                const j = others.filter((each) => nearer(each) === near)[n % (members.length - 1)]
                mesh.visible = j !== undefined && meets(j) && ready(mesh)
                if (j === undefined) return
                late[n]!.renderOrder = slotOf(j) + LATE
                over.set(...off(j), stars[j]!.cells / 2 / room)
            })
            const angle = orbit.pivot * DEGREE
            const [c, s] = [Math.cos(angle), Math.sin(angle)]
            for (const [n, way] of [planeToView(orbit, [c, s]), planeToView(orbit, [-s, c]), axis].entries()) view.u.turn[n]!.value.set(...way)
            view.u.tilt.value = orbit.tilt / 360
            view.u.age.value = age
            view.u.phase.value = phase
            view.u.salt.value = salt
            view.u.pixels.value = room
            view.u.star.value = stars[burster]!.ball / 2 / room
            view.frame.value = cells
            view.ditherMode.value = dither
            place(shellRoot, burster)
        },
        release: (): void => { look.release?.(view.u) },
    }
}
export type Nova = ReturnType<typeof createNova>
