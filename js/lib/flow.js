// A solved plan as the flow sheet sees it: production lines, what comes in, what leaves,
// and one net of belts per thing a line makes. Also the plan's own diagnosis when it can't
// be made. Pure, no DOM.
import { plan } from "./planner.js";
import { backEdges } from "./sheetlayout.js";
import { D, recipes as ALL, recipeById, recipesMaking, carrier, isLiquid, items, buildings } from "./game.js";

export const lineId = (L) => "m:" + L.recipe.id;
export const mainItem = (L) => L.recipe.out[0][0];
const nodeOf = (end, item) => (end.kind === "line" ? lineId(end.line) : end.kind === "target" ? "out:" + item : end.kind === "surplus" ? "spare" : "src:" + item);

/** The lines so that each comes after everything that feeds it, loops aside. */
export function inOrder(res) {
  const ids = res.lines.map(lineId), takers = new Map(ids.map((i) => [i, []]));
  res.flows.forEach((f, k) => { if (f.from.kind === "line" && f.to.kind === "line") takers.get(lineId(f.from.line)).push([lineId(f.to.line), k]); });
  const back = backEdges(ids, takers), waits = new Map(ids.map((i) => [i, 0])), left = new Map(res.lines.map((L) => [lineId(L), L])), out = [];
  const each = (id, d) => { for (const [to, k] of takers.get(id)) if (!back.has(k)) waits.set(to, waits.get(to) + d); };
  for (const id of ids) each(id, 1);
  while (left.size) { const id = [...left.keys()].find((i) => !waits.get(i)); out.push(left.get(id)); left.delete(id); each(id, -1); }
  return out;
}

/**
 * @returns {{ lines: Map, nets: object[], sources: object[], products: string[] }}
 *   nets: { id, from, item, rate, to: [{ key, node, rate, line?, out? }], spare } — `rate` is
 *   everything on the belt as it leaves, `spare` what nothing takes
 */
export function flowOf(res) {
  const lines = new Map(inOrder(res).map((L) => [lineId(L), L])), nets = new Map();
  for (const f of res.flows) {
    const from = nodeOf(f.from, f.item), id = from + ">" + f.item, node = nodeOf(f.to, f.item);
    if (!nets.has(id)) nets.set(id, { id, from, item: f.item, rate: 0, to: [], spare: 0, liquid: isLiquid(f.item) });
    const net = nets.get(id);
    if (node === "spare") { net.spare += f.rate; continue; }
    net.rate += f.rate;
    net.to.push({ key: id + ">" + node, node, rate: f.rate, line: f.to.line ?? null, out: f.to.kind === "target" });
  }
  return { lines, nets: [...nets.values()], sources: res.raw, products: res.targets.map((t) => t.item) };
}

/** Everything that feeds a line and everything it feeds: node ids, and the belts between. */
export function trace(flow, ids) {
  const nodes = new Set(ids), keys = new Set();
  const walk = (start, step) => { const seen = new Set(start), q = [...start]; while (q.length) for (const [key, next] of step(q.pop())) { keys.add(key); nodes.add(next); if (!seen.has(next)) { seen.add(next); q.push(next); } } };
  for (const id of ids) {
    walk([id], (n) => flow.nets.flatMap((net) => net.to.filter((t) => t.node === n).map((t) => [t.key, net.from])));
    walk([id], (n) => flow.nets.filter((net) => net.from === n).flatMap((net) => net.to.map((t) => [t.key, t.node])));
  }
  return { nodes, keys };
}

/** Where a line's output goes, biggest first: [{ line?, out?, rate, share }] for one item. */
export function shares(res, item) {
  const e = res.balance.get(item), total = e ? e.consumers.reduce((t, c) => t + c.rate, 0) : 0;
  return (e?.consumers ?? []).map((c) => ({ line: c.line, out: c.kind === "target", spare: c.kind === "surplus", rate: c.rate, share: c.rate / total })).sort((a, b) => b.rate - a.rate);
}
/** The belt or pipe a rate needs, no faster than `max`: { mark, count, liquid, text }. */
export function beltFor(item, rate, max) {
  const c = carrier(item, rate, max), mark = Number(c.name.at(-1));
  return { mark, count: c.count, liquid: isLiquid(item), name: c.name, text: (c.count > 1 ? c.count + " × " : "") + c.name.replace(/^Belt /, "") };
}
export const surpluses = (res) => [...res.balance.values()].flatMap((e) => e.consumers.filter((c) => c.kind === "surplus").map((c) => ({ item: e.item, rate: c.rate })));

/** What digs a resource up, as [extractor key, whether the node's purity counts]. */
export function extractorsFor(item) {
  if (item === "Water") return ["WaterPump"];
  if (item === "LiquidOil") return ["OilPump", "FrackingExtractor"];
  if (item === "NitrogenGas") return ["FrackingExtractor"];
  return D.extractors.MinerMk3.res.includes(item) ? ["MinerMk1", "MinerMk2", "MinerMk3"] : [];
}
const PURE = { impure: 0.5, normal: 1, pure: 2 };
/** How many extractors a source needs, from what was chosen for it ({ by, purity }). */
export function extraction(item, rate, pick = {}) {
  const list = extractorsFor(item);
  if (!list.length) return null;
  const by = list.includes(pick.by) ? pick.by : item === "LiquidOil" ? "OilPump" : list.at(-1);
  const x = D.extractors[by], purity = x.purity && PURE[pick.purity] ? pick.purity : "normal";
  return { by, purity, name: x.name, usesPurity: x.purity, list, count: Math.max(1, Math.ceil(rate / (x.rate * PURE[purity]) - 1e-9)) };
}

const solveWith = (p, over) => plan({ ...p, ...over });
/**
 * Solve a plan and, if it can't be made, say why and give the plan as it would be.
 * @param {object} p  plan()'s arguments
 * @returns {{ state: "ok"|"empty"|"limit"|"recipe", res: object|null, short?, stuck?, missing?, suggest? }}
 *   limit: `short` is [{ item, need, limit }], the one short by the largest part first, and
 *   `res` the plan with the limits lifted. recipe: `stuck` are the products nothing makes.
 */
export function evaluate(p) {
  const res = plan(p);
  if (res.status === "ok" || res.status === "empty") return { state: res.status, res: res.status === "ok" ? res : null };
  if (res.status === "missing") {
    const stuck = [...new Set(p.targets.map((t) => t.item))].filter((item) => plan({ ...p, targets: [{ item, rate: 1 }] }).status === "missing");
    const rest = p.targets.filter((t) => !stuck.includes(t.item));
    const ends = res.missing.filter((i) => !stuck.includes(i) || !recipesMaking(i).some((r) => p.recipes.has(r.id)));
    return { state: "recipe", res: rest.length ? evaluate({ ...p, targets: rest }).res : null, stuck, missing: ends.length ? ends : stuck, suggest: res.suggest };
  }
  // Limits: lift those on things dug up first, so a shortage is put down to the ore and not
  // to the parts already here, which the plan would otherwise simply take more of.
  const dug = (i) => D.resources.includes(i.item), lift = (f) => p.inputs.map((i) => (i.rate > 0 && f(i) ? { ...i, rate: 1e9 } : i));
  let free = solveWith(p, { inputs: lift(dug) });
  if (free.status !== "ok") free = solveWith(p, { inputs: lift(() => true) });
  const short = p.inputs.filter((i) => i.rate > 0).map((i) => ({ item: i.item, limit: i.rate, need: free.raw?.find((r) => r.item === i.item)?.rate ?? 0 }))
    .filter((s) => s.need > s.limit * (1 + 1e-9) + 1e-6).sort((a, b) => a.limit / a.need - b.limit / b.need);
  return { state: "limit", res: free.status === "ok" ? free : null, short };
}

const down = (x) => Math.floor(x * 1e4 + 1e-6) / 1e4, upTo = (x) => Math.ceil(x * 1e4 - 1e-4) / 1e4;
/** The limits raised to what the plan needs, rounded up at the fourth decimal. */
export const raised = (short) => short.map((s) => ({ item: s.item, rate: upTo(s.need) }));
/** The largest share of every product the limits allow: { share, targets }. */
export function scaledDown(p, short) {
  const at = (f) => p.targets.map((t) => ({ ...t, rate: down(t.rate * f) }));
  const ok = (f) => at(f).every((t) => t.rate > 0) && plan({ ...p, targets: at(f) }).status === "ok";
  let f = Math.min(1, ...short.map((s) => s.limit / s.need));
  if (!ok(f)) { let lo = 0, hi = f; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; } f = lo; }
  return f > 0 && ok(f) ? { share: f, targets: at(f) } : null;
}
/** Recipes that are off, for things this plan makes, that would take less of `item`. */
export function thriftier(p, res, item) {
  const made = new Set(res.lines.flatMap((L) => L.out.map(([o]) => o))), lifted = p.inputs.map((i) => (i.rate > 0 ? { ...i, rate: 1e9 } : i));
  const need = (r) => r.raw?.find((x) => x.item === item)?.rate ?? 0, now = need(res);
  return ALL.filter((r) => r.alt && !p.recipes.has(r.id) && r.out.some(([o]) => made.has(o)))
    .filter((r) => { const x = plan({ ...p, inputs: lifted, recipes: new Set([...p.recipes, r.id]) }); return x.status === "ok" && need(x) < now - 1e-6; }).map((r) => r.id);
}

/** Totals by building: [{ b, name, count, power }], most power first. */
export function byBuilding(res) {
  const t = new Map();
  for (const L of res.lines) { const e = t.get(L.recipe.b) ?? { b: L.recipe.b, name: buildings[L.recipe.b].name, count: 0, power: 0 }; e.count += L.built; e.power += L.power; t.set(e.b, e); }
  return [...t.values()].sort((a, b) => b.power - a.power);
}
export const machineCount = (res) => res.lines.reduce((t, L) => t + L.built, 0);
export const known = (id) => !!recipeById[id] || !!items[id];
