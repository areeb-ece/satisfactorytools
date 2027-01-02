// A splitter and merger build (balance in js/lib/belts.js) made ready to draw: numbered in
// the order you'd build it, with what each belt carries, equal branches drawn once, and the
// same build as a list of steps. No DOM.
import { balance } from "./lib/belts.js";
import { fmt, isLiquid, BELTS, PIPES } from "./lib/game.js";

const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
/** A share in words: 12/25, 1/3, all of it. */
export const fraction = (p, q) => { if (!Number.isInteger(p) || !Number.isInteger(q)) return fmt((100 * p) / q, 2) + "%"; const g = gcd(p, q) || 1; return q / g === 1 ? "all" : `${fmt(p / g, 0)}/${fmt(q / g, 0)}`; };
/** Past this many splitters and mergers, equal branches are drawn once. */
export const GROUP_PAST = 24;
const TOO_MANY = 260;

/**
 * @param {{label, rate}[]} ins   rates
 * @param {{label, rate}[]} outs  rates, or any ratio of what comes in
 * @param {{item, belt: number, tol?: number}} o  belt: the index of the fastest that can be built
 */
export function build(ins, outs, { item, belt, tol } = {}) {
  const liquid = isLiquid(item), capacity = liquid ? PIPES.at(-1).rate : BELTS[belt].rate;
  let r = null, why = "";
  // Exact first; numbers too fine for that are rounded a little more each time, and it says so.
  for (const rel of [tol, 1e-6, 1e-5, 1e-4, 1e-3]) {
    try { r = balance(ins.map((i) => i.rate), outs.map((x) => x.rate), { rel, capacity }); break; } catch (e) { why = e.message; }
  }
  if (!r) return { error: why };
  const total = ins.reduce((t, i) => t + i.rate, 0), asks = outs.reduce((t, x) => t + x.rate, 0), rate = (num, den = 1) => (total * num) / (den * r.U);
  const got = outs.map((x, j) => ({ share: fraction(r.B[j], r.U), rate: rate(r.B[j]), belts: r.outBelts.filter((b) => b.index === j).length }));
  const error = Math.max(0, ...got.map((g, j) => Math.abs(g.rate - (total * outs[j].rate) / asks)), ...ins.map((x, i) => Math.abs(rate(r.A?.[i] ?? 0) - x.rate)));
  const kinds = new Map(r.nodes.map((n) => [n.id, n]));
  const end = (id) => { const n = kinds.get(id); return n.kind === "in" ? "src:" + n.index : n.kind === "out" ? "out:" + n.index : id; };
  const edges = r.edges.map((e, i) => ({ key: "e" + i, from: end(e.from), to: end(e.to), rate: rate(e.num, e.den), loop: !!e.loop }));
  // Number them along the flow: one goes in once everything that feeds it (but loops) has.
  const pieces = r.nodes.filter((n) => n.kind === "split" || n.kind === "merge"), wait = new Map(pieces.map((n) => [n.id, edges.filter((e) => e.to === n.id && !e.loop && kinds.has(e.from) && /^(split|merge)$/.test(kinds.get(e.from).kind)).length]));
  const order = [], ready = pieces.filter((n) => !wait.get(n.id)).map((n) => n.id);
  while (ready.length) { const id = ready.shift(); order.push(id); for (const e of edges) if (e.from === id && !e.loop && wait.has(e.to)) { wait.set(e.to, wait.get(e.to) - 1); if (!wait.get(e.to)) ready.push(e.to); } }
  for (const n of pieces) if (!order.includes(n.id)) order.push(n.id);
  let s = 0, m = 0;
  const joints = new Map(order.map((id) => { const n = kinds.get(id), split = n.kind === "split"; return [id, { id, split, no: split ? ++s : ++m, ways: n.ways, name: liquid ? `Junction ${s + m}` : split ? `Splitter ${s}` : `Merger ${m}` }]; }));
  return { item, liquid, capacity, total, got, error: null, off: error > 5e-4 ? error : 0, splitters: r.splitters, mergers: r.mergers, joints, edges, busiest: Math.max(...edges.map((e) => e.rate)), ins, outs, inBelts: ins.map((_, i) => r.inBelts.filter((b) => b.index === i).length) };
}

/** The part of a build to draw: branches that are the same are drawn once, unless opened. */
export function drawn(b, opened = new Set()) {
  const more = new Map(), gone = new Set();
  if (b.joints.size > GROUP_PAST) {
    const outOf = new Map(), into = new Map();
    for (const e of b.edges) { (outOf.get(e.from) ?? outOf.set(e.from, []).get(e.from)).push(e); into.set(e.to, (into.get(e.to) ?? 0) + 1); }
    const name = (id) => b.outs[+id.slice(4)].group ?? id, memo = new Map();
    const sig = (e) => { // what hangs from a belt, or null if it joins anything else
      const k = memo.get(e.key); if (k !== undefined) return k;
      memo.set(e.key, null);
      let v = null;
      if (e.to.startsWith("out:")) v = name(e.to) + "@" + e.rate.toFixed(6);
      else if (!e.loop && into.get(e.to) === 1 && b.joints.get(e.to).split) { const l = (outOf.get(e.to) ?? []).map(sig); v = l.every((x) => x) ? "(" + l.sort().join(",") + ")" : null; }
      memo.set(e.key, v); return v;
    };
    const drop = (e) => { gone.add(e.key); if (e.to.startsWith("out:")) return; gone.add(e.to); for (const x of outOf.get(e.to) ?? []) drop(x); };
    for (const id of b.joints.keys()) {
      if (gone.has(id)) continue;
      const seen = new Map();
      for (const e of outOf.get(id) ?? []) { const v = sig(e); if (!v || v[0] !== "(") continue; const first = seen.get(v); if (!first) seen.set(v, e); else if (!opened.has(first.to)) { more.set(first.to, (more.get(first.to) ?? 0) + 1); drop(e); } }
    }
  }
  const joints = [...b.joints.values()].filter((j) => !gone.has(j.id)), edges = b.edges.filter((e) => !gone.has(e.key));
  return { joints, edges, more, tooMany: joints.length > TOO_MANY };
}

/** The build as a list: [{ id, name, text }]. Equal belts are said once. */
export function steps(b) {
  const end = (id) => (id.startsWith("src:") ? b.ins[+id.slice(4)].label || "Input " + (+id.slice(4) + 1) : id.startsWith("out:") ? b.outs[+id.slice(4)].label || "Output " + (+id.slice(4) + 1) : b.joints.get(id).name);
  const join = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l.at(-1) : l[0]);
  const by = (k) => { const g = new Map(); for (const e of b.edges) (g.get(e[k]) ?? g.set(e[k], []).get(e[k])).push(e); return g; };
  const into = by("to"), from = by("from");
  return [...b.joints.values()].map((j) => {
    const i = into.get(j.id) ?? [], o = from.get(j.id) ?? [];
    const takes = join(i.map((e) => `${fmt(e.rate, 4)} from ${end(e.from)}${e.loop ? " (loops back)" : ""}`));
    const same = o.every((e) => Math.abs(e.rate - o[0].rate) < 1e-9);
    const gives = same && o.length > 1 ? `${fmt(o[0].rate, 4)} each to ${join(o.map((e) => end(e.to)))}` : join(o.map((e) => `${fmt(e.rate, 4)} to ${end(e.to)}`));
    return { id: j.id, name: j.name, text: `${takes}. Sends ${gives}.` };
  });
}
