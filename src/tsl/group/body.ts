import { Group, type Camera, type Mesh, type WebGPURenderer } from 'three/webgpu'
import { Color } from '../../palette'
import { createPaletteController, type PaletteController } from '../../paletteSystem'
import { calm, calmChanges } from '../calm'
import { disposeMeshes, dropTree } from '../dispose'
import { DEFAULT_KNOBS, type LayerTuning, type PlanetKnobs } from '../knobs'
import { DITHER_MODES } from '../lightRig'
import type { RingSpec } from '../ring/spec'
import type { FrameTiming, GroupStars, QuadPoint, StarLive } from '../registry'
import { DRAG_RADIUS } from '../rock/pose'
import type { StarTypeId } from '../settings'
import { levelToStar } from '../deadStar/pose'
import { createStarCore, type Picture, type StarClock, type StarFrame } from '../star/core'
import { CHOICE_KEYS } from '../star/family'
import type { Free } from '../star/kept'
import { fraction, type Place } from '../star/motion'
import { DEGREE } from '../star/pose'
import { tiltOf, type StarScene } from '../star/runtime'
import { SLOTS } from '../star/spec'
import type { Lit } from '../star/uniforms'
import { PLANETS, type PlanetValues } from '../values'
import { starFor } from './cast'
import { NOVA_SECONDS } from './contract'
import { GAS_PASS, STAR_PASSES } from './systems'
import { fedDisk } from './feed'
import { lightOn, rampOf } from './light'
import { createLitSide, type LitSide } from './litSide'
import { diskCells, hostIdOf, ringedCells, ringsOn, type Worn } from './ringHosts'
import { createGroupRings } from './rings'
import { NOVAS, loadStream, streamLook, streamOf } from './looks'
import { createWipes } from './marks'
import { measure, type Measured, type MeasuredStar } from './measure'
import { createNova, type Nova } from './nova'
import { axisOf, ease, isLocked, layoutAt, secondsOf, swellOf, widthsOf, type Vector } from './orbits'
import { createStarView, layer, viewToLevel, type Ready, type StarView, type Veiled } from './star'
import { createStream, type Stream } from './stream'
import type { Body, NovaId, Pose, StreamId, System } from './system'

const TAU = 2 * Math.PI
const NO_RINGS: readonly RingSpec[] = []
const HOME: Place = { phase: 0, spin: 0 }
const STILL = [0, 0] as const
const LEAST_PIXELS = 8
// Draw orders: every glow, and then a slot for each star from back to front
const GLOWS = 10
const SLOT = 100
// Inside a star's slot
const VEILS = 20
const STREAM = 30
const STREAM_ROOT = 40
const PAST_SHELL = 55
const SHELL_VEILS = 60

const SURFACE = SLOTS.indexOf('Surface')
// Heat that a nova's brightest flash adds to its star
const FLASH = 0.6
// 0–1 through a nova, where the shell stands still for reduced motion
const STILL_NOVA = 0.42
// Seconds from one nova to the next, so fast clicks can't strobe
const NOVA_REST = 1.5
// Seconds until a white dwarf bursts by itself, at first and after any nova
const FIRST_NOVA = [60, 180] as const
const NEXT_NOVA = [150, 420] as const
const waitOf = ([low, high]: readonly [number, number]): number => low + (high - low) * Math.random()

/* What a link holds of a star's place */
const shiftOf = ({ phase, spin }: Place): Body['shift'] => {
    const [a, b] = [phase, spin].map((value) => Math.round(value * 1e4) % 1e4 / 1e4) as [number, number]
    return a || b ? { ...(a && { phase: a }), ...(b && { spin: b }) } : undefined
}

interface Member {
    body: Body
    // The standing or painted colors last given to the core, which a hand can paint over
    coat: string
    rings: readonly RingSpec[]
    // The look of the Disk that its view was last built for
    disk: string | null
    readonly core: ReturnType<typeof createStarCore>
    readonly scene: StarScene
    readonly lit: LitSide
    readonly view: StarView
}
interface Gas { readonly look: StreamId, readonly part: Stream }
interface Shell { readonly look: NovaId, readonly part: Nova, readonly members: readonly Member[] }
type MakeScene = (type: StarTypeId, free: Free, lit: Lit) => StarScene

export const createGroup = (type: StarTypeId, makeScene: MakeScene, first: System, free: Free) => {
    const metadata: PlanetValues = PLANETS[type]
    const tuning: LayerTuning = { layers: metadata.layers, setSeed: () => false, set: () => false }
    const pixels = { value: 100 }
    const rotation = { value: 0 }
    const ditherMode = { value: 0 }
    // Stay for the group's life, because export passes go by them
    const roots = STAR_PASSES.map((name) => Object.assign(new Group(), { name }))

    // Depth starts over for each star, so no star's layers sort against another's
    const wipe = createWipes()
    const wipes = roots.map(() => layer(0).add(wipe()))

    const circlets = createGroupRings(free)
    let system = first
    let rings = NO_RINGS
    let knobs = DEFAULT_KNOBS
    let clock: StarClock = { phase: 0, live: true, fresh: true }
    // The screen can't show more art pixels than this
    let most = Infinity
    let members: readonly Member[] = []
    const gasRoot = Object.assign(new Group(), { name: GAS_PASS, renderOrder: roots.length })
    const shells = new Group()
    // What the system asks for. The old look stays up until every shader of the next is built.
    let gas: StreamId | null = null
    let stream: Gas | null = null
    let nextStream: Gas | null = null
    let wanted: NovaId | null = null
    let nova: Shell | null = null
    let nextNova: Shell | null = null
    // Seconds into a nova, and since the last one began
    let burst: number | null = null
    let rested = Infinity
    // A press that waits for shaders, or for the last nova's rest
    let asked = false
    let untilNova = waitOf(FIRST_NOVA)
    // Apart from a press, because reduced motion stops only this one
    let due = false
    let saved: { readonly of: System, readonly key: string, readonly system: System } | null = null
    // Redraws a group whose orbit stands still
    let stirred = 0
    let held: string | null = null
    let turned: Pose | null = null
    const palettes = new WeakMap<Member, { readonly controller: PaletteController, standing: string }>()

    const pose = (): Pose => ({ tilt: tiltOf(rotation.value), tip: knobs.tip, pivot: -knobs.pivot })
    const fitted = (): number => Math.min(pixels.value, Math.max(LEAST_PIXELS, Math.floor(most)))
    const pictureOf = ({ core }: Member) => core.picture(clock, { dither: DITHER_MODES[ditherMode.value]!, tilt: 0 })
    const novaAge = (): number | null => burst === null ? null : Math.min(1, burst / NOVA_SECONDS)
    /* The picture of a star, with the disk that a stream feeds, or else the one it wears */
    const withDisk = (picture: Picture, i: number, { stars, spill, rim }: Measured, worn: readonly Worn[], { tilt, tip }: Pose, phase: number): Picture => spill?.receiver !== i ? !worn.length ? picture
        : { ...picture, disk: circlets.diskOf(worn, system.bodies[i]!.id, picture.star) } : { ...picture, disk: { shape: fedDisk(stars[i]!.star, system.bodies[i]!.type, rim, spill.flow), turned: tilt * DEGREE, pitch: tip * DEGREE, spin: 1, phase } }
    const posed = (i: number, { star, locked, yields }: MeasuredStar, orbit: Pose, bearing: number, seconds?: number, warmth?: number): StarFrame => {
        // Along the shorter arc
        const lean = (from: number, to: number): number => from + (to - from - 360 * Math.round((to - from) / 360)) * yields
        const hand = system.bodies[i]!.id === held ? turned : null
        return {
            dither: DITHER_MODES[ditherMode.value]!, tilt: lean(hand?.tilt ?? star.tilt, orbit.tilt), tip: lean(hand?.tip ?? star.tip, orbit.tip), ...(locked && { held: bearing / TAU }), seconds, warmth,
            ...(hand && { turn: -hand.pivot - star.pivot }),
        }
    }
    const join = (body: Body, root: Group): Member => {
        const lit = createLitSide()
        const scene = makeScene(body.type, free, lit.lit)
        const view = createStarView(body.type, scene, STAR_PASSES.length - 1, free)
        root.add(view.root)
        return { body, coat: '', rings: NO_RINGS, disk: null, scene, lit, view, core: createStarCore(body.type, body.seed) }
    }
    const dropGas = (old: Gas | null): null => { if (old) dropTree(old.part.root, free); return null }
    const dropShell = (old: Shell | null): null => { if (old) dropTree(old.part.root, free, (meshes) => { disposeMeshes(meshes); old.part.release() }); return null }
    const stopNova = (): void => { burst = null; nova?.part.rest() }
    const endNova = (): void => { asked = due = false; untilNova = waitOf(FIRST_NOVA); stopNova() }
    const wearGas = (look: StreamId): void => {
        const loaded = streamLook(look)
        if (!loaded) {
            void loadStream(look).then(() => { if (gas === look && stream?.look !== look && !nextStream) wearGas(look) }, () => {})
            return
        }
        const part = createStream(loaded)
        for (const mesh of part.meshes) mesh.visible = false
        gasRoot.add(part.root)
        nextStream = { look, part }
        stirred += 1
    }
    const wearNova = (look: NovaId): void => {
        // If the look never loads, a click flares the star instead
        void NOVAS[look]().then(({ default: loaded }) => {
            if (wanted !== look || nova?.look === look || nextNova) return
            const { spill, burster } = measure(system, pixels.value)
            const part = createNova(loaded, members.map(({ view: { u }, lit }) => ({ u, lit })), burster!, spill!.donor)
            part.rest()
            shells.add(part.root)
            nextNova = { look, part, members }
            stirred += 1
        }, () => {
            if (wanted !== look) return
            wanted = null
            asked = due = false
        })
    }
    const syncGas = (old: System): void => {
        gas = streamOf(system)
        if (nextStream?.look !== gas) nextStream = dropGas(nextStream)
        if (!gas) stream = dropGas(stream)
        else if (stream?.look !== gas && !nextStream) wearGas(gas)

        const { spill, burster } = measure(system, pixels.value)
        if (!wanted) untilNova = waitOf(FIRST_NOVA)
        wanted = burster === null ? null : system.novaLook ?? 'blast'
        const fits = ({ part, members: mine }: Shell): boolean => part.burster === burster && part.donor === spill!.donor && mine.length === members.length && mine.every((member, i) => member === members[i])
        const reseeded = ({ part }: Shell): boolean => [part.burster, part.donor].some((i) => old.bodies.find(({ id }) => id === system.bodies[i]!.id)?.seed !== system.bodies[i]!.seed)
        if (nova && (!fits(nova) || reseeded(nova))) endNova()
        // One that runs keeps its look until the next is built
        if (nova && (!fits(nova) || (burst === null && nova.look !== wanted))) nova = dropShell(nova)
        if (nextNova && (!fits(nextNova) || nextNova.look !== wanted)) nextNova = dropShell(nextNova)
        if (!wanted) asked = due = false
        else if (nova?.look !== wanted && !nextNova) wearNova(wanted)
    }
    const dressed = (member: Member, body: Body, seconds: number, at: StarClock): void => {
        const { core, scene } = member
        const { standing, tip, pivot, colors: resting } = starFor(body)
        const reseeded = body.seed !== core.seed()
        if (reseeded) {
            core.reseed(body.seed)
            scene.reset()
        }
        if (at.fresh) core.setPlace(body.shift)
        core.setLoop(seconds, at)
        core.setKnobs({ ...DEFAULT_KNOBS, [CHOICE_KEYS[body.type]]: body.choice, scale: standing.scale, detail: standing.detail, cover: body.hand?.cover ?? null, tip, pivot: -pivot, ...(member.rings.length && { rings: member.rings }) }, at)
        const colors = body.colors ?? resting
        const coat = colors.join()
        if (reseeded || coat !== member.coat) core.repaint(colors)
        member.coat = coat
        member.body = body
    }
    /* Turns that its partner gives each star on screen, by body ID; null for a star that turns freely */
    const locksAt = (orbit: Pose): ReadonlyMap<string, number | null> => {
        const { bearings } = layoutAt(system, orbit, fraction(clock.phase))
        return new Map(system.bodies.map(({ id }, i) => [id, isLocked(system, i) ? bearings[i]! / TAU : null]))
    }
    const wear = (member: Member, picture: Picture): void => {
        member.disk = picture.disk?.shape.look ?? null
        member.view.wear(picture)
    }
    const setSystem = (next: System, orbit: Pose): void => {
        const [before, last] = [locksAt(orbit), system]
        system = next
        circlets.pace(system, rings, pixels.value, clock)
        const after = locksAt(pose())
        const seconds = secondsOf(system)
        const old = members
        const kept = new Set<Member>()
        members = system.bodies.map((body, i) => {
            const known = old.find((member) => member.body.id === body.id && member.body.type === body.type)
            const same = known?.body.seed === body.seed
            const member = known ?? join(body, roots[i]!)
            const at = same ? clock : { ...clock, fresh: true }
            kept.add(member)
            roots[i]!.add(member.view.root)
            const mine = rings.filter((ring) => hostIdOf(ring, system) === body.id)
            const unmoved = mine.length === member.rings.length && mine.every((ring, n) => ring === member.rings[n])
            if (!unmoved) member.rings = mine
            if (known?.body === body && unmoved) member.core.setLoop(seconds, clock)
            else dressed(member, body, seconds, at)
            member.core.setLock(before.get(body.id) ?? null, after.get(body.id) ?? null, at)
            return member
        })
        const measured = measure(system, pixels.value)
        const worn = ringsOn(system, rings, pixels.value)
        members.forEach((member, i) => { wear(member, withDisk(pictureOf(member), i, measured, worn, pose(), 0)) })
        syncGas(last)
        for (const { view } of old.filter((member) => !kept.has(member))) dropTree(view.root, free)
    }
    setSystem(first, pose())

    let spots: readonly (readonly [number, number])[] = []
    // A star's square grows while a clicked eruption runs; the stage's frame always has room for one
    let drawn: readonly MeasuredStar[] = []
    let drawnAcross = 1
    /* Builds no shader; places and shows what the picture at `across` Pixels needs, and leaves out extras that aren't `ready` */
    const arrange = (across: number, timing?: FrameTiming, ready: Ready = () => true): void => {
        const measured = measure(system, across)
        const { seconds, cells: whole, spill, burster } = measured
        const worn = ringsOn(system, rings, across)
        const stars = drawn = measured.stars.map((quiet, i) => {
            const star = members[i]!.scene.erupting() ? measure(system, across, true).stars[i]! : quiet
            const cells = worn.length ? diskCells(worn, system.bodies[i]!.id) : 0
            return cells > star.cells ? { ...star, cells } : star
        })
        drawnAcross = across
        const { phase, live } = clock
        const at = live || phase < 0 || phase > 1 ? fraction(phase) : phase
        const orbit = pose()
        const layout = layoutAt(system, orbit, at)
        const { places, tides, bearings } = layout
        const axis = axisOf(orbit)
        spots = places.map(({ x, y }) => [Math.round(x * across), Math.round(y * across)] as const)
        const indexes = stars.map((_, i) => i)
        const byDepth = [...indexes].sort((a, b) => places[a]!.z - places[b]!.z || a - b)
        const byWidth = [...indexes].sort((a, b) => stars[b]!.width - stars[a]!.width || a - b)
        const slotOf = (i: number): number => SLOT * (1 + byDepth.indexOf(i))

        if (nextStream?.part.meshes.every(ready)) {
            dropGas(stream)
            ;[stream, nextStream] = [nextStream, null]
        }
        if (nextNova?.part.meshes.every(ready)) {
            dropShell(nova)
            ;[nova, nextNova] = [nextNova, null]
        }
        if (due && calm()) [due, untilNova] = [false, waitOf(NEXT_NOVA)]
        if ((asked || due) && nova?.look === wanted && nova?.part.meshes.every(ready) && rested >= NOVA_REST) {
            stopNova()
            ;[asked, due, rested, burst, untilNova] = [false, false, 0, calm() ? STILL_NOVA * NOVA_SECONDS : 0, waitOf(NEXT_NOVA)]
        }
        const age = live ? novaAge() : null
        const shell = age === null || !nova ? 0 : nova.part.shellAt(age, stars, across)
        const flash = age === null || !nova ? 0 : nova.part.look.flash(age)
        const dither = ditherMode.value
        const pictures: Picture[] = []
        const tilts = members.map(({ core, view, lit }, i): number => {
            const { cells } = stars[i]!
            core.pixels.value = stars[i]!.pixels
            const picture = withDisk(core.picture(clock, posed(i, stars[i]!, orbit, bearings[i]!, timing?.loopSeconds ?? seconds, i === burster ? flash * FLASH : 0)), i, measured, worn, orbit, at)
            pictures.push(picture)
            // Whether a Disk has room follows the Pixels too
            if ((picture.disk?.shape.look ?? null) !== members[i]!.disk) wear(members[i]!, picture)
            const { tilt } = picture.star
            view.prepare(picture, cells, tides[i]!, axis, ready)

            const { from, power } = lightOn(stars, layout, i)
            const [a, b] = [places[i]!, places[from]!]
            const away = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
            const toward: Vector = [(b.x - a.x) / away, (b.y - a.y) / away, (b.z - a.z) / away]
            lit.u.power.value = power
            lit.u.toward.value.set(...levelToStar({ tilt: 0, tip: view.u.tip.value, turn: view.u.turn.value }, viewToLevel(tilt, toward)))
            lit.paint(core.colors(), rampOf(system.bodies[i]!.type), members[from]!.core.colors()[SURFACE]!)

            // The widest glow lies lowest, or it would hide a small star's
            view.order(slotOf(i), GLOWS + byWidth.indexOf(i))
            view.root.scale.setScalar(cells / across)
            view.root.position.set(spots[i]![0] / across, -spots[i]![1] / across, 0)
            roots[i]!.renderOrder = byDepth.indexOf(i)
            return tilt
        })

        const veiledBy = indexes.map((): number[] => [])
        const veils = indexes.map((i) => {
            const mine = stars[i]!
            return indexes.filter((j) => j !== i).map((j): Veiled | null => {
                const other = stars[j]!
                const [a, b] = [places[i]!, places[j]!]
                const amount = ease(0, 0.9, (a.z - b.z) / ((mine.width + other.width) / 2))
                if (amount <= 0 || Math.hypot(a.x - b.x, a.y - b.y) * across >= (mine.cells + other.cells) / 2) return null
                veiledBy[j]!.push(i)
                return { amount, order: slotOf(j) + VEILS + byDepth.indexOf(i) }
            })
        })
        const meets = (i: number): boolean => shell > 0 && Math.max(Math.abs(spots[i]![0] - spots[burster!]![0]), Math.abs(spots[i]![1] - spots[burster!]![1])) < stars[i]!.cells / 2 + shell
        const rear = byDepth[0]!
        // Every glow leaves the same mark, so a veil in the rearmost slot would cover a third star's glow too
        const crowded = veiledBy[rear]!.some((i) => indexes.some((k) => k !== i && k !== rear && Math.hypot(places[i]!.x - places[k]!.x, places[i]!.y - places[k]!.y) * across < (stars[i]!.cells + stars[k]!.cells) / 2))
        members.forEach(({ view }, i) => {
            const veil = burster === null || i === burster ? null : veils[i]![burster - Number(burster > i)]!
            // A slot without a wipe keeps its star's marks
            view.cover(veils[i]!, veiledBy[i]!.length && (i !== rear || crowded) ? slotOf(i) + 0.5 : null, veil && meets(i) ? { amount: veil.amount, order: slotOf(burster!) + SHELL_VEILS + byDepth.indexOf(i) } : null, ready)
        })
        wipes.forEach((wiped, n) => {
            const i = byDepth[n]
            wiped.visible = i !== undefined && (n > 0 || crowded)
            if (i === undefined) return
            wiped.renderOrder = slotOf(i)
            // Covers only what tests depth in this slot
            const boxes = [...veiledBy[i]!, i].map((j) => [...spots[j]!, j === i && spill?.donor === i ? Math.max(stars[j]!.cells, (stars[j]!.length + 1) * stars[j]!.ball) / 2 : stars[j]!.cells / 2] as const)
            const [left, right] = [Math.min(...boxes.map(([x, , r]) => x - r)), Math.max(...boxes.map(([x, , r]) => x + r))]
            const [top, bottom] = [Math.min(...boxes.map(([, y, r]) => y - r)), Math.max(...boxes.map(([, y, r]) => y + r))]
            wiped.scale.set((right - left) / across, (bottom - top) / across, 1)
            wiped.position.set((left + right) / 2 / across, -(top + bottom) / 2 / across, 0)
        })

        // First, because it makes the copies of the gas and the shell that the next two fill
        circlets.arrange({
            system, rings, stars, layout, orbit, spots, across, cells: whole, whole: worn.length ? ringedCells(system, rings, across) : whole, dither: DITHER_MODES[dither]!,
            wearers: members.map(({ view, core }) => ({ u: view.u, colors: core.colors })), poses: pictures.map(({ star }) => star), disks: pictures.map(({ disk }) => disk),
            gas: stream && spill && { part: stream.part, donor: spill.donor, receiver: spill.receiver }, shell: nova && { part: nova.part, bursts: age !== null },
        }, ready)
        const salt = system.bodies[0]!.seed % 4000
        if (stream && spill) {
            const { donor, receiver } = spill
            const [d, r] = [members[donor]!.view.u, members[receiver]!.view.u]
            stream.part.root.scale.setScalar(whole / across)
            stream.part.root.position.set(spots[receiver]![0] / across, -spots[receiver]![1] / across, 0)
            stream.part.dress({
                spill, stars, layout, orbit, steady: system.stream !== null, seconds, across, cells: whole, phase: at, salt, dither,
                drawn: d.pixels.value, donor: d.colors, receiver: r.colors,
                // A nova sweeps the gas out ahead of its shell, and then it falls back in
                shell, swept: shell && shell * (1 - ease(0.55, 0.95, age!)),
                fallAt: slotOf(receiver) + STREAM, rootAt: slotOf(donor) + STREAM_ROOT,
                beyondAt: places[receiver]!.z < places[donor]!.z ? slotOf(receiver) + PAST_SHELL : slotOf(donor) + STREAM_ROOT + 5,
            }, ready)
        }
        if (nova) {
            if (age === null) nova.part.rest()
            else nova.part.dress(age, { stars, layout, orbit, spots, byDepth, slotOf, tilts, across, cells: whole, phase: at, salt, dither }, meets, ready)
        }
    }

    const indexOf = (id: string): number => system.bodies.findIndex((body) => body.id === id)
    /* Where the last picture has a star, in widths from its middle */
    const drawnAt = (i: number): readonly [number, number] => [spots[i]![0] / drawnAcross, spots[i]![1] / drawnAcross]
    const past = (at: QuadPoint, i: number): number => { const [x, y] = drawnAt(i); return Math.hypot(at.x - 0.5 - x, at.y - 0.5 - y) }
    /* The stars under a place, front to back */
    const under = (at: QuadPoint): readonly number[] => {
        const { places } = layoutAt(system, pose(), fraction(clock.phase))
        return drawn.map((_, i) => i).sort((a, b) => places[b]!.z - places[a]!.z)
            .filter((i) => past(at, i) <= Math.max(drawn[i]!.width, drawn[i]!.ball / drawnAcross) / 2 * drawn[i]!.length * swellOf(system.bodies[i]!))
    }
    /* Without a place, a nova where the star can have one, or else a flare on it */
    const erupt = (at: QuadPoint | null, id = system.bodies[0]!.id): void => {
        if (!drawn.length) arrange(fitted())
        if (!at && wanted && measure(system, pixels.value).burster === indexOf(id)) {
            // A shell that stands still for reduced motion goes away at a second press
            if (calm() && burst !== null) endNova()
            else asked = true
            stirred += 1
            return
        }
        const orbit = pose()
        const { bearings } = layoutAt(system, orbit, fraction(clock.phase))
        ;(at ? under(at) : [Math.max(0, indexOf(id))]).some((i) => {
            const [{ core, scene }, star, [x, y]] = [members[i]!, drawn[i]!, drawnAt(i)]
            const across = star.pixels / drawnAcross
            core.pixels.value = star.pixels
            return scene.erupt(at && { x: (at.x - 0.5 - x) / across + 0.5, y: (at.y - 0.5 - y) / across + 0.5 }, core.picture(clock, posed(i, star, orbit, bearings[i]!)))
        })
    }

    const handedWidth = (): number => held === null ? 1 : widthsOf(system)[indexOf(held)] ?? 1
    const stars: GroupStars = {
        at: (point, slack) => {
            const gaps = drawn.map(({ width }, i) => past(point, i) - width / 2)
            const [front] = under(point)
            const near = gaps.indexOf(Math.min(...gaps))
            return system.bodies[front ?? (gaps[near]! <= slack ? near : -1)]?.id ?? null
        },
        palette: (id) => {
            const i = indexOf(id)
            const member = members[i]
            if (i < 1 || !member) return null
            const { core, body } = member
            const { colors: standing } = starFor(body)
            const known = palettes.get(member)
            const painted = core.colors().map((hex) => Color.fromHex(hex))
            const controller = known?.controller ?? createPaletteController(PLANETS[body.type].name, body.seed, [painted.map((_, slot) => ({
                read: () => Color.fromHex(core.colors()[slot]!),
                write: (color: Color): void => { core.paint(slot, color.toHex()); stirred += 1 },
            }))], () => starFor(member.body).colors.map((hex) => Color.fromHex(hex)))
            if (known?.standing !== standing.join()) {
                if (known) controller.rebase(standing.map((hex) => Color.fromHex(hex)))
                // A new controller and a rebase both wear the standing colors, so the paint goes back on
                controller.setColors(painted)
                palettes.set(member, { controller, standing: standing.join() })
            }
            return controller
        },
        turns: (id) => { const i = Math.max(0, indexOf(id)); return isLocked(system, i) ? null : members[i]!.core.loop(false).turns },
        pose: (id) => {
            const i = Math.max(0, indexOf(id))
            const measured = measure(system, pixels.value).stars[i]!
            const { tilt, tip = 0 } = posed(i, measured, pose(), 0)
            return { tilt, tip, yields: measured.yields }
        },
        hold: (id) => { [held, turned] = [id, null] },
        turn: (next) => { turned = next; stirred += 1 },
        spot: (id) => {
            const i = indexOf(id)
            if (!drawn[i]) return null
            const [x, y] = drawnAt(i)
            return { x, y, radius: drawn[i].width / 2 * drawn[i].length }
        },
    }

    const star: StarLive = {
        size: handedWidth,
        place: () => HOME,
        ringClock: () => [0, 0],
        setRingClock: () => {},
        erupt,
        advance: (seconds, pace) => {
            for (const { body, scene } of members) scene.advance(seconds, held === null || held === body.id ? pace : STILL)
            rested += seconds
            if (burst !== null && !calm()) burst += seconds
            if (wanted && !calm()) {
                untilNova -= seconds
                if (untilNova <= 0) due = true
            }
            if (asked || due || (burst !== null && !calm())) stirred += 1
            if (burst !== null && burst >= NOVA_SECONDS) stopNova()
        },
        frameCells: (across = pixels.value) => rings.length ? ringedCells(system, rings, across, true) : measure(system, across, true).cells,
        buddy: () => null,
        stars,
        saved: () => {
            const shifts = members.map(({ core }) => shiftOf(core.place()))
            const key = JSON.stringify(shifts)
            // The same object while it can be, because the measures go by identity
            if (saved?.of !== system || saved.key !== key) {
                const bodies = system.bodies.map(({ shift: _, ...body }, i): Body => ({ ...body, ...(shifts[i] && { shift: shifts[i] }) }))
                saved = { of: system, key, system: system.bodies.every(({ shift }, i) => JSON.stringify(shift) === JSON.stringify(shifts[i])) ? system : { ...system, bodies } }
            }
            return saved.system
        },
        savedRings: () => rings.length ? circlets.saved(system, rings, pixels.value) : rings,
        showRings: circlets.isolate,
        fit: (room) => {
            most = room
            return fitted()
        },
        arrange: (ready) => { arrange(fitted(), undefined, ready) },
        hidden: () => {
            const [flows, blasts] = [[nextStream, stream], [nextNova, nova]].map((all) => all.flatMap((each) => each?.part.meshes ?? [])) as [Mesh[], Mesh[]]
            const stars = members.flatMap(({ view }) => view.hidden(wanted !== null))
            blasts.push(...circlets.hidden())
            return (asked ? [...blasts, ...flows, ...stars] : [...flows, ...stars, ...blasts]).filter(({ visible }) => !visible)
        },
    }

    return {
        uniforms: { pixels, rotation, ditherMode, tuning },
        ringless: true,
        palette: members[0]!.core.colors().map((_, slot) => ({
            read: () => Color.fromHex(members[0]!.core.colors()[slot]!),
            write: (color: Color): void => { members[0]!.core.paint(slot, color.toHex()) },
        })),
        // The runtime counts a type's layers, and a group has stars instead
        buildLayers: () => metadata.layers.map(() => new Group()),
        extras: [...roots, gasRoot, shells, ...wipes, circlets.root],
        rings: circlets,
        paletteForSeed: (): Color[] => starFor(system.bodies[0]!).colors.map((hex) => Color.fromHex(hex)),
        onKnobs: (next: PlanetKnobs): void => {
            if (!next.group) throw new Error('A group needs its stars, and a lone star needs a new runtime.')
            const orbit = pose()
            knobs = next
            const moved = (next.rings ?? NO_RINGS) !== rings
            rings = next.rings ?? NO_RINGS
            if (next.group !== system || moved) setSystem(next.group, orbit)
        },
        prepareFrame: (renderer: WebGPURenderer, camera: Camera, side: number, timing?: FrameTiming, onStage?: boolean, windowCells?: number): void => {
            // The stage arranges before it looks for unbuilt shaders
            if (!onStage) arrange(pixels.value, timing)
            circlets.prepare(renderer, camera, side, onStage === true, windowCells)
            if (!onStage || windowCells === undefined) return
            const crop = (cells: number, at: number): number => Math.round((cells - windowCells - 2 * at) * (side / windowCells) / 2)
            members.forEach(({ view: { u } }, i) => { u.ditherCropOffset.value.set(crop(drawn[i]!.cells, spots[i]![0]), crop(drawn[i]!.cells, spots[i]![1])) })
        },
        phasePerTurn: () => 360,
        phasePerQuad: () => -360 / (TAU * DRAG_RADIUS * handedWidth()),
        // Reduced motion holds the orbit
        phasePerSecond: () => calm() ? 0 : 1 / secondsOf(system),
        spinsRigid: true,
        revision: () => calmChanges() + stirred,
        star,
        reseed: (): void => {
            for (const { body, core, scene } of members) {
                core.reseed(core.seed())
                core.setPlace(body.shift)
                scene.reset()
            }
            endNova()
            clock = { ...clock, fresh: true }
            circlets.pace(system, rings, pixels.value, clock)
        },
        // A look that is still loading then changes nothing
        close: (): void => { gas = wanted = null },
        dispose: (): void => {
            for (const shell of [nova, nextNova]) shell?.part.release()
            circlets.dispose()
        },
        updateTime: (_: unknown, time: number): void => { clock = { phase: time, live: true, fresh: false } },
        setCustomTime: (_: unknown, time: number): void => { clock = { ...clock, phase: time, live: false } },
    }
}
