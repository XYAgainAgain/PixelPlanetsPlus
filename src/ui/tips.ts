/* By data-tip key. While a star is up, "planet" reads as "star". */
export const TIPS: Readonly<Record<string, string>> = {
    // World Tab: Body
    celestialBody: "Pick a world, a star, or something weirder! Deep-Fold's originals: Archipelago World is Islands, Temperate World is Terran Wet, Desert World is Terran Dry, and Legacy Star is Standard Star.",
    background: "What's behind your planet. Exports can use a different one.",
    seed: "The number this world grew from. Same seed, same planet, every time.",
    reroll: "Roll a brand-new seed. If you love this one, copy its number first!",

    // World Tab: Star
    'star-preset': "Real & invented stars! These set the seed, the pose, the colors, and every slider. Edit to taste.",
    'star-kind': "What sort of star it is. Reroll keeps what you picked, and Seeded lets RNG decide.",
    'star-kelvin': "From coolest to hottest per star type. The colors and every untouched slider follow it.",
    'star-luminosity': "Dwarf to supergiant and everything in between!",
    'star-color': "Colors a star of this temperature could have, or ones no star does. Edit individually via the Palette card.",
    'star-true-color': "What a human eye would see in space, with dim stars brightened. DON'T LOOK DIRECTLY AT STARS!",
    'star-buddy': "Puts something you know next to the star, true to scale. A switch in the Export tab puts it in your pictures too.",
    'star-buddy-pick': "Best Fit picks whatever reads best beside this star. Or pick a silly one!",

    // World Tab: Dead Star
    'dead-size': "How big the ball is inside its glow. For scale, it's a city that weighs more than the Sun.",

    // World Tab: Pulsar
    pulsarLook: "Famous looks to start from! These set the seed, the pose, the colors, and every slider. Edit to taste.",
    pulsarColors: "Color sets made for pulsars. Seeded is randomized.",
    spinRate: "Spins per second at normal Rotation. The Rotation slider multiplies this. The fastest known pulsar makes 716! Fast spins blur into cones, like a long exposure.",
    magneticInclination: "How far the magnetic poles (where the beams come out) sit from the spin axis.",
    starRadius: "How big the neutron star is next to its field.",
    pulse: "How brightly the star flares as a beam sweeps past.",

    // World Tab: Gas Giant
    gasPreset: "Ready-made giants to start from! These set the seed, the pose, the colors, and every slider. Edit to taste.",
    gasColors: "Color sets made for gas giants, with cloud tops first and the storm colors last. Seeded is randomized.",

    // World Tab: Pose. Roll, Pitch, and Yaw are the Asteroid's.
    tilt: "Turns the planet like a steering wheel. Extra fun with rings!",
    tip: "Leans the north pole toward you or away. A ring locked to the equator leans with it.",
    pivot: "Turns the planet about its own axis, to bring another side around.",
    roll: "Turns it like a steering wheel.",
    pitch: "Tumbles it head over heels.",
    yaw: "Spins it like a top.",

    // World Tab: Pixels & Motion
    pixels: "How many pixels wide your planet is. Low = chunky, high = smooth.",
    speed: "How fast it turns, and which way. ↺ is Earth-style, counterclockwise when viewed from above the north pole. Zero is a perfectly fine speed.",
    'star-rotation': "How fast it turns, and which way. ↺ turns like Earth, seen from above its north pole.",
    'star-churn': "How fast the surface boils & bubbles.",
    'star-pulse': "Swells and shrinks, hotter and cooler.",
    'dead-churn-whiteDwarf': "How fast the ripples travel.",
    'dead-churn-neutronStar': "How fast the surface shimmers.",
    'dead-churn-magnetar': "How fast the cracks split open and heal shut.",

    // World Tab: Look
    dither: "Blends color bands with various patterns. Off gives clean, hard bands.",
    chromaticAberration: "Splits the colors at the edges, like a cheap old lens or those red/blue 3D glasses from the early 2000s.",

    // Surface Tab: Terrain & Atmosphere
    atmosphere: "Wraps the planet in a lit rim colored from its palette. The seed decides whether or not a planet has one until you flip this switch.",
    atmosphereUnavailable: "This type has no atmosphere! How are you breathing right now?!",
    ash: "Vents send dark smoke downwind and feed the billowing ash clouds.",
    ashUnavailable: "Only Lava Worlds have vents.",
    'ash-amount': "How much ash and smoke covers the surface.",
    'ash-count': "How many vents feed the ash.",
    'ash-height': "How far the smoke travels from each vent.",
    spores: "The biggest caps puff out spores that gather into clouds and ride the wind.",
    'spores-amount': "How thick each cloud is.",
    'spores-count': "How many of the biggest caps puff.",
    'spores-height': "How far each cloud rides the wind before it thins away.",
    caps: "How many fruiting bodies pop up, and how tall they grow. None at 0.",
    'cap-size': "Shrinks or grows every cap at once, giants included.",
    'cap-kinds': "Which fruiting bodies come up. Pick up to 3, and they grow all mixed together.",
    'ground-look': "What the planet is made of, under the mycelia.",
    'spore-haze': "Fills the air with drifting spores, from a few specks to a proper murk.",
    growth: "Mixed has a few giants with little ones around them, Meadow has tons of little ones, and Groves has clusters of big ones.",
    thickness: "How wide the mycelia grow.",
    scale: "How big the continents, craters, and clouds are.",
    detail: "Adds tiny squiggles to the edges or smooths them away.",

    // Surface Tab: Cover per World
    'cover-terranWet': "How cloudy it is.",
    'cover-terranDry': "More wind-blown dust. None at 0.",
    'cover-islands': "How cloudy it is.",
    'cover-noAtmosphere': "More impact craters, from a few sparse ones to a pockmarked field.",
    'cover-gasGiant1': "How much is covered in bright clouds.",
    'cover-legacyGasGiant': "How cloudy it is.",
    'cover-legacyRingedGasGiant': "More of the planet under dark storm bands. Some seeds have few storms, so it does little there.",
    'cover-iceWorld': "How cloudy it is.",
    'cover-lavaWorld': "More lava! From cold rock at 0 to a flood at 1.",
    'cover-evaporite': "How much brine it has.",
    'cover-fungal': "How much of the surface is covered by the mycelial network.",
    'cover-asteroid': "More craters! MORE!",
    'cover-legacyAsteroid': "More craters.",
    'cover-star': "More starspots, or more cloud on a brown dwarf.",
    'cover-deadStar-whiteDwarf': "Dark smears where shredded planets fell. A debris ring makes a mess of the place!",
    'cover-deadStar-neutronStar': "How big the two hot spots at its magnetic poles are.",
    'cover-deadStar-magnetar': "How much hotter the crust gets around its magnetic poles.",
    'cover-legacyStar': "A more active star, with more blobs around its rim and wider flares.",
    'cover-pulsar': "Pulsars have no cover. Field Strength and Reconnection fill the field instead.",
    'cover-blackHole': "A fuller accretion disk. Nearly empty at 0.",
    'cover-galaxy': "More dust in the arms, so they reach further.",

    // Surface Tab: Surface, on a star
    'star-look': "How the surface is drawn. By Kind picks one that suits the star.",
    'star-second': "Another look to blend with the first.",
    'star-mix': "Crossfade between the two chosen looks.",
    'star-scale': "Cell size.",
    'star-detail': "Fine grain.",
    'star-threads': "Dark veins to bright threads.",
    'star-contrast': "How far apart the light and dark parts are.",
    'star-patches': "Broad light and dark regions.",
    'star-limb': "How dark and red the edge gets.",
    'star-warmth': "Moves the whole surface along its palette.",
    'star-hatch': "How wide the dithered edge between two colors is.",
    'star-outline': "How much the edge bulges and wobbles.",
    'star-squash': "Below 100%, fast spin flattens the star into an oblong shape.",
    'star-poles': "Brighter poles over a dimmer equator.",

    // Surface Tab: Surface, on a dead star
    'dead-ripples-look': "How the ripples are drawn. The first choice follows the seed or the preset.",
    'dead-crystal-look': "How the crystal is cut. The first choice follows the seed or the preset.",
    'dead-neutron-look': "How the surface is drawn. The first choice follows the seed or the preset.",
    'dead-crust-look': "How the crust breaks. The first choice follows the seed or the preset.",
    'dead-scale-whiteDwarf': "From fine ripples and facets to huge ones.",
    'dead-scale-neutronStar': "From pinpricks to big ol' blotches.",
    'dead-scale-magnetar': "From hairline cracks to continents.",
    'dead-ripples': "How strongly waves of light roll across it.",
    'dead-crystal': "White dwarfs freeze into giant diamonds as they cool. Or skip the wait of a few billion years!",
    'dead-twoFaced': "Hydrogen on one side, helium on the other. This is how much the second face takes over.",
    'dead-bend': "Its gravity bends light so hard, you can see around to the back.",
    'dead-cracks': "How far the crust has split.",
    'dead-limb': "How dark the edge gets.",

    // Surface Tab: Glow & Activity
    'dead-glow-look': "How the glow is drawn. The first choice follows the seed or the preset.",
    'dead-reach': "How far the glow extends.",
    'dead-strength': "How bright the glow is.",
    'dead-field': "How much of the magnetic field lights up. None hides it.",
    'dead-tangle': "Neat loops to a cosmic hairball.",
    'dead-quakes': "The crust snaps, and light bursts out along the cracks. High settings can flash.",

    // Surface Tab: Corona & Activity
    'star-corona': "The glowing air around the star. The class picks one until you do.",
    'star-reach': "How far the corona extends.",
    'star-strength': "How bright the corona is.",
    'star-activity': "Prominences, flares, and eruptions.",
    'star-flares': "Many small prominences to a few colossal ones.",

    // Surface Tab: Bands & Clouds
    banding: "From swirling clouds alone to tidy solo bands (they just released a new EP pls like & subscribe).",
    bands: "How many bands run from pole to pole.",
    bandEdges: "Razor-flat band edges, or edges that get tugged along.",
    swirls: "How far each little whirl turns the clouds.",
    swirlSize: "How big the whirls are.",
    streaks: "Round puffs, or long threads stretched along the bands.",
    contrast: "Soft steps of color, or bright cloud tops cut out over a dark deep.",
    haze: "Veils the clouds until only the light is left. Atmospheric without an atmosphere!",

    // Surface Tab: Storms & Poles
    greatStorm: "One giant storm, as big as you dare to set it.",
    stormLatitude: "How far north or south the great storm sits.",
    stormLongitude: "Where around the planet the great storm sits. 0° faces you when a spin loop starts.",
    smallStorms: "Little ovals lined up along the band edges. A quarter of them are dark cyclones spinning the other way.",
    polarCap: "A calm cap of cloud over each pole. Tip the planet to see it better.",
    capShape: "Round, or a polygon with 3–8 sides.",

    // Surface Tab: Magnetic Field and Emission Beams
    fieldStyle: "How the magnetic field is drawn. Never fully closes.",
    fieldStrength: "How much of the field lights up. None hides it.",
    magnetosphere: "How far the closed field lines reach.",
    fieldSpread: "From one thin shell to field lines filling the whole magnetosphere.",
    twist: "Winds the field lines around the poles, as in a magnetar.",
    reconnection: "Field lines snapping and rejoining in arcs of light.",
    beamWidth: "The opening angle of each beam.",
    beamLength: "How far the beams reach.",
    plasmaKnots: "Smooth light, or clumps streaming outward.",

    // Surface Tab: Ring, on the legacy ringed giant
    ringRoll: "Turns the ring without tipping the planet.",
    ringPitch: "Tips the ring toward you. Zero is a razor-thin edge, 90 is a full hoop.",

    // Layers Tab: Palette
    randomPalette: "Invents new colors for this planet. Heads up: it might look crazy.",
    resetPalette: "Brings back this seed's original colors.",
    importExportPalette: "Copy these colors out as hex codes or paste some in.",

    // Lights Tab
    addLight: "Up to 3. Binary sunsets strongly encouraged!",
    lock: "Lock edits to this light.",
    moveLight: "Press the arrow keys to move this light. Hold Shift for bigger steps.",
    intensity: "How bright this light is. Big numbers get dramatic!",
    focus: "A hard edge between day and night, or a wide, dithered fade.",
    falloff: "How fast the planet dims as this light moves farther out. At 0, a far light shines as bright as a close one.",
    overlap: "Where lights meet. At 0, the brightest light alone shades them. At 1, they add up like real light. Below the middle, it also holds back the brightening.",
    overexposure: "Raises the exposure by up to 4 stops, so light past full strength brightens and washes toward white. The default leaves one normal light unchanged.",
    colorCast: "How much each light's color tints the surface. Zero keeps the light neutral.",

    // Orbit Tab: Rings
    addRing: "Adds a ring outside the last one.",
    addRingLimit: "Three rings is the most it can wear, sorry! You try wearing more than 3. It's weird!",
    addRingFit: "Lower Pixels or make the outer ring smaller to add another.",
    addRingUnavailable: "This celestial body cannot wear rings yet. It's still single~",
    ringShown: "Hides/shows the ring without losing its properties.",
    ringStyle: "Choose your favorite flavor of cosmic CD.",
    ringDistance: "The gap between the planet and the inner edge, measured in planet widths.",
    ringWidth: "From a thread to a disc eight planets wide.",
    ringThickness: "Flat as paper or up to a puffy donut.",
    ringDensity: "How solid the ring is. Low lets stars shine through.",
    ringScale: "How big the pattern is. The label says what it sizes for this style.",
    braidScale: "Width of each strand.",
    iceScale: "Length and spacing of the slanted frost wakes, from fine powder to bold streaks.",
    ringDetail: "How much fine pattern sits on top. The label says what it adds for this style.",
    braidDetail: "How many strands wind around each other, 2–5.",
    iceDetail: "How many icy grains catch a light and glint. Backlight makes them sparkle more!",
    ringShape: "From rounded rocks to elongated pointy shards.",
    ringSpeed: "How fast the ring turns relative to the planet, and which way. The inner edge turns faster than the outer.",
    ringEquator: "A spinning planet pulls its rings into its equator. Locked, the ring follows the planet's tilt and tip, and starts matching its rotation.",
    ringCardRoll: "Turns the ring away from the planet's tilt, clockwise.",
    ringCardPitch: "Tips the ring toward you. Zero is a razor-thin edge, 90 is a full hoop.",
    ringShadow: "Lets the ring shade the planet where it blocks the light. Recommend leaving this on.",
    ringColors: "Ready-made ring colors, brightest first. Seeded takes them from the planet's palette and follows it. Click any swatch to change it.",

    // Orbit Tab: Disk Style
    'disk-look': "How the disk is drawn. Gas starts at the surface. Around a star, dust starts where the heat stops burning it away.",
    'disk-width': "From the inner rim to the outer one.",
    'disk-thickness': "How high the disk flares toward its outer rim.",
    'disk-density': "Thin parts glow in front of a star, dense parts block it.",
    'disk-detail': "How much fine pattern sits on top.",
    'disk-arms': "How many spiral arms wind around it.",
    'disk-gaps': "How wide the cleared lanes are.",
    'disk-planets': "Baby planets being born! Mazel tov!",
    'disk-speed': "How fast it turns, and which way.",
    'disk-pitch': "Tips the disk off the equator.",

    // Every Card, the Header, and the Zoom Bar
    lockCard: "Keeps every value here when you reroll or switch types, and pauses edits.",
    theme: "Next theme, please!",
    zoomOut: "Zoom out to see it all.",
    zoomIn: "Zoom in to see just a few bits.",
    zoomFit: "Fit the whole scene, rings included, to the screen.",
    zoomReset: "Return to default zoom level.",
}
