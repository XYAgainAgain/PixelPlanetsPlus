# PixelPlanetsPlus

***A procedural pixel-art orrery: adorable, chunky, dithered lil worlds that spin forever, right in your browser.***

<p align="center"><em>Check it out at <a href="https://pixelplanetsplus.app/">the cute lil site!</a></em></p>

---

Well met, fellow tiny world enjoyer! ***PixelPlanetsPlus*** is a loving, from-the-studs TS modernization of the much-beloved [Pixel Planet Generator](https://deep-fold.itch.io/pixel-planet-generator) by [Deep-Fold](https://github.com/Deep-Fold), by way of [Timur310's JavaScript/Three.js port](https://github.com/Timur310/PixelPlanets). Years after the original released, people still show up weekly asking to use these planets in their games, jams, & art. *The people thirst for cute pixel planets!* This fork intends to slake that thirst, permanently, for free.

Here's da plan: You land on a fully procedural solar system, planets tumbling & bumbling around their star on lazy elliptical orbits. Click any planet to zoom in, fiddle with every knob it has, and take it home with you in whatever format you please. Every system and every planet has a seed, every seed is a shareable link, and every link reproduces your creation pixel-for-pixel until the heat death of the universe (and/or GitHub).

<p align="center">🌎🧡🪐</p>

## The Pitch

- **Kind of a Toy:** No accounts, no config wall, no fancy tutorial, just cool planets and good vibes. You arrive, a solar system is already spinning, and you just start poking it. The goal is to be the kind of thing you lose a happy half hour to and send to your pals on Discord.
- **Also a Tool:** Those weekly itch.io commenters want pixel planets *for their projects*, and they're getting the works! PNGs, SVGs, GIFs, spritesheets, frame sequences, and a ZIP with every layer cut out plus a JSON recipe of every parameter are all in there today. WebM, animated WebP, maybe QR codes, and a CLI bakery for pipeline nerds are on the way. MIT license & no BS (just TS).
- **The Same Beloved Look:** Deep-Fold's shaders have been ported faithfully but updated for a modern engine. The fake-sphere trick, the chunky terminator checkerboard, the palette ramps are all preserved, just rebuilt! Also probably gonna make a lot more. Like... oodles. Just you wait.
- **Space Gets Prettier:** The port has always contained Deep-Fold's [PixelSpace](https://github.com/Deep-Fold/PixelSpace) starfield & nebula background generator, dormant in the void. I'm zesting that sucker up something fierce, and keeping and expanding upon Timur310's excellent atmospheric shell!
- **Some Showstoppers:** First up, a lovely [pulsar](https://en.wikipedia.org/wiki/Pulsar). Sweeping magnetic lighthouse beams, strobing pixel heart, weird electrical donut vibes. The ancestors never had one. Fear not, for I have provided.

## Before & After

Check out some side-by-sides! Timur310's JS port on the left, PPP on the right. The lighting difference is intentional, I promise.

<p align="center">
    <img src="images/side-by-side.webp" width=648 alt="Barren and Lava World spinning: Timur310's JS port on the left, PixelPlanetsPlus on the right"></img>
</p>

## Current Status

The rewrite is alive and you can go play with it RIGHT MEOW! Every one of Deep-Fold's planets made the jump to the new engine, and they brought friends: salt-crusted Evaporite Worlds, an asteroid that's an actual lumpy 3D rock tumbling through space, stars from runty brown dwarfs to big fat supergiants, dead stars that crack open and throw starquakes, and a pulsar swinging its big ol' lighthouse beams around. Slap up to three lights on 'em, mess with every color, export to your heart's content, and share your creation with a link or a teeny 5-character code. And also now you can put rings on basically everything!

## Flight Plan

No dates or deadlines, only destinations!

- All planet types ported to [TSL](https://github.com/mrdoob/three.js/wiki/Three.js-Shading-Language) on WebGPU with auto WebGL2 fallback, faithful to the OGs (done!)
- Seeded, deterministic *everything* coz shareable links are the whole point! Might do QR codes too!
- The solar system view with planets on Keplerian-ish orbits around a nice star or two :')
- The PixelSpace BG, galaxy, and black hole switched on, plus the pulsar! (galaxy, black hole, and pulsar done!)
- The full export suite, including a modernized headless render path for big nerds (exports done, headless to come!)
- A custom interface that's actually fun to fiddle with (thank you for your service, `dat.gui`) (done!)

## Under the Crust

- **Engine:** My precious darling [Three.js](https://threejs.org/) WebGPU renderer with shaders written in TSL makes it go vroom, falls back to WebGL2 automatically
- **Site:** Vite + Tailwind, vanilla TypeScript, static hosting on GitHub Pages (the only backend is a lil database that remembers short codes)
- **Determinism:** One seed drives every random decision, so identical seeds render identical worlds on any machine that cares to display them
- **The Space Magic:** *The planets are lying to you.* Every one is a stack of flat quads whose fragment shaders quantize, spherify, noise, and dither themselves into looking like a tiny rotating world. The rocks are real, though! Asteroids and rubbly rings are actual 3D lumps, squished down into the same chunky pixels so nobody feels left out.

## Got Feedback?

Thoughts, wishes, bugs, or cursed seeds to report? Open an [Issue](../../issues), please! Feedback is welcome! If this project delights you and you're feeling generous, I gratefully accept fiscally responsible tips at my [Ko-fi](https://ko-fi.com/xyagain).

## On the Shoulders of Stellar Giants

This project exists because 2 people did great work before me and I appreciate it **so** much:

- **[Deep-Fold](https://github.com/Deep-Fold)** created the algorithms and the original Godot implementations of both the [Pixel Planet Generator](https://github.com/Deep-Fold/PixelPlanets) and the [PixelSpace background generator](https://github.com/Deep-Fold/PixelSpace), then released them for anyone to use. An absolute legend. Go buy something on [their itch.io page](https://deep-fold.itch.io/).
- **[Timur310](https://github.com/Timur310)** ported the whole thing to JavaScript and Three.js in [PixelPlanets](https://github.com/Timur310/PixelPlanets), which is the foundation of this fork.

## Shameless Self Promotion

If tiny pixel planets are your thing, gigantic realistic nebulae might be too: check out ***[Cosmorph](https://cosmorph.app/)***, my procedural deep-space wallpaper engine WIP! Theoretically the same universe, *wildly* different zoom level.

And if you'd rather play in space than look at it, ***[Mommyship](https://mommyship.mom/)*** is my Mothership RPG homebrew with a fully explorable 3D galaxy map in the browser. I got sick of not having a galactic map so I made one. It's fun!

## The Finest of Print

MIT [LICENSE](LICENSE.md)! Obviously! Use these little worlds however you want. Credit is appreciated but not required, just like Deep-Fold.
