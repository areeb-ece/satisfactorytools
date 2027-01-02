// What the flow sheet and the splitter's build work out before anything is drawn.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as G from "../js/lib/game.js";
import { plan } from "../js/lib/planner.js";
import { flowOf, lineId, trace, shares, beltFor, extraction, evaluate, raised, scaledDown, thriftier, byBuilding, machineCount } from "../js/lib/flow.js";
import { sheetLayout, tallLayout, segPath } from "../js/lib/sheetlayout.js";
import { SYMBOLS, symbolOf, countSize } from "../js/lib/symbols.js";
import { build, drawn, steps, fraction, GROUP_PAST } from "../js/split.js";

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);
const ask = (over = {}) => ({ targets: [{ item: "ModularFrame", rate: 10 }, { item: "Rotor", rate: 10 }, { item: "IronPlateReinforced", rate: 5 }], inputs: [], recipes: G.defaultRecipes(), objective: "resources", maxClock: 1, ...over });
const belts = (...rates) => rates.map((rate, i) => ({ label: "b" + (i + 1), rate }));

test("trace: everything that feeds a line and everything it feeds, and nothing beside it", () => {
  const r = plan(ask()), flow = flowOf(r), id = (x) => "m:" + x;
  const { nodes, keys } = trace(flow, [id("Screw")]);
  for (const x of ["Screw", "IronRod", "IngotIron", "IronPlateReinforced", "Rotor", "ModularFrame"]) assert.ok(nodes.has(id(x)), x + " is traced");
  assert.ok(nodes.has("src:OreIron") && nodes.has("out:Rotor"));
  assert.ok(!nodes.has(id("IronPlate")), "plates are beside the screws, not before or after them");
  assert.ok(keys.size && [...keys].every((k) => flow.nets.some((n) => n.to.some((t) => t.key === k))));
});

test("shares: where a line's output goes adds up to all of it, biggest first", () => {
  const r = plan(ask()), s = shares(r, "IronIngot");
  assert.deepEqual(s.map((x) => x.line.recipe.id), ["IronRod", "IronPlate"]);
  near(s.reduce((t, x) => t + x.share, 0), 1);
  near(s[0].share, 232.5 / 412.5);
  assert.ok(shares(r, "IronPlateReinforced").some((x) => x.out), "a part that's also a product goes out");
});

test("totals by building: every machine once, most power first", () => {
  const r = plan(ask()), b = byBuilding(r);
  assert.equal(b.reduce((t, x) => t + x.count, 0), machineCount(r));
  near(b.reduce((t, x) => t + x.power, 0), r.power);
  assert.deepEqual(b.map((x) => x.power), b.map((x) => x.power).sort((p, q) => q - p));
});

test("miners: the count follows the miner and the node, never rounds down", () => {
  assert.equal(extraction("OreIron", 412.5).name, "Miner Mk.3");
  assert.equal(extraction("OreIron", 412.5).count, 2);
  assert.equal(extraction("OreIron", 240).count, 1, "exactly one miner's worth is one miner");
  assert.equal(extraction("OreIron", 412.5, { by: "MinerMk1", purity: "impure" }).count, 14);
  assert.equal(extraction("OreIron", 412.5, { purity: "pure" }).count, 1);
  assert.equal(extraction("OreIron", 30, { by: "WaterPump", purity: "odd" }).name, "Miner Mk.3", "a pick that makes no sense is left aside");
  assert.equal(extraction("Water", 121, { purity: "pure" }).count, 2, "water has no purity");
  assert.equal(extraction("IronPlate", 60), null);
});

test("a shortage is named, and both ways out of it work", () => {
  const p = ask({ inputs: [{ item: "OreIron", rate: 300 }] }), out = evaluate(p);
  assert.equal(out.state, "limit");
  assert.deepEqual(out.short.map((s) => s.item), ["OreIron"]);
  near(out.short[0].need, 412.5);
  assert.equal(machineCount(out.res), 61, "and the plan as it would be");
  // Raise it to what's needed.
  assert.equal(evaluate({ ...p, inputs: raised(out.short) }).state, "ok");
  // Or make less of everything.
  const less = scaledDown(p, out.short);
  near(less.share, 300 / 412.5);
  assert.equal(evaluate({ ...p, targets: less.targets }).state, "ok");
  // Only recipes that are off, and that do take less, are offered.
  const save = thriftier(p, out.res, "OreIron"), need = (x) => x.raw.find((r) => r.item === "OreIron")?.rate ?? 0;
  assert.ok(save.length > 0);
  for (const id of save) { assert.ok(!p.recipes.has(id)); assert.ok(need(plan(ask({ recipes: new Set([...p.recipes, id]) }))) < 412.5); }
});

test("several shortages are all named, and a part already here isn't blamed for the ore", () => {
  const two = evaluate({ ...ask({ targets: [{ item: "SteelIngot", rate: 45 }], inputs: [{ item: "OreIron", rate: 10 }, { item: "Coal", rate: 30 }] }) });
  assert.deepEqual(two.short.map((s) => s.item), ["OreIron", "Coal"], "the shortest first");
  const mixed = evaluate(ask({ inputs: [{ item: "OreIron", rate: 200 }, { item: "IronIngot", rate: 100 }] }));
  assert.equal(mixed.short[0].item, "OreIron");
});

test("a recipe that's off: says what can't be made, and still plans the rest", () => {
  const recipes = G.defaultRecipes();
  recipes.delete("IronPlate");
  const out = evaluate(ask({ recipes }));
  assert.equal(out.state, "recipe");
  assert.deepEqual(out.missing, ["IronPlate"]);
  assert.deepEqual([...out.stuck].sort(), ["IronPlateReinforced", "ModularFrame"]);
  assert.ok(out.suggest.some((r) => r.id === "IronPlate"));
  assert.deepEqual(out.res.targets.map((t) => t.item), ["Rotor"]);
  assert.equal(evaluate(ask({ targets: [] })).state, "empty");
});

test("equipment symbols: one for every building, ports inside the box", () => {
  for (const key of [...new Set(G.recipes.map((r) => r.b)), ...Object.keys(G.D.extractors)]) assert.ok(SYMBOLS[key], "no symbol for " + key);
  for (const [key, S] of Object.entries(SYMBOLS)) for (let n = 1; n <= 4; n++) for (const [x, y] of [...S.ins(n), ...S.outs(n)]) assert.ok(x >= 0 && x <= 96 && y >= 0 && y <= 60, `${key} has a port at ${x}, ${y}`);
  assert.ok(symbolOf("SomethingNew").d, "a building added later still gets a symbol");
  assert.ok(countSize("61") > countSize("1,234"));
});

test("sheet on a phone: rows in order, belts that overlap never share a lane", () => {
  const flow = flowOf(plan(ask())), rows = [...flow.sources.map((s) => ({ id: "src:" + s.item, h: 80, symH: 45, ins: () => [22] })), ...[...flow.lines.keys()].map((id) => ({ id, h: 90, symH: 45, ins: (n) => Array.from({ length: n }, (_, i) => 10 + i * 12) }))];
  const nets = flow.nets.map((n) => ({ ...n, to: n.to.filter((t) => !t.out) })).filter((n) => n.to.length), T = tallLayout(rows, nets);
  T.rows.forEach((r, i) => i && assert.equal(r.y, T.rows[i - 1].y + T.rows[i - 1].h));
  for (const a of T.lanes) for (const b of T.lanes) if (a !== b && a.lane === b.lane) assert.ok(a.y1 < b.y0 || b.y1 < a.y0, "two belts in one lane");
  assert.equal(T.lanes.reduce((t, l) => t + l.turns.length, 0), nets.reduce((t, n) => t + n.to.length, 0), "every belt arrives");
});

test("belts crossing: one hop each, or one long hop where they're close", () => {
  const arcs = (hops) => (segPath({ x1: 0, y1: 10, x2: 200, y2: 10, hops }).match(/A/g) ?? []).length / 2;
  assert.deepEqual([arcs([]), arcs([50]), arcs([50, 120]), arcs([50, 60])], [0, 1, 2, 1]);
});

test("a splitter build: numbered along the flow, steps that match it", () => {
  const b = build(belts(240, 135), belts(180, 120, 75), { item: "IronIngot", belt: 5 });
  assert.equal(b.error, null);
  assert.deepEqual(b.got.map((g) => [g.share, g.rate]), [["12/25", 180], ["8/25", 120], ["1/5", 75]]);
  // A piece never has a higher number than one of its own kind that it feeds.
  for (const e of b.edges) { const p = b.joints.get(e.from), q = b.joints.get(e.to); if (p && q && !e.loop && p.split === q.split) assert.ok(p.no < q.no, `${p.name} feeds ${q.name}`); }
  const list = steps(b);
  assert.equal(list.length, b.splitters + b.mergers);
  assert.match(list[0].text, /from b1\. Sends .* to /);
  assert.equal(fraction(3, 3), "all");
  // Pipes have junctions, not splitters, and no belt limit.
  const w = build(belts(500), belts(1, 1), { item: "Water", belt: 0 });
  assert.ok(w.liquid && [...w.joints.values()].every((j) => j.name.startsWith("Junction")));
  assert.ok(w.busiest <= G.PIPES.at(-1).rate);
});

test("rates too fine to split exactly: still a build, and it says how far off", () => {
  const b = build(belts(100), belts(33.333333, 33.333334, 20.123457, 13.209876), { item: "IronIngot", belt: 5 });
  assert.equal(b.error, null);
  const asks = [33.333333, 33.333334, 20.123457, 13.209876];
  const worst = Math.max(...b.got.map((g, i) => Math.abs(g.rate - asks[i])));
  assert.ok(worst < 0.11, `off by ${worst}`);
  if (worst > 5e-4) near(b.off, worst, 1e-3); else assert.equal(b.off, 0);
});

test("a big build draws equal branches once, opens them on request, and loses none", () => {
  const b = build(belts(1200), Array.from({ length: 72 }, () => ({ label: "Constructor", group: "72 Screw", rate: 1 })), { item: "IronRod", belt: 5 });
  assert.ok(b.joints.size > GROUP_PAST);
  const d = drawn(b), ids = new Set(d.joints.map((j) => j.id));
  assert.ok(d.joints.length < b.joints.size && d.more.size > 0);
  for (const e of d.edges) for (const end of [e.from, e.to]) assert.ok(!b.joints.has(end) || ids.has(end), "no belt ends at a piece that isn't drawn");
  const first = [...d.more.keys()][0];
  assert.ok(drawn(b, new Set([first])).joints.length > d.joints.length);
  const open = new Set();
  for (let i = 0; i < 20; i++) { const x = drawn(b, open); if (!x.more.size) break; for (const k of x.more.keys()) open.add(k); }
  assert.equal(drawn(b, open).joints.length, b.joints.size);
  assert.equal(steps(b).length, b.joints.size, "the list always has every piece");
});

test("belt names say how many it takes", () => {
  assert.equal(beltFor("IronOre", 1262, 1200).text, "2 × Mk.6");
  assert.equal(beltFor("IronOre", 60, 1200).text, "Mk.1");
  assert.equal(beltFor("Water", 500, 60).liquid, true);
});

test("the font inside saved SVGs is the page's own (npm run font after changing it)", async () => {
  const file = fs.readFileSync(new URL("../assets/fonts/encode-sans-latin-standard-normal.woff2", import.meta.url));
  assert.ok((await import("../js/font.js")).default === file.toString("base64"));
});

test("belts: one that runs straight across has no step in it", () => {
  // The symbols' own ports fall between pixels at the sheet's sizes.
  const at = (x, ys, h) => () => ys.map((y) => [x, y * h]);
  for (const h of [57.5, 67.5, 73.4]) {
    const nodes = [{ id: "s", first: true, w: 0, h: 120, outs: () => [[0, 93.5]] },
      { id: "a", w: 100, h, ins: at(0, [0.68], h), outs: at(100, [0.68], h) },
      { id: "b", w: 100, h, ins: at(0, [0.27, 0.73], h), outs: at(100, [0.5], h) },
      { id: "c", w: 100, h, ins: at(0, [0.68], h), outs: at(100, [0.68], h) },
      { id: "o", last: true, w: 0, h: 70, ins: () => [[0, 34.5]] }];
    const net = (from, ...to) => ({ from, to: to.map((node) => ({ node, key: from + node, rate: 10 })) });
    const L = sheetLayout(nodes, [net("s", "a", "c"), net("a", "b"), net("c", "b"), net("b", "o")], { W: 1200, H: 500, width: (t) => t.length * 8 });
    const steps = L.segs.filter((s) => s.x1 === s.x2 && Math.abs(s.y1 - s.y2) < 3);
    assert.deepEqual(steps.map((s) => [s.net.from, s.y1, s.y2]), [], `symbols ${h} high`);
    assert.ok(L.segs.every((s) => s.x1 === s.x2 || s.y1 === s.y2));
  }
});

test("line order: each after everything that feeds it, except round a loop", () => {
  const r = plan(ask({ targets: [{ item: "SpaceElevatorPart_9", rate: 20 }] })), flow = flowOf(r), at = new Map([...flow.lines.keys()].map((id, i) => [id, i]));
  assert.equal(at.size, r.lines.length, "every line once");
  const back = flow.nets.flatMap((n) => n.to.filter((t) => at.has(n.from) && at.has(t.node) && at.get(t.node) <= at.get(n.from)).map((t) => `${n.from} to ${t.node}`));
  assert.deepEqual(back, ["m:AluminumScrap to m:AluminaSolution"], "only the water that goes round again runs backwards");
});

test("belts turning in one gap: two never lie on the same line", () => {
  // Real builds, at the sizes the page gives them: 24 px pieces and an edge block per output.
  const spread = (x) => (k) => Array.from({ length: k }, (_, i) => [x, k === 1 ? 12 : 4 + (16 * i) / (k - 1)]);
  for (const outs of [[50, 122.5, 60], [60, 50, 122.5], [180, 120, 75], [3, 4, 5], [7, 11, 13, 17]]) for (const H of [380, 450, 520, 640]) {
    const D = drawn(build(belts(outs.reduce((a, b) => a + b)), belts(...outs), { item: "IronRod", belt: 5 })), side = (k, y) => (n) => Array.from({ length: n }, (_, i) => [0, y + i * 13]);
    const nodes = [{ id: "src:0", first: true, w: 0, h: 80, outs: side(0, 46) }, ...D.joints.map((j) => ({ id: j.id, w: 24, h: 24, ins: spread(0), outs: spread(24) })), ...outs.map((_, i) => ({ id: "out:" + i, last: true, w: 0, h: 107, gap: 6, ins: side(0, 42) }))];
    const nets = D.edges.map((e) => ({ id: e.key, from: e.from, rate: e.rate, to: [{ key: e.key, node: e.to, rate: e.rate }] }));
    const L = sheetLayout(nodes, nets, { W: 772, H, padT: 44, padB: 30, x0: 20, x0Max: 40, track: 12, stub: 14, arrow: 20, maxPitch: 260, gutter: 48, gapY: 24, gaps: [36, 24], right: 50, width: (t) => t.length * 8 });
    const flat = L.segs.filter((s) => s.y1 === s.y2).map((s) => [s.keys.join(), Math.min(s.x1, s.x2), Math.max(s.x1, s.x2), s.y1]);
    for (const a of flat) for (const b of flat) if (a[0] < b[0]) assert.ok(Math.abs(a[3] - b[3]) >= 3 || Math.min(a[2], b[2]) - Math.max(a[1], b[1]) < 1, `${outs} at ${H}: ${a} over ${b}`);
  }
});
