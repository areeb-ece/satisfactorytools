// The maths behind every tool, checked against numbers worked out by hand from the
// game's recipes (and, for the solver, small problems with known answers).
import test from "node:test";
import assert from "node:assert/strict";
import { minimize } from "../js/lib/lp.js";
import * as G from "../js/lib/game.js";
import { plan, distribution } from "../js/lib/planner.js";
import { baseRate, machineAt, layouts, fillLast } from "../js/lib/machines.js";
import { extractor, well, clockForCap, forTarget as minersFor } from "../js/lib/extract.js";
import { burn, forTarget, fromSupply, geothermal } from "../js/lib/power.js";
import { toWeights, splitPlan, network, rational, balance } from "../js/lib/belts.js";
import { flowOf, lineId, machineCount } from "../js/lib/flow.js";
import { sheetLayout } from "../js/lib/sheetlayout.js";
import { build } from "../js/split.js";
import { train, carsFor, drone } from "../js/lib/logistics.js";
import { couponCost, schedule, pointsPerMinute } from "../js/lib/sink.js";
import { totals } from "../js/lib/milestones.js";
import { compare } from "../js/lib/compare.js";
import { readPlan } from "../js/lib/saved.js";

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);
const R = G.recipeById;

test("simplex: known optima, infeasible problems", () => {
  // min x + y  s.t. x + 2y ≥ 4, 3x + y ≥ 6  →  (1.6, 1.2)
  let s = minimize(2, [1, 1], [{ a: { 0: 1, 1: 2 }, op: ">=", rhs: 4 }, { a: { 0: 3, 1: 1 }, op: ">=", rhs: 6 }]);
  assert.equal(s.status, "optimal");
  near(s.x[0], 1.6); near(s.x[1], 1.2); near(s.value, 2.8);
  // min 2x + y  s.t. x + y = 3, x ≥ 1  →  (1, 2)
  s = minimize(2, [2, 1], [{ a: { 0: 1, 1: 1 }, op: "=", rhs: 3 }, { a: { 0: 1 }, op: ">=", rhs: 1 }]);
  near(s.x[0], 1); near(s.x[1], 2);
  // a ≤ cap that binds
  s = minimize(2, [0, 1], [{ a: { 0: 1, 1: 1 }, op: ">=", rhs: 10 }, { a: { 0: 1 }, op: "<=", rhs: 4 }]);
  near(s.x[0], 4); near(s.x[1], 6);
  assert.equal(minimize(1, [1], [{ a: { 0: 1 }, op: "<=", rhs: 1 }, { a: { 0: 1 }, op: ">=", rhs: 2 }]).status, "infeasible");
});

test("planner: 60 Iron Plate/min", () => {
  const r = plan({ targets: [{ item: "IronPlate", rate: 60 }], recipes: G.defaultRecipes() });
  assert.equal(r.status, "ok");
  assert.deepEqual(r.raw.map((x) => [x.item, x.rate]).map(([i, n]) => [i, Math.round(n * 1e6) / 1e6]), [["OreIron", 90]]);
  assert.deepEqual(r.lines.map((L) => [L.recipe.id, L.built, Math.round(L.clock * 1e6) / 1e6]), [["IngotIron", 3, 1], ["IronPlate", 3, 1]]);
  near(r.power, 24);
  assert.deepEqual(r.machines, { SmelterMk1: 3, ConstructorMk1: 3 });
});

test("planner: several products share one ingot line, rationed by need", () => {
  const targets = [{ item: "ModularFrame", rate: 10 }, { item: "Rotor", rate: 10 }, { item: "IronPlateReinforced", rate: 5 }];
  const r = plan({ targets, recipes: G.defaultRecipes() });
  // By hand: 20 RIP, 10 rotors and 10 frames need 120 plates, 232.5 rods (122.5 of them for 490 screws).
  near(r.raw[0].rate, 412.5);
  assert.equal(r.lines.filter((L) => L.recipe.id === "IngotIron").length, 1);
  const ingots = distribution(r, "IronIngot");
  near(ingots.reduce((s, c) => s + c.share, 0), 1);
  near(ingots.find((c) => c.line?.recipe.id === "IronPlate").rate, 180);
  near(ingots.find((c) => c.line?.recipe.id === "IronRod").rate, 232.5);
  // Reinforced plates: 15/min go into frames, 5/min leave as a product.
  const rip = distribution(r, "IronPlateReinforced");
  near(rip.find((c) => c.kind === "target").rate, 5);
  near(rip.find((c) => c.kind === "line").rate, 15);
  // Every flow out of a line adds up to what that line makes.
  for (const L of r.lines) for (const [it, made] of L.out) {
    near(r.flows.filter((f) => f.from.line === L && f.item === it).reduce((s, f) => s + f.rate, 0), made, 1e-5);
  }
  // Lines are listed from raw materials towards the products.
  assert.equal(r.lines[0].recipe.id, "IngotIron");
  assert.equal(r.lines.at(-1).recipe.id, "ModularFrame");
});

test("planner: inputs, caps, byproducts, objectives", () => {
  const targets = [{ item: "ModularFrame", rate: 10 }, { item: "Rotor", rate: 10 }, { item: "IronPlateReinforced", rate: 5 }];
  let r = plan({ targets, inputs: [{ item: "IronIngot", rate: 100 }], recipes: G.defaultRecipes() });
  near(r.raw.find((x) => x.item === "IronIngot").rate, 100);
  near(r.raw.find((x) => x.item === "OreIron").rate, 312.5);
  // Ore capped below what 60 plates need.
  r = plan({ targets: [{ item: "IronPlate", rate: 60 }], inputs: [{ item: "OreIron", rate: 50 }], recipes: G.defaultRecipes() });
  assert.equal(r.status, "infeasible");
  // Plastic leaves heavy oil residue over.
  r = plan({ targets: [{ item: "Plastic", rate: 60 }], recipes: G.defaultRecipes() });
  near(r.raw[0].rate, 90);
  near(distribution(r, "HeavyOilResidue").find((c) => c.kind === "surplus").rate, 30);
  // Machines rounded up and underclocked; with a 250% cap fewer machines are built.
  r = plan({ targets: [{ item: "IronPlate", rate: 50 }], recipes: G.defaultRecipes(), maxClock: 2.5 });
  assert.equal(r.lines.find((L) => L.recipe.id === "IronPlate").built, 1);
  // Every objective solves with everything turned on.
  const all = new Set(G.recipes.map((x) => x.id));
  for (const objective of Object.keys({ resources: 1, machines: 1, power: 1 })) {
    assert.equal(plan({ targets: [{ item: "Computer", rate: 5 }, { item: "SpaceElevatorPart_9", rate: 1 }], recipes: all, objective }).status, "ok");
  }
});

test("planner: says which recipe unlocks an item nothing can make", () => {
  const r = plan({ targets: [{ item: "LiquidTurboFuel", rate: 10 }], recipes: G.defaultRecipes() });
  assert.equal(r.status, "missing");
  assert.ok(r.suggest.some((x) => x.id === "Alternate_TurboBlendFuel"), r.message);
  assert.equal(plan({ targets: [], recipes: G.defaultRecipes() }).status, "empty");
});

test("machines: overclock power, shards, Somersloops", () => {
  near(G.machinePower(4, 2), 10); // double speed, 2.5× power
  assert.deepEqual([1, 1.01, 1.5, 1.51, 2.5].map(G.shardsFor), [0, 1, 1, 2, 3]);
  const plate = R.IronPlate;
  near(baseRate(plate, "IronPlate"), 20);
  near(baseRate(plate, "IronPlate", 1), 40); // a Constructor's one slot doubles it
  const m = machineAt(plate, 1, 1);
  near(m.power, 16); // and quadruples the power
  near(m.in[0][1], 30); // without eating more
  const opts = layouts(plate, "IronPlate", 100);
  assert.equal(opts[0].n, 2); near(opts[0].clock, 2.5); assert.equal(opts[0].shards, 6);
  const stock = opts.find((o) => o.n === 5);
  near(stock.clock, 1); assert.equal(stock.shards, 0);
  assert.ok(opts.every((o, i) => i === 0 || o.power < opts[i - 1].power));
  const f = fillLast(plate, "IronPlate", 50);
  assert.equal(f.full, 2); near(f.lastClock, 0.5);
});

test("extraction: miners, oil, wells, belt caps", () => {
  near(extractor("MinerMk3", "pure", 2.5).rate, 1200);
  near(extractor("MinerMk1", "impure").rate, 30);
  near(extractor("OilPump", "normal").rate, 120);
  near(extractor("WaterPump", "pure").rate, 120); // no purity on water
  near(extractor("MinerMk2", "normal", 2).power, 15 * 2.5);
  const w = well({ impure: 2, normal: 1, pure: 1 });
  near(w.rate, 240); assert.equal(w.count, 4); near(w.power, 150);
  near(clockForCap("MinerMk3", "pure", 780), 780 / 480);
  assert.deepEqual(minersFor("MinerMk2", "normal", 300), { n: 3, clock: 300 / 360 });
  assert.equal(G.carrier("OreIron", 1200).name, "Belt Mk.6");
  assert.equal(G.carrier("OreIron", 1500).count, 2);
  assert.equal(G.carrier("LiquidOil", 450).name, "Pipe Mk.2");
});

test("power: fuel, water and waste per generator", () => {
  let b = burn("GeneratorCoal", "Coal");
  near(b.fuel, 15); near(b.water, 45); near(b.mw, 75);
  b = burn("GeneratorNuclear", "NuclearFuelRod");
  near(b.fuel, 0.2); near(b.water, 240); near(b.waste.rate, 10);
  near(burn("GeneratorNuclear", "PlutoniumFuelRod").waste.rate, 1);
  near(burn("GeneratorFuel", "LiquidFuel").fuel, 20);
  near(burn("GeneratorCoal", "Coal", 2.5).mw, 187.5); // linear, unlike machines
  const coal = forTarget(1000).find((o) => o.gen === "GeneratorCoal" && o.fuel === "Coal");
  assert.equal(coal.n, 14); near(coal.fuelRate, 200); near(coal.water, 600); assert.equal(coal.extractors, 5);
  near(fromSupply("GeneratorFuel", "LiquidFuel", 100).mw, 1250);
  near(geothermal({ normal: 1, pure: 1 }).mw, 600);
});

// Follows every belt of a splitter network and checks it does exactly what it claims:
// splitters divide evenly into 2 or 3, mergers take at most 3 and lose nothing, and
// each output receives exactly its weight in 1/D shares of the input.
function verifyNetwork(weights, plan, net, inputs = 1) {
  const into = new Map(), from = new Map();
  for (const e of net.edges) {
    (into.get(e.to) ?? into.set(e.to, []).get(e.to)).push(e);
    (from.get(e.from) ?? from.set(e.from, []).get(e.from)).push(e);
  }
  const sum = (l) => (l ?? []).reduce((t, e) => t + e.parts, 0);
  let splitters = 0, mergers = 0;
  for (const n of net.nodes) {
    const i = into.get(n.id) ?? [], o = from.get(n.id) ?? [];
    if (n.kind === "split") {
      splitters++;
      assert.equal(i.length, 1);
      assert.ok(n.ways === 2 || n.ways === 3);
      assert.equal(o.length, n.ways);
      for (const e of o) assert.equal(e.parts * n.ways, i[0].parts, "splitter divides evenly");
    } else if (n.kind === "merge") {
      mergers++;
      assert.ok(i.length >= 2 && i.length <= 3, "merger takes 2–3 belts");
      assert.equal(o.length, 1);
      near(o[0].parts, sum(i), 1e-12);
    } else if (n.kind === "out") {
      assert.equal(sum(i), weights[n.out], `output ${n.out} gets exactly its weight`);
    } else if (n.kind === "in") assert.equal(i.length, 0);
  }
  assert.equal(splitters, plan.splitters);
  assert.equal(mergers, plan.mergers + Math.ceil((inputs - 1) / 2), "mergers: the plan's, plus any to join several inputs");
  const ins = net.nodes.filter((n) => n.kind === "in").map((n) => sum(from.get(n.id)));
  near(ins.reduce((t, x) => t + x, 0), plan.D, 1e-12);
}

test("belts: exact weights for any ratio", () => {
  assert.deepEqual(toWeights([180, 120, 75]).weights, [12, 8, 5]);
  assert.deepEqual(toWeights([22.5, 22.5, 45]).weights, [1, 1, 2]);
  assert.deepEqual(toWeights([1234, 63, 17]).weights, [1234, 63, 17]);
  assert.deepEqual(toWeights([0.1, 0.2, 0.7]).weights, [1, 2, 7]);
  assert.deepEqual(toWeights(["12.75", "0.25"]).weights, [51, 1]);
  assert.deepEqual(toWeights([30, 14.53125]).weights, [64, 31]);
  assert.deepEqual(rational(825 / 28), [825n, 28n]);
});

test("belts: every splitter network is exact, 1234:63:17 included", () => {
  const parts = (t, acc = {}) => (t.children ? t.children.forEach((c) => parts(c, acc)) : (acc[t.out] = (acc[t.out] ?? 0) + t.parts), acc);
  const cases = [[1, 1], [1, 1, 1], [2, 1], [3, 2], [5, 4], [2, 7], [1, 1, 1, 1, 1], [12, 8, 5], [3, 4], [7], [1234, 63, 17],
    [999983, 1], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], [...Array(6).fill(64), ...Array(16).fill(31)]];
  let seed = 3;
  const rnd = (n) => 1 + ((seed = (seed * 48271) % 2147483647) % n);
  for (let k = 0; k < 40; k++) cases.push(Array.from({ length: 2 + (k % 6) }, () => rnd(k < 20 ? 20 : 5000)));
  for (const w of cases) {
    const p = splitPlan(w);
    const got = parts(p.tree);
    w.forEach((x, i) => assert.equal(got[i] ?? 0, x, `weights ${w}`));
    assert.equal(got[w.length] ?? 0, p.loop);
    assert.equal(p.N, p.D + p.loop);
    let n = p.N;
    while (n % 2 === 0) n /= 2;
    while (n % 3 === 0) n /= 3;
    assert.ok(n === 1 || w.length === 1, "N = 2^a·3^b (one output needs no splitter at all)");
    verifyNetwork(w, p, network(w, p));
    verifyNetwork(w, p, network(w, p, [3, 1, 2]), 3); // three uneven input belts merged first
  }
  assert.equal(splitPlan([1, 1]).splitters, 1);
  assert.equal(splitPlan([1, 1, 1]).loop, 0);
  assert.equal(splitPlan([1, 1, 1, 1, 1]).loop, 1); // 5 → split 6, loop one back
  const big = splitPlan([1234, 63, 17]);
  assert.equal(big.D, 1314);
  assert.ok(big.splitters + big.mergers < 40, "and it stays a reasonable build");
});

// The same check for a whole balancer (several inputs): amounts are exact fractions
// (num/den units), so they're compared with BigInt cross-multiplication. No belt may
// carry more than the limit, and the build has exactly the pieces the search counted.
const gcdN = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
function verifyBalance(r) {
  const B = (x) => BigInt(x);
  const into = new Map(), from = new Map();
  for (const e of r.edges) {
    (into.get(e.to) ?? into.set(e.to, []).get(e.to)).push(e);
    (from.get(e.from) ?? from.set(e.from, []).get(e.from)).push(e);
  }
  const sum = (l) => (l ?? []).reduce(([n, d], e) => [n * B(e.den) + B(e.num) * d, d * B(e.den)], [0n, 1n]);
  const eq = ([a, b], [c, d]) => a * d === c * b;
  let splitters = 0, mergers = 0;
  const got = { in: r.A.map(() => [0n, 1n]), out: r.B.map(() => [0n, 1n]) };
  const add = ([a, b], [c, d]) => [a * d + c * b, b * d];
  for (const e of r.edges) assert.ok(e.num / e.den <= r.cap * (1 + 1e-9), `belt over the limit: ${e.num / e.den} > ${r.cap}`);
  for (const n of r.nodes) {
    const i = into.get(n.id) ?? [], o = from.get(n.id) ?? [];
    if (n.kind === "split") {
      splitters++;
      assert.equal(i.length, 1);
      assert.ok(n.ways === 2 || n.ways === 3);
      assert.equal(o.length, n.ways);
      for (const e of o) assert.ok(eq([B(e.num) * B(n.ways), B(e.den)], [B(i[0].num), B(i[0].den)]), "splitter divides evenly");
    } else if (n.kind === "merge") {
      mergers++;
      assert.ok(i.length >= 2 && i.length <= 3, "merger takes 2–3 belts");
      assert.equal(o.length, 1);
      assert.ok(eq(sum(i), sum(o)), "merger loses nothing");
    } else if (n.kind === "out") {
      assert.equal(i.length, 1, "an output belt comes from one belt");
      got.out[n.index] = add(got.out[n.index], sum(i));
    } else if (n.kind === "in") {
      assert.equal(i.length, 0);
      assert.ok(eq(sum(o), [B(n.amount), 1n]), `input belt ${n.id} all goes somewhere`);
      got.in[n.index] = add(got.in[n.index], sum(o));
    }
  }
  r.B.forEach((b, j) => assert.ok(eq(got.out[j], [B(b), 1n]), `output ${j} gets exactly its share`));
  r.A.forEach((a, j) => assert.ok(eq(got.in[j], [B(a), 1n]), `input ${j} is all used`));
  for (const b of r.outBelts) assert.ok(b.num / b.den <= r.cap * (1 + 1e-9), "output belts fit");
  assert.equal(splitters, r.splitters);
  assert.equal(mergers, r.mergers);
  assert.equal(splitters + mergers, r.cost, "the build has the pieces the search counted");
  assert.equal(r.A.reduce((a, b) => a + b, 0), r.U);
  assert.equal(r.B.reduce((a, b) => a + b, 0), r.U);
}

test("balance: several inputs of any rates, any output ratio, exact", () => {
  const cases = [
    [[100, 50], [75, 75]], [[60, 60, 60], [90, 90]], [[480, 270, 120, 60], [1, 1, 1]],
    [[1234], [1234, 63, 17]], [[700, 614], [1234, 63, 17]], [[45.5, 13.25, 7], [3, 2]],
    [[1, 2, 3, 4, 5], [5, 4, 3, 2, 1]], [[29.4642857142857, 29.4642857142857, 29.4642857142857], [30, 30, 28.39285714285714]],
    [[10, 20, 30], [60]], // a plain merge
  ];
  let seed = 11;
  const rnd = (n) => 1 + ((seed = (seed * 48271) % 2147483647) % n);
  for (let k = 0; k < 30; k++) cases.push([Array.from({ length: 1 + (k % 4) }, () => rnd(900)), Array.from({ length: 1 + ((k + 1) % 5) }, () => rnd(50))]);
  for (const [ins, outs] of cases) verifyBalance(balance(ins, outs));
  // Matching inputs and outputs go straight through, with nothing to build.
  const direct = balance([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]);
  assert.equal(direct.strategy, "route");
  assert.equal(direct.splitters + direct.mergers, 0);
  // Outputs that don't add up to the input are a ratio of it.
  const r = balance([300], [1, 2]);
  assert.deepEqual([r.B[0] * 2, r.B[1]], [r.B[1], r.B[1]]);
  // A merged belt that won't fit (two 1000/min inputs, one belt max 1200) isn't chosen.
  const big = balance([1000, 1000], [1, 1, 1, 1], { capacity: 1200 });
  assert.equal(big.strategy, "route");
  verifyBalance(big);
});

test("balance: the fewest splitters and mergers, every belt within the limit", () => {
  // Merging every input first isn't always best: 135 + 45 make 180, and 240 halves into 120 + 120.
  const a = balance([240, 135, 45], [180, 120, 120]);
  verifyBalance(a);
  assert.equal(a.cost, 2);
  // Sometimes it is: two 60s into three 40s are one merger and one splitter.
  const b = balance([60, 60], [40, 40, 40]);
  assert.deepEqual([b.cost, b.strategy], [2, "merge"]);
  // Inputs that add up to an output just merge into it.
  const c = balance([100, 200, 300, 400, 500, 600], [700, 800, 600]);
  assert.deepEqual([c.splitters, c.mergers], [0, 2]);
  // Over the limit: 900/min with Mk.3 belts (270) comes in on four belts, and each output
  // gets two of them; nothing else to build.
  const d = balance([900], [450, 450], { capacity: 270 });
  verifyBalance(d);
  assert.deepEqual([d.inBelts.length, d.outBelts.length, d.cost], [4, 4, 0]);
  // A full belt whose split needs a loop is halved first, so the loop fits.
  const e = balance([1200], [1, 1, 1, 1, 1], { capacity: 1200 });
  verifyBalance(e);
  assert.equal(e.groups[0].pre, 2);
  // A merged belt that won't fit isn't built: 1000 + 1000 on Mk.6 split on their own.
  const f = balance([1000, 1000], [1, 1, 1, 1], { capacity: 1200 });
  assert.deepEqual([f.strategy, f.cost], ["route", 2]);
  // Random inputs, outputs and belt limits: every belt fits, every output is exact.
  let seed = 23;
  const rnd = (n) => 1 + ((seed = (seed * 48271) % 2147483647) % n);
  const caps = [60, 120, 270, 480, 780, 1200];
  for (let k = 0; k < 40; k++) {
    const ins = Array.from({ length: 1 + (k % 4) }, () => 15 * rnd(40));
    const outs = Array.from({ length: 1 + ((k + 2) % 5) }, () => rnd(12));
    verifyBalance(balance(ins, outs, { capacity: caps[k % caps.length] }));
  }
});

// The planner's default factory, whose numbers several tests share.
const example = () => plan({ targets: [{ item: "ModularFrame", rate: 10 }, { item: "Rotor", rate: 10 }, { item: "IronPlateReinforced", rate: 5 }], recipes: G.defaultRecipes() });
// Every machine making something in the plan, and every machine or product taking it.
const perMachine = (r, item) => {
  const e = r.balance.get(item), each = (l) => l.flatMap((x) => (x.kind === "line" ? Array(x.line.built).fill(x.rate / x.line.built) : [x.rate]));
  const belts = (l) => each(l).map((rate) => ({ label: "", rate }));
  return [belts(e.producers), belts(e.consumers)];
};

test("the plan as a sheet: a line per recipe, belts that add up, exact splits for every machine", () => {
  const r = example(), flow = flowOf(r);
  assert.equal(flow.lines.size, r.lines.length);
  assert.equal(machineCount(r), r.lines.reduce((t, L) => t + L.built, 0));
  assert.equal(machineCount(r), 61);
  // Everything a line makes leaves it, and everything it takes arrives.
  for (const L of r.lines) for (const [item, n] of L.out) near(flow.nets.filter((x) => x.from === lineId(L) && x.item === item).reduce((t, x) => t + x.to.reduce((a, y) => a + y.rate, 0) + x.spare, 0), n, 1e-9);
  for (const L of r.lines) for (const [item, n] of L.in) near(flow.nets.filter((x) => x.item === item).flatMap((x) => x.to).filter((t) => t.node === lineId(L)).reduce((t, x) => t + x.rate, 0), n, 1e-9);
  // Iron ingots: 14 smelters merge, then split between 6 plate and 16 rod constructors.
  const [ins, outs] = perMachine(r, "IronIngot");
  assert.equal(ins.length, 14);
  assert.equal(outs.length, 22);
  near(ins.reduce((t, x) => t + x.rate, 0), 412.5, 1e-9);
  const bp = balance(ins.map((x) => x.rate), outs.map((x) => x.rate), { rel: 1e-7 });
  verifyBalance(bp);
  const g0 = bp.B.reduce((a, b) => gcdN(a, b), 0);
  assert.deepEqual([...new Set(bp.B.map((b) => b / g0))].sort((a, b) => b - a), [64, 31]);
  assert.deepEqual([bp.B.filter((b) => b / g0 === 64).length, bp.B.filter((b) => b / g0 === 31).length], [6, 16]);
  // The build that's drawn says the same, and nothing is lost in any splitter or merger.
  const b = build(ins, outs, { item: "IronIngot", belt: 5, tol: 1e-7 });
  assert.equal(b.off, 0);
  assert.deepEqual([...new Set(b.got.map((x) => x.share))].sort(), ["31/880", "4/55"]);
  for (const id of b.joints.keys()) near(b.edges.filter((e) => e.to === id).reduce((t, e) => t + e.rate, 0), b.edges.filter((e) => e.from === id).reduce((t, e) => t + e.rate, 0), 1e-9);
  // One machine to one machine needs no splitter: a direct belt.
  assert.equal(build([{ label: "", rate: 30 }], [{ label: "", rate: 30 }], { item: "IronIngot", belt: 5 }).joints.size, 0);
});

test("the fastest belt you can build: belt sizes and the planner's splitter builds stay within it", () => {
  assert.equal(G.carrier("IronOre", 412.5).name, "Belt Mk.4");
  assert.deepEqual([G.carrier("IronOre", 412.5, 270).name, G.carrier("IronOre", 412.5, 270).count], ["Belt Mk.3", 2]);
  assert.deepEqual([G.carrier("IronOre", 30, 60).name, G.carrier("IronOre", 30, 60).count], ["Belt Mk.1", 1]);
  assert.equal(G.carrier("Water", 500, 60).name, "Pipe Mk.2", "pipes aren't belts");
  const r = example(), divided = flowOf(r).nets.filter((n) => n.to.length > 1 && !n.liquid);
  assert.ok(divided.length >= 3);
  for (const net of divided) {
    const ins = [{ label: "", rate: net.rate }], outs = net.to.map((t) => ({ label: "", rate: t.rate }));
    for (const [i, o] of [[ins, outs], perMachine(r, net.item)]) {
      verifyBalance(balance(i.map((x) => x.rate), o.map((x) => x.rate), { rel: 1e-7, capacity: 270 }));
      const b = build(i, o, { item: net.item, belt: 2, tol: 1e-7 });
      assert.equal(b.error, null);
      assert.ok(b.busiest <= 270 + 1e-6, `${net.item}: every belt within Mk.3`);
      assert.equal(b.busiest, Math.max(...b.edges.map((e) => e.rate)));
    }
  }
});

test("sheet layout: columns left to right, no overlapping symbols, loops routed underneath", () => {
  const ports = (x, h) => (n) => Array.from({ length: n }, (_, i) => [x, (h * (i + 1)) / (n + 1)]);
  const check = (nodes, nets) => {
    const S = sheetLayout(nodes, nets, { W: 1400, H: 700, width: (t) => t.length * 8 }), all = nodes.map((n) => ({ ...n, ...S.pos.get(n.id) })), at = new Map(all.map((n) => [n.id, n]));
    const loops = new Set(S.segs.filter((s) => s.loop).map((s) => s.net.id));
    for (const net of nets) if (!loops.has(net.id)) for (const t of net.to) assert.ok(at.get(net.from).x + at.get(net.from).w < at.get(t.node).x, `${net.from} → ${t.node} runs left to right`);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!overlap, `${a.id} overlaps ${b.id}`);
    }
    const right = Math.max(...all.map((n) => n.x));
    assert.ok(all.filter((n) => n.last).every((n) => n.x === right), "products at the right edge");
    // Belts only ever run level or upright.
    for (const s of S.segs) assert.ok(s.x1 === s.x2 || s.y1 === s.y2, "square belts");
    return { S, all, loops };
  };
  const sheet = (r) => { const flow = flowOf(r); return [[...flow.sources.map((s) => ({ id: "src:" + s.item, first: true, w: 0, h: 120, outs: ports(0, 120) })), ...[...flow.lines.keys()].map((id) => ({ id, w: 96, h: 110, ins: ports(0, 60), outs: ports(96, 60) })), ...flow.products.map((p) => ({ id: "out:" + p, last: true, w: 0, h: 76, ins: ports(0, 76) }))], flow.nets]; };
  check(...sheet(example()));
  check(...sheet(plan({ targets: [{ item: "ModularFrameHeavy", rate: 5 }, { item: "Computer", rate: 5 }], recipes: G.defaultRecipes() })));
  // A loop (a splitter's loop-back belt) is drawn as a bus below everything else.
  const b = build([{ label: "", rate: 100 }], Array.from({ length: 5 }, () => ({ label: "", rate: 20 })), { item: "IronIngot", belt: 5 });
  assert.equal(b.edges.filter((e) => e.loop).length, 1);
  const nodes = [{ id: "src:0", first: true, w: 0, h: 40, outs: ports(0, 40) }, ...[...b.joints.keys()].map((id) => ({ id, w: 24, h: 24, ins: ports(0, 24), outs: ports(24, 24) })), ...b.outs.map((_, i) => ({ id: "out:" + i, last: true, w: 0, h: 40, ins: ports(0, 40) }))];
  const { S, all, loops } = check(nodes, b.edges.map((e) => ({ id: e.key, from: e.from, item: "IronIngot", rate: e.rate, spare: 0, to: [{ key: e.key, node: e.to, rate: e.rate }] })));
  assert.equal(loops.size, 1);
  const lowest = Math.max(...all.filter((n) => n.w).map((n) => n.y + n.h));
  assert.ok(S.segs.some((s) => s.loop && s.y1 === s.y2 && s.y1 > lowest), "bus runs under the symbols");
});

test("logistics: trains and drones", () => {
  const t = train({ item: "IronPlate", cars: 1, travel: 120 });
  near(t.load, 6400); near(t.round, 174.16); near(t.rate, (6400 / 174.16) * 60);
  assert.equal(train({ item: "LiquidOil", cars: 2, travel: 60 }).load, 4800);
  assert.equal(carsFor({ item: "IronPlate", target: 5000, travel: 120 }).cars, 3);
  const d = drone({ item: "IronPlate", km: 3, overhead: 50, batteries: 7 });
  near(d.round, 130); near(d.rate, 1800 * 60 / 130); near(d.batteries, 7 * 60 / 130);
});

test("sink: coupon curve", () => {
  assert.deepEqual([1, 2, 3, 4, 6, 7, 9, 10].map(couponCost), [500, 500, 500, 1250, 1250, 2000, 2000, 3250]);
  assert.equal(couponCost(3000), 249501250);
  assert.equal(couponCost(5000), 249501250);
  near(pointsPerMinute([{ item: "IronPlate", rate: 100 }, { item: "Water", rate: 100 }]).total, 600);
  const s = schedule(500, 0, 0, 4);
  assert.deepEqual(s.map((x) => x.minutes), [1, 2, 3, 5.5]);
});

test("milestones: totals with the Space Elevator multiplier", () => {
  const t = totals(new Set(["Tutorial1", "phase:1"]), 2);
  assert.deepEqual(t, [{ item: "SpaceElevatorPart_1", amount: 100 }, { item: "IronRod", amount: 10 }]);
});

test("compare: every iron ingot recipe, per ingot", () => {
  const rows = compare("IronIngot", G.defaultRecipes());
  const std = rows.find((r) => r.recipe.id === "IngotIron");
  near(std.raw.OreIron, 1);
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.ok));
});

test("power: only the three swinging machines use a recipe's own power", () => {
  const swings = new Set(["HadronCollider", "Converter", "QuantumEncoder"]);
  for (const r of G.recipes) {
    assert.ok(G.basePower(r) > 0, `${r.name} draws power`);
    assert.equal(!!r.pw, swings.has(r.b), `${r.name} in ${r.b}`);
  }
  assert.equal(G.basePower(R.SingularityCell), 55); // Manufacturer
  assert.equal(G.basePower(R.SpaceElevatorPart_11), 55); // Ballistic Warp Drive, Manufacturer
  assert.equal(G.basePower(R.SpaceElevatorPart_10), 75); // Biochemical Sculptor, Blender
});

test("clocks: nothing is told to run below the game's 1%", () => {
  const L = plan({ targets: [{ item: "IronPlate", rate: 0.05 }], recipes: G.defaultRecipes() }).lines;
  assert.ok(L.length && L.every((l) => l.clock === 0.01 && l.built === 1));
  near(L.find((l) => l.recipe.id === "IronPlate").power, G.machinePower(4, 0.01));
  near(L.find((l) => l.recipe.id === "IronPlate").out[0][1], 0.05); // what the plan needs is unchanged
  const half = plan({ targets: [{ item: "IronPlate", rate: 10 }], recipes: G.defaultRecipes() }).lines;
  near(half.find((l) => l.recipe.id === "IronPlate").clock, 0.5);
  const one = layouts(R.IronPlate, "IronPlate", 0.05);
  assert.deepEqual(one.map((o) => [o.n, o.clock]), [[1, 0.01]]);
  assert.equal(fillLast(R.IronPlate, "IronPlate", 20.05).lastClock, 0.01);
  assert.equal(minersFor("MinerMk2", "normal", 0.5).clock, 0.01);
  assert.ok(forTarget(1).every((o) => o.clock >= 0.01));
});

test("compare: a raw resource is made by the recipe, not dug up", () => {
  const rows = compare("OreIron", G.defaultRecipes(), 10);
  assert.ok(rows.length);
  for (const r of rows.filter((x) => x.ok)) {
    assert.ok(r.machines > 0 && r.power > 0, r.recipe.name);
    assert.ok(!r.raw.OreIron, `${r.recipe.name} doesn't use the ore it makes`);
  }
  assert.ok(rows.some((r) => r.ok));
});

test("planner: an alternate that can't run doesn't stop a product another recipe makes", () => {
  // Distilled Silica needs Dissolved Silica, which only Quartz Purification (off here) makes.
  // The standard Silica recipe still works, so the plan must too.
  const base = G.defaultRecipes(), want = [{ item: "Silica", rate: 30 }];
  const alt = G.recipes.find((r) => r.name === "Distilled Silica").id;
  const plain = plan({ targets: want, recipes: base });
  const r = plan({ targets: want, recipes: new Set([...base, alt]) });
  assert.equal(r.status, "ok", r.message);
  assert.deepEqual(r.raw.map((x) => x.item), plain.raw.map((x) => x.item));
  near(r.raw[0].rate, plain.raw[0].rate);
  // Further down the chain as well, and with every alternate on its own.
  for (const one of G.recipes.filter((x) => x.alt)) {
    const [item] = one.out[0];
    if (plan({ targets: [{ item, rate: 10 }], recipes: base }).status !== "ok") continue;
    assert.equal(plan({ targets: [{ item, rate: 10 }], recipes: new Set([...base, one.id]) }).status, "ok", one.name);
  }
  assert.equal(plan({ targets: [{ item: "Computer", rate: 10 }], recipes: new Set([...base, alt]) }).status, "ok");
  // A target that really can't be made still says so, and names only what matters.
  const no = plan({ targets: [{ item: "LiquidTurboFuel", rate: 10 }], recipes: new Set([...base, alt]) });
  assert.equal(no.status, "missing");
  assert.ok(!no.message.includes("Dissolved Silica"), no.message);
});

test("a saved or shared plan of the wrong shape is refused or repaired, never kept as is", () => {
  const D = { targets: [{ item: "Rotor", rate: 10 }], inputs: [], alts: [], off: [], objective: "resources", maxClock: 1, belt: 5 };
  for (const bad of [5, "x", null, [], {}, { targets: 5 }, { targets: null }]) assert.equal(readPlan(bad, D), null, JSON.stringify(bad));
  const ok = (p) => readPlan({ targets: [{ item: "Motor", rate: 5 }], ...p }, D);
  assert.deepEqual(ok({}).targets, [{ item: "Motor", rate: 5 }]);
  assert.deepEqual(ok({ inputs: null, alts: null, off: 7 }), ok({}));
  assert.deepEqual(ok({ targets: [null, { item: "Nope", rate: 1 }, { item: "constructor", rate: 1 }, { item: "Motor", rate: 5 }] }).targets, [{ item: "Motor", rate: 5 }]);
  for (const c of [0, -1, 1e-7, "2", null, 1e9]) assert.equal(ok({ maxClock: c }).maxClock, 1);
  for (const b of [-1, 6, 1.5, "3", null]) assert.equal(ok({ belt: b }).belt, 5);
  assert.equal(ok({ objective: "zzz" }).objective, "resources");
  assert.deepEqual(ok({ alts: ["Nope", 3, "IronPlate"] }).alts, ["IronPlate"]);
  // What a real plan can hold comes through untouched: an empty rate, an unfinished row, an empty list.
  const mine = { targets: [{ item: "Motor", rate: null }, { item: null, rate: 60 }], inputs: [{ item: "IronIngot", rate: null }, { item: "OreIron", rate: 300 }], alts: [], off: ["IronPlate"], objective: "power", maxClock: 2.5, belt: 2, tab: "totals", view: "lines", fresh: true };
  assert.deepEqual(readPlan(mine, D), mine);
  assert.deepEqual(readPlan({ targets: [] }, D).targets, []);
});

test("planner: a limit on an ore is only a limit, not free ore", () => {
  // With the alternates on, the cheapest Motor uses little iron. Saying "at most 5,000 iron"
  // leaves room to spare, so the plan must stay the cheapest one.
  const all = new Set(G.recipes.filter((r) => !G.isConversion(r)).map((r) => r.id));
  const solids = (r) => r.raw.filter((x) => x.item !== "Water").reduce((t, x) => t + x.rate, 0);
  for (const item of ["Motor", "ModularFrame"]) {
    const free = plan({ targets: [{ item, rate: 10 }], recipes: all });
    for (const ore of ["OreIron", "OreCopper"]) {
      const capped = plan({ targets: [{ item, rate: 10 }], inputs: [{ item: ore, rate: 5000 }], recipes: all });
      near(solids(capped), solids(free), 1e-4);
    }
  }
  // A limit that does bind still binds, and something you already have is still used first.
  const r = plan({ targets: [{ item: "Motor", rate: 10 }], inputs: [{ item: "OreIron", rate: 5 }], recipes: all });
  assert.ok(r.status === "ok" && r.raw.find((x) => x.item === "OreIron").rate <= 5 + 1e-6);
  const have = plan({ targets: [{ item: "IronPlate", rate: 20 }], inputs: [{ item: "IronIngot", rate: 12 }], recipes: G.defaultRecipes() });
  near(have.raw.find((x) => x.item === "IronIngot").rate, 12);
});
