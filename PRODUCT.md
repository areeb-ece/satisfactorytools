# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: Satisfactory players planning and sizing factories**, mostly on a desktop beside
  the game (alt-tabbed or on a second monitor) while they play. Phones are occasional and must
  still work. Their job: decide what to build (machines, miners, generators, belt splits,
  trains) and read off exact numbers to build it in-game.
- **areeb** builds and maintains it; it sits next to the portfolio at
  `areeb-ece.github.io/satisfactorytools/`.

## Product Purpose

Ten calculators and planners for Satisfactory in one static page. The production planner plans a
whole factory for several products at once; the other tools size machines, miners, power, belt
splits, trains and drones, the AWESOME Sink and milestones. Success: a player gets a buildable,
exact answer without leaving the flow of the game.

## Positioning

- The planner is a linear programme solved in the tab, checked against HiGHS on 907 plans.
- Any belt ratio (1234:63:17 included), from any number of input belts, is split exactly with
  splitters, mergers and loops, drawn belt by belt. No belt is faster than the fastest the
  player can build, and the build with the fewest pieces found wins. The planner's splits use
  the same balancer.
- Every tool saves as a picture (PNG at 2 to 6 times or SVG, light or dark).
- The plan is a flow sheet you type into: one equipment symbol per production line with the
  number to build inside it, and each line opens into its machines.
- The tools share one plan. A line opens in the overclock, splitter or recipe tools already
  filled in.
- Nothing leaves the browser: `connect-src 'none'`, no analytics; plans live in `localStorage`
  and shared plans travel inside the link.

## Operating Context

- Static site, no build step, no framework: `index.html`, `css/`, ES modules in `js/`.
- Served by GitHub Pages at `/satisfactorytools/` on the portfolio's origin. It has its own
  design and loads nothing from the other sites. Only the light or dark choice is shared, through
  the `design.settings` storage entry.
- CI runs the unit tests and two Playwright checks.

## Capabilities and Constraints

- The sums, storage keys (`satisfactorytools.*`), share links and hash routes are fixed unless a
  change is approved.
- Strict CSP: no inline scripts or styles and no `style` attributes; styles go through classes or
  `el.style.setProperty`.
- Game data is generated (`js/data.js`, from greeny/SatisfactoryTools, MIT); no game images.
- Design rules are in `CLAUDE.md`, tokens in `css/tokens.css`.

## Brand Commitments

- Name "Satisfactory Tools", "By areeb" in the footer.
- One typeface, Encode Sans, whose wide cuts carry names and numbers. Grey-green enamel, ink
  outlines, and equipment symbols drawn for this site.
- Independent fan project, not affiliated with Coffee Stain Studios; that line stays visible.
- Voice: plain, short; says what a number means and where it comes from.

## Evidence on Hand

- README, unit tests (`tests/lib.test.js`) and the browser check are the record of what each tool
  does. There are no users' testimonials, usage numbers or reviews; never invent any.

## Product Principles

1. Exact numbers first: the answer is the most prominent thing on every tool.
2. Desktop beside the game: scanable at a glance, every control reachable by keyboard.
3. One plan, ten tools: what a tool needs from the plan is already filled in.
4. Private and quiet: nothing external, and nothing moves unless the person did something.

## Accessibility & Inclusion

WCAG 2.2 AA: text contrast in light and dark, visible focus on everything reachable, full
keyboard use, `prefers-reduced-motion` stops motion, 44 px targets on touch layouts, a second cue
beside every colour, and 400% zoom without sideways scrolling.
