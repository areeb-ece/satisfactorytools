// A splitter build laid out left to right, for the page and for saved pictures.
import { sheetLayout } from "./lib/sheetlayout.js";
import { widthOf } from "./sheet.js";
import { fmt } from "./lib/game.js";

export const moreText = (n) => `and ${n} more the same`;
/** Inputs or outputs in the order they're shown, those of one group together. */
export const grouped = (l) => [...l.reduce((m, x, i) => { const k = x.group ?? i, g = m.get(k); if (g) { g.n++; g.all.push(i); } else m.set(k, { key: String(k), x, i, n: 1, all: [i] }); return m; }, new Map()).values()];
/** The drawn belts, ending at groups rather than at each of a group's machines. */
export function splitNets(D, E, item) {
  const end = new Map([...E.ins.flatMap((g) => g.all.map((i) => ["src:" + i, "src:" + g.i])), ...E.outs.flatMap((g) => g.all.map((i) => ["out:" + i, "out:" + g.i]))]);
  return D.edges.map((e) => ({ id: e.key, from: end.get(e.from) ?? e.from, item, rate: e.rate, spare: 0, to: [{ key: e.key, node: end.get(e.to) ?? e.to, rate: e.rate }] }));
}
/** E.ins and E.outs: [{ i, n, h, port }], a block's height and where its belt meets it. */
export function splitModel(b, D, E, { W, H, top }) {
  const nets = splitNets(D, E, b.item), sz = 24;
  const spread = (n, y) => Array.from({ length: n }, (_, i) => [0, n === 1 ? y : y - 20 + (i * Math.max(40, n * 13)) / n]);
  const count = (id, k) => nets.filter((n) => (k === "out" ? n.to[0].node : n.from) === id).length;
  const side = (g, k) => g.map((e) => { const id = k + ":" + e.i, n = count(id, k); return { id, w: 0, h: Math.max(e.h + 14, 20 + n * 13 + e.port), first: k === "src", last: k === "out", gap: 6, outs: (m) => spread(m, e.port), ins: (m) => spread(m, e.port) }; });
  // A group's edge already says what each of its belts carries.
  const many = new Set([...E.ins.filter((e) => e.n > 1).map((e) => "src:" + e.i), ...E.outs.filter((e) => e.n > 1).map((e) => "out:" + e.i)]);
  const alone = (id, k) => id.startsWith(k + ":") && count(id, k) === 1;
  const ports = (x) => (k) => Array.from({ length: k }, (_, i) => [x, k === 1 ? 12 : 4 + (16 * i) / (k - 1)]);
  const nodes = [...side(E.ins, "src"), ...D.joints.map((j) => { const n = D.more.get(j.id); return { id: j.id, w: sz, h: n ? 50 : sz, text: n ? { top: 27, w: widthOf(moreText(n), 13, 550) } : null, ins: ports(0), outs: ports(sz) }; }), ...side(E.outs, "out")];
  const base = { W, H, padT: top, padB: 30, x0: 20, x0Max: 40, track: 12, stub: 14, arrow: 20, maxPitch: 260, branch: false, text: (t, net) => (many.has(t.node) || many.has(net.from) || alone(t.node, "out") || alone(net.from, "src") ? null : fmt(t.rate, 4)), width: (t) => widthOf(t, 12.5, 600) };
  let L = null;
  for (const o of [{ gutter: 92, gapY: 30, gaps: [60, 44, 30], right: 76 }, { gutter: 64, gapY: 24, gaps: [36, 24], right: 60 }, { gutter: 48, gapY: 24, gaps: [36, 24], right: 50 }, { gutter: 40, gapY: 24, gaps: [36, 24], right: 44, track: 10, stub: 10 }]) { L = sheetLayout(nodes, nets, { ...base, ...o }); if (L.W <= W + 0.5) break; }
  return { kind: "wide", small: false, S: 1, k: 1, W: L.W, H: L.H, cap: b.capacity, plates: [], segs: L.segs, squares: L.squares, labels: L.labels, pos: L.pos };
}
