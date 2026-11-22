# Cascade Band Optimizer

A physics engine, optimizer and visual rig editor for **rubber-band / latex-tubing assist on cascade lifts** (VEX-style, any number of stages). Its job is to find a band setup whose pull matches gravity as evenly as possible over the whole travel, so the motor does the same small amount of work at every height.

- **`index.html`**: the full interactive app in a single file, with no install or build step. Open it in a browser.
- **`lib/cascade-band.mjs`**: the same engine and optimizer as a JavaScript module for Node or the browser. It's generated from `index.html`, so the two never drift apart.
- **`tests/`**: checks the physics against independent calculations (`npm test`).

## Quick start

**App:** open `index.html`, or turn on GitHub Pages for this repo (Settings → Pages → deploy from the main branch) and open the page.

**Library** (Node 18+):

```js
import { defaultConfig, makeConfig, forceCurve, optimize, simulate } from './lib/cascade-band.mjs';

const lift = makeConfig({ N: 3, stageH: 30, T: 24, mass: [1.2, 1.0, 0.8], payload: 2 });
const { config, score } = optimize(lift);                 // ~0.3 s, same answer every run
for (const p of forceCurve(config, 9))
  console.log(`${p.height.toFixed(0)} in: motor pulls ${p.netLbf.toFixed(2)} lbf`);
console.log(simulate(config).up.time, 's to raise at full power');
```

## What the app does

| Panel | What it's for |
|---|---|
| **Lift geometry & masses** | Stages, stage length, travel, masses, payload, friction, and how much band run is available in each gap. |
| **Drive** | Which stage the winch pulls, spool size, motor count, cartridge, gearing. |
| **Elastic elements** | Straight bands (with 1:3 … 3:1 string ratios), stacks of mixed bands at any length, side-pull bridles, a spiral cam on the winch, and **string/pulley networks**: anything you can draw. |
| **Edit rig** (above the drawing) | Drag attachment points, click to add points, bands and strings; the graphs update live. The drawing is true scale in inches. |
| **Optimizer** | Picks materials, counts, lengths, preload and ratios. **Tune network** adjusts any number written as `value[min..max]`. |
| **Measured materials** | Paste force-vs-length data for your own tubing; it replaces the textbook rubber model for that material. |
| **Charts** | Motor force vs height, stretch of every element, material curves with the operating range, full-power raise/lower times, and a build sheet. |

## The physics

**Cascade kinematics.** Each cascade string is anchored to stage *k−1*, goes over the top pulley of stage *k* and ties to the bottom of stage *k+1*, so every stage moves the same distance *x* relative to the one below. Stage *k* sits at *k·x*.

**Virtual work.** Using *x* as the coordinate, gravity is `W = g · Σ k·mₖ`; on a 3-stage lift the top stage counts 3×. An element whose path length changes at `dL/dx` contributes `−T·dL/dx`. The drive string on stage *d* carries `(W − assist)/d`. Effective inertia is `Σ k²·mₖ`.

**Rubber model.** Mooney–Rivlin with Gent stiffening at high stretch, `F = A(c₁ + c₂/λ)(λ − λ⁻²)·Jm/(Jm − I₁ + 3)`, where λ is stretched length ÷ rest length. Measured materials use your data instead, through a monotone cubic (PCHIP) interpolation in λ. **Calibrate a material** scales a built-in material to your measurements.

**Networks.** Free points (knots, rings, floating pulleys) are positioned by solving the 2D force balance with Levenberg–Marquardt at each height, continuing from the previous height. A free point turns red in the drawing when its equilibrium is unstable (it would snap over). The pull on the lift is computed with the envelope theorem; the tests confirm it matches `−dE/dx` of the stored elastic energy.

**Why bands always get weaker as the lift rises, and what actually helps.** In a cascade every attachment point only translates. Path lengths are distances between such points, which are convex, and stretch energy is convex and increasing in length. So the total energy, minimized over any free points, is convex in *x*, and the assist `−dE/dx` can only stay level or fall. That holds for any routing of bands, strings, fixed pulleys, side pulls or tensioners, and the test suite checks it. What flattens the curve:

1. **A smaller stretch change relative to band length.** Use long tubing, more pulley passes, or a **movable-pulley ratio** (1:2, 1:3), where the band moves ½ or ⅓ as far as the stage and you add strands to make up the force.
2. **A material plateau.** If your tubing's force barely changes over some stretch range, keep the band inside it. The sample data in **Measured materials** has one between 15 and 20 cm.
3. **Something that rotates.** A cam, lever or variable-radius spool can make the assist rise; a 0.25"→0.7" spiral on a geared-down shaft gets within ±0.2 lbf. Check your game rules on custom parts.

## Network text format

Every network element is plain text; the rig editor reads and writes it.

```
point NAME BODY U V
    BODY = base | s1..sN (fixed to that stage) | free (positioned by the solver)
    U = inches sideways from that stage's rail (negative = out), V = inches up from its bottom
band MAT COUNT REST [+ MAT COUNT REST ...] STRING : P1 P2 P3 ...
    a stack of bands side by side (each its own count and rest length), in series with STRING inches of string
string LENGTH : P1 P2 ...
```

Points in the middle of a path act as frictionless pulleys. Write any number as `12[4..40]` to let **Tune network** adjust it within that range. Material keys: `b32`, `b64`, `b117` (VEX rubber bands), `t116`, `t18`, `t316` (latex tubing), and `m_…` for measured materials.

Example: a 1:2 movable pulley.

```
point A base 0.5 1
point M free 1 14
point K base 1 28.5
point P base 2 29
point S s1 0.5 1
band t18 4 10 0 : A M
string 44 : K M P S
```

## The optimizer

The pull of an element is exactly proportional to how many bands it has, so the search is split into an exact part and a local part:

1. **Library.** Every allowed element shape (location, material, ratio or cam, preload, length) with one band, and its pull curve.
2. **Selection.** Greedy forward selection plus swap passes. For any candidate set, the best band counts come from a bounded non-negative least-squares fit, which is exact for the RMS objective.
3. **Diversity.** Each of the 20 best single elements is also grown into a full set, so one early choice can't lock in a mediocre answer.
4. **Polish.** The 14 best candidate sets are rounded to whole band counts and refined against the real objective; tubes are tuned as (preload, fraction of run used) so the run-length limit stays a simple box. Side-pull bridles, which can't go in the library, are then annealed on top.

The old random annealer is still available (**Search method → Random annealing**) for comparison.

## Library API

All lengths are in inches and masses in pounds; forces are newtons unless the name says `Lbf`.

| Function | Returns |
|---|---|
| `defaultConfig()` / `makeConfig(partial)` | A complete config. Missing settings are filled in, and measured materials and calibration are registered. |
| `evaluate(config, x)` | `{W, A, net, bands}` at stage-1 travel `x`. |
| `forceCurve(config, n)` | `[{height, gravityLbf, assistLbf, netLbf, elements}]` over the travel. |
| `optimize(config, {onProgress})` | `{config, score}`. Network elements are kept; everything else is chosen. |
| `score(config)` | The optimizer's objective (lbf, with penalties). |
| `simulate(config)` | Full-power raise/lower traces and times (V5 motor model). |
| `tension(config, material, λ)` | Newtons per strand. |
| `parseNet`, `serializeNet`, `NET_PRESETS`, `MATS`, `Engine`, … | Lower-level pieces. |

## Development

```
npm test          # regenerate lib/ from index.html, then run the tests
npm run build     # regenerate lib/ only
```

Edit the engine in `index.html`, then run `npm run build`; never edit `lib/cascade-band.mjs` by hand. The extractor copies everything from the `UNITS` section up to `STATE`, plus `DEFAULT`, `cost`, `buildLibrary`, `smartPlan` and their helpers, so keep page code out of those.

## Caveats

- The built-in rubber constants are typical values, not measurements. Use **Measured materials** or **Calibrate** with your own stock.
- Latex pulls less while relaxing than while being stretched, and the lift relaxes the bands as it rises. Measure the relaxing (unloading) curve if you want the raise force to be exact.
- Pulleys are frictionless, strings are stiff springs (300 lbf/in), and band mass is ignored.
