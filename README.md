# Satisfactory Tools

Ten calculators and planners for the factory building game Satisfactory, in one page.

**Live:** [areeb-ece.github.io/satisfactorytools](https://areeb-ece.github.io/satisfactorytools/)

## Table of Contents

- [About](#about)
- [Screenshots](#screenshots)
- [Features](#features)
- [Technologies](#technologies)
- [Setup](#setup)
- [Usage](#usage)
- [Project Status](#project-status)
- [Credits](#credits)
- [Author](#author)
- [License](#license)

## About

A collection of planners and calculators for [Satisfactory](https://www.satisfactorygame.com/), a factory building game. You can plan a whole factory for several products at once, then size every machine, miner, generator, belt split and train for it. I made it to automate planning production lines, which is incredibly tedious by hand.

It's a static site with no build step, no framework and no server. Everything is calculated in your browser tab, and your plans are kept in this browser only.

## Screenshots

![The production planner making Modular Frames and Rotors: iron ore on the left, one symbol per production line with the number of machines in it, and the two products on the right](docs/images/screenshot.webp)

## Features

| Group | Tool | What it does |
| --- | --- | --- |
| Planning | **Production planner** | Several products in one factory, drawn as a flow sheet you type into: what you have on the left, what you make on the right, and one symbol per production line with the number of machines to build inside it. Each shared part is made on one line. Choose a line to see where its output goes, pick another recipe, or show its machines one by one. Limits on raw materials, alternate recipes, three objectives, a clock cap, the fastest belt you can build, and a link to share the plan. |
| | **Recipes & items** | Every item: what makes it, what it goes into, per-minute rates, stack size, sink points, fuel value. |
| | **Alternate recipe comparer** | Every recipe for one item, each planned back to raw resources: raw cost per unit, power, machines, leftovers. |
| | **Milestone shopping list** | Tick off HUB milestones and Space Elevator phases; the parts still to deliver, optionally sent to the planner as a rate. Supports the 1.2 Game Mode Space Elevator cost. |
| Machines | **Overclock & Somersloop calculator** | Machine count and clock layouts for a target rate, Power Shards, Somersloops and power. |
| | **Miner & node calculator** | Miners, oil and water extractors by purity and clock, belt and pipe limits, resource wells. |
| | **Power plant planner** | Generators, fuel, water, extractors and nuclear waste for a target, or the power a fuel supply gives. Geothermal too. |
| | **Belt splitter & merger helper** | Any number of input belts, at any rates, shared out over the outputs in any ratio, exactly (1234:63:17 included), with no belt faster than the fastest you can build. The build with the fewest splitters and mergers found is drawn belt by belt, loops back included, with numbered steps to build it. |
| Logistics | **Train & drone throughput** | Items per minute for a route, Freight Cars for a target, drone battery use. |
| | **AWESOME Sink calculator** | Points per minute, when the next coupons print, most valuable items. |

The tools share one plan: a line opens in the overclock, splitter or recipe tool already filled
in. Every tool can also be saved as a PNG or SVG picture.

### Privacy

The page's Content Security Policy includes `connect-src 'none'`: it can't make
network requests. There are no analytics. Plans and checklists are saved in
`localStorage` under `satisfactorytools.*`. A plan you share travels inside the link
itself.

## Technologies

- JavaScript (ES modules), HTML, CSS
- No runtime dependencies, no lockfile
- Game data from [greeny/SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) `data/data1.0.json` (MIT), baked into `js/data.js` by `scripts/build-data.js`
- Playwright 1.56.1 (dev/test only, installed with `--no-save`), running Chromium
- Node.js 22 (tests and the data script; CI uses Node 22)
- Project version 1.0.0 (`package.json`)

### How it's put together

```text
index.html            the page: tool tabs and the current tool
css/tokens.css        colours, light and dark, and the type
css/style.css         the layout of every tool
assets/fonts/         Encode Sans, and its licence
js/app.js             tabs, hash routes (#/planner, #/items/IronPlate) and Go to
js/plan.js            the one plan every tool reads
js/open.js            what "Open in" carries from the plan to each tool
js/ui.js              DOM helpers and the controls the tools share
js/theme.js           light or dark, set before the first paint
js/tools/*.js         one module per tool
js/sheet.js           the flow sheet: what goes where, and drawing it
js/split.js           a splitter build numbered and grouped, ready to draw
js/splitsheet.js      the same build laid out left to right
js/export.js          Save picture: the dialog
js/picture.js         what goes in a saved picture, as drawing operations
js/image.js           draws those to a PNG canvas or an SVG document
js/lib/*.js           no DOM. The maths: lp.js (simplex), planner.js, machines.js, extract.js,
                      power.js, belts.js, logistics.js, sink.js, milestones.js, compare.js.
                      The sheet: flow.js, sheetlayout.js, symbols.js. And saved.js, which
                      checks a saved or shared plan before it's used
js/data.js            game data, generated by scripts/build-data.js (don't edit by hand)
js/font.js            the font as text, generated by scripts/build-font.js (don't edit by hand)
tests/                lib and sheet (unit), browser-check.js and feature-check.js (Playwright)
CLAUDE.md             the design, display and technical rules
PRODUCT.md            who the tools are for and the product's principles (for design work)
```

### The planner

The planner is a linear programme solved in the page by a small two-phase simplex
(`js/lib/lp.js`). There's one variable per recipe (machines at 100%) and one per raw
material, and for every item, what's made plus what comes in must cover what's used plus
the targets. Byproducts are allowed to pile up and are reported as surplus. Recipe
graphs are very degenerate, so pivots are chosen against slightly nudged right-hand
sides, and the answer is read from the true ones. During development the solver was
checked against [HiGHS](https://highs.dev) on 907 plans (every item, three objectives,
standard and all recipes), and it matched every optimum.

"Fewest raw resources" counts every resource equally, water at 0.05 (extractors go
anywhere), and hand-gathered things like slugs and remains as a last resort. Converter
recipes that turn one resource into another are off until you turn them on.

Each line's output is shared between its consumers in proportion.

### The flow sheet

`js/lib/flow.js` turns a solved plan into production lines, what comes in, what leaves and the
belts between them. `js/lib/sheetlayout.js` places them:

1. Each line stands one column right of the deepest thing it needs.
2. A belt that passes a column gets a lane through it.
3. Each column is reordered to leave few crossings.
4. Everything is placed so belts run as straight as the stacking allows.
5. Belts that turn in the same gap each get their own track, and a loop runs back underneath.

A small square marks where a belt divides, and a thinner belt hops over a thicker one it
crosses. The text never shrinks: a plan too wide for the window gets smaller symbols, then
scrolls sideways. On a phone the lines read down the page, with their belts in lanes at the side.

### Exact splits

Any ratio is split exactly, with no rounding:

1. The rates become the smallest whole-number weights in exactly the same ratio. Typed
   decimals are read exactly. Rates that came from a plan are matched to 1 part in 10⁷, well
   beyond anything it displays, and if a build still has to round, the page says by how much.
2. If the weights add up to D, a tree of 2- and 3-way splitters divides the belt into
   N = 2ᵃ·3ᵇ equal parts (N ≥ D).
3. Each output takes whole subtrees that add up to its weight, and the N − D spare parts
   loop back into a merger at the input.

Every belt then carries a whole number of 1/D shares of the input.

Several input belts, of any rates, are a balancer (`balance` in `js/lib/belts.js`).
Every build it considers has the same shape:

1. The inputs are put into groups.
2. Each group's belts merge into one, and that belt is split exactly, as above, into what
   the group sends to each output. A group that feeds a single output needs no splitter.
3. Each output merges whatever reaches it.

All the inputs in one group is "merge everything, then split". Each input in a group of
its own is "split each input on its own". In between, some inputs merge and the rest
don't. The search tries every way of grouping up to six input belts, and rules of thumb
for more. For each grouping, it tries several ways of deciding which group feeds which
output. Inputs and outputs that match exactly, or add up exactly, are paired first. Then
it keeps the build with the fewest splitters and mergers. On a tie, it prefers fewer
loops, then a lighter busiest belt. It's a search, not a proof: it reports how many builds
it compared. Against the earlier two-way choice (merge everything or split each input
alone), it was never worse on 300 random cases and used fewer pieces in half of them.

**The fastest belt you can build** caps every belt in the build:
- An input over the cap is taken as several equal belts.
- An output over it gets as few belts as can carry it, packed from the pieces that
  reach it.
- A group only merges belts that fit on one.
- A loop may only add what its belt has room for. When a split needs a loop that won't
  fit, its belt is halved (or split in three) first.

Outputs are a ratio of everything coming in, so they don't have to add up to the
inputs. A line opened from the planner fills in its belts here.

`js/lib/belts.js` builds the explicit network of splitters and mergers, and the unit tests
follow every belt of it. They check that:
- each splitter divides evenly;
- each merger takes at most three belts and loses nothing;
- each output gets exactly its weight;
- no belt carries more than the cap;
- the build has exactly the pieces the search counted.

The cases include 1234:63:17 (9 splitters, 8 mergers), 999983:1, and random ratios and
belt caps.

### Saving pictures

Every tool has **Save picture**. In the planner you pick what to draw: the whole plan, the
highlighted lines, the chosen line's machines, one machine's chain, what's on screen, or only
the List. Then, for any tool:
- PNG at 2×, 3×, 4× or 6×, scaled down if a browser can't draw a canvas that big, or SVG;
- the colours on screen, light, or dark;
- whether to include the title and, where there are any, belt rates and the List or build steps.

`js/picture.js` turns the plan, or the tool's page, into drawing operations, and `js/image.js`
draws them to a canvas or writes them out as SVG. The page can't fetch its own font
(`connect-src 'none'`), so `js/font.js` holds it as text and each SVG carries it inside.

### Game data

`js/data.js` is built from greeny/SatisfactoryTools' `data/data1.0.json` (MIT), which is
extracted from the game's own `Docs.json`. Recipes haven't changed since 1.0; 1.1 and 1.2
added features, not recipe changes. To rebuild it, see [Rebuilding the game data](#rebuilding-the-game-data).

No game images are used: that repository's item icons belong to Coffee Stain Studios.

A few figures aren't in the dataset and are written out in `scripts/build-data.js` and
`js/lib/` with notes. They are:
- Somersloop slots per building;
- extractor rates;
- the Space Elevator phases at the default Game Mode cost;
- nuclear waste per rod (50 per Uranium rod, 10 per Plutonium rod);
- belt and pipe speeds;
- geothermal averages;
- Freight Car capacity (32 stacks, 2,400 m³) and the 27.08 s platform transfer;
- the coupon curve.

The drone battery estimate (4 + 1 per km) is a community figure, so the tool lets you
type the real number from the Drone Port instead.

### Design

The plan is a flow sheet, and the flow sheet is the form. The site has its own design: its
colours and type are in `css/tokens.css`, its one typeface is Encode Sans in `assets/fonts/`,
and it loads nothing from any other site. The rules are in `CLAUDE.md`. Only the choice of
light or dark is shared with the other sites at this address, through the browser's storage.

## Setup

### Prerequisites

- Python 3 (or any static file server) to serve the folder
- A browser with ES module support
- Node.js 22, only for the tests and the data script
- Chromium via Playwright, only for the browser tests

### Run locally

```bash
git clone https://github.com/areeb-ece/satisfactorytools.git
cd satisfactorytools
python3 -m http.server 8080      # or: npm run serve
# open http://localhost:8080
```

The page uses JavaScript modules, which browsers won't load from `file://`, so serve
the folder rather than opening `index.html` directly.

Or use the live version: [areeb-ece.github.io/satisfactorytools](https://areeb-ece.github.io/satisfactorytools/).

To publish it, turn on GitHub Pages for the repository (Settings → Pages → deploy
from the `main` branch, root folder). It's served at `/satisfactorytools/` next to the
portfolio, which reserves that path.

### Tests

```bash
npm test                 # the maths (node --test, no browser)
npm i --no-save playwright@1.56.1
npx playwright install chromium
npm run test:browser     # every tool at four widths: no errors, no CSP violations, nothing loaded from outside,
                         # no sideways scroll, no tiny text, touch targets big enough
npm run test:features    # every feature, clicked and typed the way a player would, at desktop and phone width
```

`WIDTH=desktop` or `WIDTH=phone` before `npm run test:features` runs one half. CI
(`.github/workflows/test.yml`) runs them all on every push.

### Rebuilding the game data

```bash
npm run data                         # download the file and rebuild js/data.js
node scripts/build-data.js data.json # or from a local copy
```

After changing the font in `assets/fonts/`, run `npm run font` to rebuild `js/font.js`.

## Usage

Open the page, pick a tool from the tabs, and type what you want to make. Plans are kept in this browser, and the planner can give you a link to share a plan.

### Reading the flow sheet

- **Choose** a symbol to open its details: where its output goes, its recipe, and the tools it
  opens in. Everything that feeds it or that it feeds stays solid.
- **Shift+click**, or **Keep highlighted**, keeps a line highlighted while you choose others.
- **Show machines** draws every machine on the chosen line.
- **Sheet / List** switches between the drawing and a table of every line.
- **Keyboard:** the arrow keys move between lines, Enter chooses one and Escape closes it.
  Ctrl+K (⌘K) goes to any tool, item or line.

## Project Status

**Complete**, and still updated when something should be added or changed. No new
features are planned for now.

## Credits

- Game data: [greeny/SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) (MIT).
- The flow sheet's layout and the picture export grew out of [PrereqFlow](https://areeb-ece.github.io/prereqflow/).
- [Encode Sans](assets/fonts/OFL-encode-sans.txt), under the SIL Open Font License.
- The planner's solver was checked against [HiGHS](https://highs.dev).
- This is an independent fan project, not affiliated with Coffee Stain Studios. Satisfactory is a trademark of Coffee Stain Studios.

## Author

Made by areeb ([areeb-ece.github.io](https://areeb-ece.github.io), [GitHub](https://github.com/areeb-ece)).

## License

MIT. See [LICENSE](LICENSE).
