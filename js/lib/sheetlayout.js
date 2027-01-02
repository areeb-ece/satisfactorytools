// Lays a flow sheet out: where each piece of equipment stands and how the belts run. Pure,
// no DOM. Columns, order and placement follow the same Sugiyama-style steps as the
// PrereqFlow chart this site used before; belts here run square, along tracks.
//
//   1. columns  one right of the deepest thing a node needs; `first` nodes (sources) on the
//               left edge, `last` nodes (products) on the right edge
//   2. lanes    a belt that passes a column gets a slot in it, one per belt, shared by
//               everything that belt feeds
//   3. order    barycentre sweeps and swaps, keeping the fewest crossings
//   4. place    belts as straight as the stacking allows, heaviest first
//   5. tracks   in the gap after each column, one upright track per belt that turns there
//   6. belts    segments with what each carries, a square where a belt divides, a hop where
//               two cross, and a place for each rate after its last division
//
// Belts that run backwards (a loop) drop to a bus under the sheet and come up again.

/** Edges that close a cycle, found by depth-first search in node order. */
export function backEdges(ids, succs) {
  const state = new Map(), back = new Set();
  for (const root of ids) {
    if (state.has(root)) continue;
    const stack = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1], out = succs.get(top[0]);
      if (top[1] < out.length) {
        const [v, key] = out[top[1]++], s = state.get(v);
        if (s === 1) back.add(key);
        else if (!s) { state.set(v, 1); stack.push([v, 0]); }
      } else { state.set(top[0], 2); stack.pop(); }
    }
  }
  return back;
}

/** Isotonic regression: tops as close as possible to `desired`, in order, at least `seps` apart. */
export function placeColumn(desired, weights, seps) {
  const off = [0];
  for (let i = 1; i < desired.length; i++) off[i] = off[i - 1] + seps[i - 1];
  const blocks = [];
  desired.forEach((d, i) => {
    blocks.push({ sw: weights[i], swz: weights[i] * (d - off[i]), n: 1 });
    while (blocks.length > 1) {
      const b = blocks.at(-1), a = blocks.at(-2);
      if (a.swz / a.sw <= b.swz / b.sw) break;
      a.sw += b.sw; a.swz += b.swz; a.n += b.n;
      blocks.pop();
    }
  });
  const out = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.swz / b.sw + off[out.length]);
  return out;
}

const DEFAULTS = {
  W: 1000, H: 400, padT: 44, padB: 44, gapY: 40, gapLane: 18, laneH: 2,
  x0: 24, x0Max: 48, right: 44, track: 14, stub: 18, arrow: 24, gutter: 64, maxPitch: 380,
};
const mean = (a) => a.reduce((t, x) => t + x, 0) / a.length;

/** Which column each node stands in, and the belts that run backwards. */
export function columns(nodes, nets) {
  const ids = nodes.map((n) => n.id), node = new Map(nodes.map((n) => [n.id, n]));
  const succs = new Map(ids.map((i) => [i, []]));
  for (const net of nets) for (const t of net.to) succs.get(net.from).push([t.node, t.key]);
  const back = backEdges(ids, succs);
  const P = new Map(ids.map((i) => [i, []]));
  for (const net of nets) for (const t of net.to) if (!back.has(t.key)) P.get(t.node).push(net.from);
  const col = new Map();
  const depth = (id) => {
    if (col.has(id)) return col.get(id);
    const n = node.get(id);
    col.set(id, n.first ? 0 : 1);
    if (!n.first) col.set(id, Math.max(1, ...P.get(id).map((p) => depth(p) + 1)));
    return col.get(id);
  };
  for (const id of ids) if (!node.get(id).last) depth(id);
  const end = Math.max(1, ...[...col.values()].map((c) => c + 1));
  for (const id of ids) if (node.get(id).last) col.set(id, end);
  return { col, back, count: end + 1 };
}

/**
 * @param {object[]} nodes  { id, w, h, first?, last?, ins(n) → [[x, y]…], outs(n) → [[x, y]…],
 *   text?: { top, w } } — sizes of the whole block; ports are relative to its top left;
 *   `text` is the writing under the symbol, which tracks keep clear of
 * `opts.memo`, a Map, keeps the order for the same sheet at another size; `opts.only` gives
 * null for a size it can't fit
 * @param {object[]} nets  { id, from, rate, to: [{ key, node, rate }] }: one belt leaving a node
 */
export function sheetLayout(nodes, nets, opts = {}) {
  const O = { ...DEFAULTS, ...opts };
  const node = new Map(nodes.map((n) => [n.id, n]));
  const { col, back, count: nCols } = columns(nodes, nets);
  nets = nets.filter((n) => n.to.length);
  if (O.only) { // asked for only if it fits: some sizes plainly can't, whatever the order
    const tall = Array(nCols).fill(0), fat = Array(nCols).fill(0), least = Math.min(...(O.gaps ?? [O.gapY]));
    for (const n of nodes) { const k = col.get(n.id); tall[k] += n.h + (tall[k] ? n.gap ?? least : 0); fat[k] = Math.max(fat[k], n.w); }
    if (Math.max(...tall) > O.H - O.padT - O.padB || fat.reduce((a, b) => a + b, 0) + (nCols - 3) * O.gutter + O.x0 + O.right > O.W) return null;
  }

  // ── lanes: items are nodes and the slots belts pass through
  const items = new Map(nodes.map((n) => [n.id, { id: n.id, col: col.get(n.id), h: n.h, node: n }]));
  const links = []; // { a, b, net, keys }: one step of a belt, between neighbouring columns
  const linkOf = new Map();
  for (const net of nets) {
    const c0 = col.get(net.from);
    net.loops = net.to.filter((t) => back.has(t.key) || col.get(t.node) <= c0);
    for (const t of net.to) {
      if (net.loops.includes(t)) continue;
      let prev = net.from;
      const step = (b) => {
        const k = net.id + "|" + prev + "|" + b;
        if (!linkOf.has(k)) { const l = { a: prev, b, net, keys: [], rate: 0 }; linkOf.set(k, l); links.push(l); }
        const l = linkOf.get(k); l.keys.push(t.key); l.rate += t.rate;
        prev = b;
      };
      for (let k = c0 + 1; k < col.get(t.node); k++) {
        const id = `~${net.id}@${k}`;
        if (!items.has(id)) items.set(id, { id, col: k, h: O.laneH, lane: net });
        step(id);
      }
      step(t.node);
    }
  }
  const up = new Map(), down = new Map();
  for (const id of items.keys()) { up.set(id, []); down.set(id, []); }
  for (const l of links) { down.get(l.a).push(l); up.get(l.b).push(l); }

  // ── order
  const cols = Array.from({ length: nCols }, () => []);
  for (const it of items.values()) cols[it.col].push(it.id);
  const idx = new Map(), seq = new Map([...items.keys()].map((id, i) => [id, i]));
  const reindex = (k) => cols[k].forEach((id, i) => idx.set(id, i));
  cols.forEach((_, k) => reindex(k));
  const sweep = (k, side, other) => {
    const bc = new Map(cols[k].map((id) => { const ns = side.get(id); return [id, ns.length ? mean(ns.map((l) => idx.get(l[other]))) : idx.get(id)]; }));
    cols[k].sort((x, y) => bc.get(x) - bc.get(y) || idx.get(x) - idx.get(y) || seq.get(x) - seq.get(y));
    reindex(k);
  };
  const pairCross = (x, y) => {
    let n = 0;
    for (const a of up.get(x)) for (const b of up.get(y)) if (idx.get(a.a) > idx.get(b.a)) n++;
    for (const a of down.get(x)) for (const b of down.get(y)) if (idx.get(a.b) > idx.get(b.b)) n++;
    return n;
  };
  const crossings = () => {
    let n = 0;
    for (let k = 0; k < nCols - 1; k++) {
      const s = links.filter((l) => items.get(l.a).col === k);
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if ((idx.get(s[i].a) - idx.get(s[j].a)) * (idx.get(s[i].b) - idx.get(s[j].b)) < 0) n++;
    }
    return n;
  };
  const big = links.length > 900, seen = O.memo?.get(nodes.map((n) => n.id).join());
  if (!seen) for (let k = 1; k < nCols; k++) sweep(k, up, "a");
  let best = seen ? seen.best : crossings(), keep = seen ? seen.keep.map((c) => c.slice()) : cols.map((c) => c.slice());
  if (!seen) for (let it = 0; it < (big ? 4 : 12) && best > 0; it++) {
    if (it % 2) for (let k = 1; k < nCols; k++) sweep(k, up, "a");
    else for (let k = nCols - 2; k >= 0; k--) sweep(k, down, "b");
    if (!big) for (let round = 0, moved = true; moved && round < 6; round++) {
      moved = false;
      for (const c of cols) for (let i = 0; i + 1 < c.length; i++) {
        const [x, y] = [c[i], c[i + 1]];
        if (pairCross(y, x) < pairCross(x, y)) { c[i] = y; c[i + 1] = x; idx.set(y, i); idx.set(x, i + 1); moved = true; }
      }
    }
    const n = crossings();
    if (n < best) { best = n; keep = cols.map((c) => c.slice()); }
  }
  if (!seen) O.memo?.set(nodes.map((n) => n.id).join(), { best, keep: keep.map((c) => c.slice()) });
  keep.forEach((c, k) => { cols[k] = c; reindex(k); });

  // ── ports, in the order the belts arrive and leave
  // Whole pixels, like the places they're added to, so a belt between two level ports has no step.
  const whole = (ports) => ports.map(([x, y]) => [x, Math.round(y)]);
  const inPort = new Map(), outPort = new Map(); // target key → [x, y]; net → [x, y]
  for (const n of nodes) {
    const ins = up.get(n.id).flatMap((l) => l.keys.map((key) => [key, idx.get(l.a)]));
    for (const net of nets) for (const t of net.loops) if (t.node === n.id) ins.push([t.key, Infinity]);
    ins.sort((a, b) => a[1] - b[1]);
    const p = whole(n.ins ? n.ins(ins.length) : []);
    ins.forEach(([key], i) => inPort.set(key, p[Math.min(i, p.length - 1)]));
    const outs = nets.filter((net) => net.from === n.id).map((net) => { const ls = down.get(n.id).filter((l) => l.net === net); return [net, ls.length ? mean(ls.map((l) => idx.get(l.b))) : Infinity]; }).sort((a, b) => a[1] - b[1]);
    const q = whole(n.outs ? n.outs(outs.length) : []);
    outs.forEach(([net], i) => outPort.set(net, q[Math.min(i, q.length - 1)]));
  }
  const aOff = (l) => (items.get(l.a).node ? outPort.get(l.net)[1] : O.laneH / 2);
  const bOffs = (l) => (items.get(l.b).node ? l.keys.map((k) => inPort.get(k)[1]) : [O.laneH / 2]);

  // ── vertical placement: `Y` is each item's top
  const isLane = (id) => !items.get(id).node;
  const place = (gapY) => {
    const Y = new Map(), tight = new Map();
    const sep = (a, b) => items.get(a).h + (isLane(a) || isLane(b) ? O.gapLane : items.get(a).node.gap ?? gapY);
    for (const c of cols) {
      let y = 0;
      c.forEach((id, i) => { if (i) y += sep(c[i - 1], id); tight.set(id, y); });
      const mid = c.length ? (y + items.get(c.at(-1)).h) / 2 : 0;
      for (const id of c) { tight.set(id, tight.get(id) - mid); Y.set(id, tight.get(id)); }
    }
    const wants = (id, dir) => [
      ...(dir !== "down" ? up.get(id).flatMap((l) => bOffs(l).map((o) => [Y.get(l.a) + aOff(l) - o, l.rate])) : []),
      ...(dir !== "up" ? down.get(id).flatMap((l) => bOffs(l).map((o) => [Y.get(l.b) + o - aOff(l), l.rate])) : []),
    ];
    const relax = (k, dir) => {
      const c = cols[k];
      if (!c.length) return;
      const d = [], w = [], s = [];
      c.forEach((id, i) => {
        const ns = wants(id, dir);
        d.push((ns.reduce((t, x) => t + x[0], 0) + 0.5 * tight.get(id)) / (ns.length + 0.5));
        w.push(ns.length ? (isLane(id) ? 2 : 1) : 0.2);
        if (i) s.push(sep(c[i - 1], id));
      });
      placeColumn(d, w, s).forEach((y, i) => Y.set(c[i], y));
    };
    for (let it = 0; it < 6; it++) {
      for (let k = 1; k < nCols; k++) relax(k, "up");
      for (let k = nCols - 2; k >= 0; k--) relax(k, "down");
    }
    for (let k = 0; k < nCols; k++) relax(k, "both");
    // Straighten: slide each item, where its neighbours leave room, level with its heaviest belt.
    const align = (k, dir) => {
      const c = cols[k];
      // Twice: one that was in the way may have moved.
      for (let pass = 0; pass < 2; pass++) for (const id of c.slice().sort((a, b) => Math.max(0, ...wants(b, dir).map((x) => x[1])) - Math.max(0, ...wants(a, dir).map((x) => x[1])))) {
        const i = c.indexOf(id);
        const lo = i ? Y.get(c[i - 1]) + sep(c[i - 1], id) : -Infinity, hi = i + 1 < c.length ? Y.get(c[i + 1]) - sep(id, c[i + 1]) : Infinity;
        const fits = wants(id, dir).filter(([y]) => y >= lo - 1e-6 && y <= hi + 1e-6).sort((a, b) => b[1] - a[1]);
        if (fits.length) Y.set(id, fits[0][0]);
        else if (wants(id, dir).length) { // as near as it can get
          const y = wants(id, dir).sort((a, b) => b[1] - a[1])[0][0];
          Y.set(id, Math.min(Math.max(y, lo), Math.max(lo, hi)));
        }
      }
    };
    for (let k = nCols - 3; k >= 0; k--) align(k, "down");
    for (let k = 1; k < nCols; k++) align(k, "up");
    align(0, "down");
    let top = Infinity, bot = -Infinity;
    for (const [id, y] of Y) { top = Math.min(top, y); bot = Math.max(bot, y + items.get(id).h); }
    return { Y, top: isFinite(top) ? top : 0, bot: isFinite(bot) ? bot : 0 };
  };
  const loopNets = nets.filter((n) => n.loops.length);
  const busH = loopNets.length ? 18 + loopNets.length * O.track : 0;
  const room = O.H - O.padT - O.padB - busH;
  let fitted = null;
  for (const g of O.gaps ?? [O.gapY * 2.4, O.gapY * 1.8, O.gapY * 1.3, O.gapY]) { fitted = place(g); if (fitted.bot - fitted.top <= room) break; }
  const { Y, top, bot } = fitted;
  const H = Math.max(O.H, Math.ceil(bot - top + O.padT + O.padB + busH));
  const shift = O.padT + Math.max(0, (H - O.padT - O.padB - busH - (bot - top)) / 2) - top;
  for (const [id, y] of Y) Y.set(id, Math.round(y + shift + 1e-6));
  const floor = Math.round(bot + shift);

  // ── tracks: what turns in the gap after each column
  const outY = (net) => Y.get(net.from) + outPort.get(net)[1];
  const inY = (key, id) => Y.get(id) + inPort.get(key)[1];
  const busOf = new Map(loopNets.map((n, i) => [n, floor + 18 + i * O.track]));
  const turns = Array.from({ length: nCols - 1 }, () => []);
  for (let g = 0; g < nCols - 1; g++) {
    for (const net of nets) {
      const ls = links.filter((l) => l.net === net && items.get(l.a).col === g);
      const from = items.get(ls[0]?.a ?? net.from);
      const exits = ls.flatMap((l) => (items.get(l.b).node ? l.keys.map((key) => ({ y: inY(key, l.b), keys: [key], rate: net.to.find((t) => t.key === key).rate, end: l.b })) : [{ y: Y.get(l.b) + O.laneH / 2, keys: l.keys, rate: l.rate, lane: l.b }]));
      if (net.loops.length && col.get(net.from) === g) exits.push({ y: busOf.get(net), keys: net.loops.map((t) => t.key), rate: net.loops.reduce((t, x) => t + x.rate, 0), bus: "down" });
      if (exits.length) turns[g].push({ net, y: from.node ? outY(net) : Y.get(from.id) + O.laneH / 2, src: from, exits });
    }
    for (const net of loopNets) {
      const into = net.loops.filter((t) => col.get(t.node) === g + 1);
      if (into.length) turns[g].push({ net, y: busOf.get(net), bus: "up", exits: into.map((t) => ({ y: inY(t.key, t.node), keys: [t.key], rate: t.rate, end: t.node, loop: true })) });
    }
  }
  const NEAR = 9;
  for (const list of turns) {
    for (const t of list) {
      const ys = [t.y, ...t.exits.map((e) => e.y)];
      t.lo = Math.min(...ys); t.hi = Math.max(...ys);
      t.straight = t.hi - t.lo < 0.5;
    }
    const cost = (A, B) => { // A's track left of B's
      let c = 0;
      for (const e of A.exits) if (!e.bus) { if (e.y > B.lo + 1 && e.y < B.hi - 1) c++; if (!B.bus && Math.abs(e.y - B.y) < NEAR) c += 50; }
      if (!B.bus && B.y > A.lo + 1 && B.y < A.hi - 1) c++;
      return c;
    };
    const turning = list.filter((t) => !t.straight || t.bus);
    turning.sort((a, b) => (b.y - mean(b.exits.map((e) => e.y)) > 0 ? a.y - b.y : b.y - a.y));
    // Each track goes where it costs least among the others: swapping neighbours alone stops
    // at a tie, with two belts left on one line.
    const c = new Map(turning.map((a) => [a, new Map(turning.map((b) => [b, a === b ? 0 : cost(a, b)]))]));
    for (let round = 0, moved = true; moved && round < 30; round++) {
      moved = false;
      for (const t of turning.slice()) {
        const i = turning.indexOf(t), rest = turning.filter((x) => x !== t);
        let now = rest.reduce((s, x) => s + c.get(t).get(x), 0), best = Infinity, at = i, here = 0;
        for (let p = 0; ; p++) { if (p === i) here = now; if (now < best) { best = now; at = p; } if (p === rest.length) break; now += c.get(rest[p]).get(t) - c.get(t).get(rest[p]); }
        if (best < here) { rest.splice(at, 0, t); turning.splice(0, turning.length, ...rest); moved = true; }
      }
    }
    list.turning = turning;
  }

  // ── horizontal: gaps as wide as their tracks need, then the spare width shared out
  const colW = cols.map((c, k) => (k === 0 || k === nCols - 1 ? 0 : Math.max(0, ...c.map((id) => items.get(id).node?.w ?? 0))));
  // Where a belt divides, each branch needs its rate on the short run into its machine.
  const wide1 = new Map();
  if (O.text) for (const net of nets) for (const t of net.to) { const w = O.text(t, net); if (w != null) wide1.set(t.key, O.width(w)); }
  const roomFor = (list) => Math.max(0, ...list.filter((t) => t.exits.length > 1).flatMap((t) => t.exits).filter((e) => e.keys.length === 1 && wide1.has(e.keys[0])).map((e) => wide1.get(e.keys[0]) + 38));
  const gutters = turns.map((list, g) => {
    // A belt and the writing under a symbol don't share a place: each track starts clear of any it passes.
    const texts = cols[g].map((id) => items.get(id)).filter((it) => it.node?.text).map((it) => ({ y1: Y.get(it.id) + it.node.text.top - 4, y2: Y.get(it.id) + it.h, x: it.node.text.w - colW[g] }));
    let x = g ? 0 : O.stub - O.track;
    for (const t of list.turning) {
      x = Math.max(x + O.track, g ? O.stub : 0, ...texts.filter((b) => t.hi > b.y1 && t.lo < b.y2).map((b) => b.x + 10));
      t.dx = x;
    }
    const wide = Math.max(0, ...cols[g].map((id) => (items.get(id).node?.text?.w ?? 0) - colW[g]));
    const last = g === nCols - 2;
    return Math.max(list.turning.length ? x + Math.max(O.arrow, O.text && O.branch !== false ? roomFor(list) : 0) : 0, last ? Math.max(O.right, wide + 12) : g ? Math.max(O.gutter, wide + 16) : O.x0);
  });
  const need = colW.reduce((a, b) => a + b, 0) + gutters.reduce((a, b) => a + b, 0);
  const W = Math.max(O.W, Math.ceil(need));
  let spare = W - need;
  const inner = gutters.map((_, g) => g).filter((g) => g > 0 && g < nCols - 2);
  const give = Math.min(spare, Math.max(0, O.x0Max - gutters[0]));
  gutters[0] += give; spare -= give;
  // Even pitches: raise the narrowest gaps first, up to the widest pitch that still reads as one sheet.
  for (let i = 0; i < 400 && spare > 0.5 && inner.length; i++) {
    const low = Math.min(...inner.map((g) => colW[g] + gutters[g]));
    if (low >= O.maxPitch) break;
    const same = inner.filter((g) => colW[g] + gutters[g] <= low + 0.5);
    const next = Math.min(O.maxPitch, ...inner.filter((g) => !same.includes(g)).map((g) => colW[g] + gutters[g]));
    const add = Math.min(next - low, spare / same.length);
    for (const g of same) gutters[g] += Math.max(add, 0.5);
    spare -= Math.max(add, 0.5) * same.length;
  }
  if (spare > 0) { gutters[0] += spare / 2; gutters[nCols - 2] += spare / 2; }
  const X = [0];
  for (let k = 1; k < nCols; k++) X[k] = X[k - 1] + colW[k - 1] + gutters[k - 1];
  X[nCols - 1] = W;
  const pos = new Map();
  for (const n of nodes) pos.set(n.id, { id: n.id, col: col.get(n.id), x: Math.round(X[col.get(n.id)]), y: Y.get(n.id), w: n.w, h: n.h });

  // ── belts
  const segs = [], squares = [], ends = [];
  const seg = (net, x1, y1, x2, y2, keys, rate, o = {}) => { if (Math.abs(x1 - x2) + Math.abs(y1 - y2) > 0.5) segs.push({ net, x1, y1, x2, y2, keys, rate, hops: [], ...o }); };
  turns.forEach((list, g) => {
    const x0 = Math.round(X[g] + colW[g]);
    for (const t of list) {
      const loop = !!t.bus, all = t.exits.flatMap((e) => e.keys), total = t.exits.reduce((s, e) => s + e.rate, 0);
      const startX = t.bus ? null : t.src.node ? pos.get(t.src.id).x + outPort.get(t.net)[0] : Math.round(X[g] + colW[g]);
      const exitX = (e) => (e.end ? pos.get(e.end).x + inPort.get(e.keys[0])[0] : Math.round(X[g + 1]));
      const finish = (e, x) => {
        if (e.bus) return;
        seg(t.net, x, e.y, exitX(e), e.y, e.keys, e.rate, { loop: loop || e.loop, end: !!e.end });
        if (e.end) ends.push({ key: e.keys[0], net: t.net, node: e.end, x: exitX(e), y: e.y, rate: e.rate });
      };
      if (!list.turning.includes(t)) { // straight on, perhaps to several ports at one height
        const e = t.exits[0];
        finish({ ...e, keys: all, rate: total }, startX);
        continue;
      }
      const x = Math.round(x0 + t.dx);
      t.x = x;
      if (t.bus) t.busX = x; else seg(t.net, startX, t.y, x, t.y, all, total, { start: !!t.src.node });
      for (const dir of [-1, 1]) {
        const on = t.exits.filter((e) => Math.sign(Math.round(e.y - t.y)) === dir).sort((a, b) => dir * (a.y - b.y));
        let y = t.y;
        on.forEach((e, i) => {
          const rest = on.slice(i);
          seg(t.net, x, y, x, e.y, rest.flatMap((r) => r.keys), rest.reduce((s, r) => s + r.rate, 0), { loop: loop || rest.every((r) => r.bus) });
          if (i < on.length - 1) squares.push({ net: t.net, x, y: e.y, keys: rest.flatMap((r) => r.keys) });
          y = e.y;
        });
      }
      const ways = (t.exits.some((e) => e.y < t.y - 0.5) ? 1 : 0) + (t.exits.some((e) => e.y > t.y + 0.5) ? 1 : 0) + (t.exits.some((e) => Math.abs(e.y - t.y) <= 0.5) ? 1 : 0);
      if (ways > 1) squares.push({ net: t.net, x, y: t.y, keys: all });
      for (const e of t.exits) finish(e, x);
    }
    // the straight run of each lane through the next column
    for (const id of cols[g + 1]) {
      const it = items.get(id);
      if (it.node) continue;
      const l = up.get(id)[0];
      seg(it.lane, Math.round(X[g + 1]), Y.get(id) + O.laneH / 2, Math.round(X[g + 1] + colW[g + 1]), Y.get(id) + O.laneH / 2, l.keys, l.rate);
    }
  });
  for (const net of loopNets) {
    const y = busOf.get(net), off = turns.flatMap((l) => l).find((t) => t.net === net && !t.bus && t.exits.some((e) => e.bus));
    const on = turns.flatMap((l) => l).filter((t) => t.net === net && t.bus).sort((a, b) => b.x - a.x);
    let x = off.x, left = on.slice();
    for (const t of on) {
      seg(net, x, y, t.x, y, left.flatMap((u) => u.exits.flatMap((e) => e.keys)), left.reduce((s, u) => s + u.exits.reduce((q, e) => q + e.rate, 0), 0), { loop: true });
      left = left.slice(1); x = t.x;
      if (left.length) squares.push({ net, x, y, keys: left.flatMap((u) => u.exits.flatMap((e) => e.keys)) });
    }
  }

  // Runs of one belt in one line become one segment, so a rate has its whole length to sit on.
  const joined = [];
  const sameKeys = (a, b) => a.keys.length === b.keys.length && a.keys.every((k) => b.keys.includes(k));
  for (const s of segs) {
    const p = joined.find((q) => q.net === s.net && q.y1 === q.y2 && s.y1 === s.y2 && q.y1 === s.y1 && Math.abs(q.x2 - s.x1) < 0.6 && sameKeys(q, s) && !!q.loop === !!s.loop && !squares.some((k) => k.net === s.net && k.x === s.x1 && k.y === s.y1));
    if (p) { p.x2 = s.x2; p.end = p.end || s.end; } else joined.push(s);
  }

  // ── hops: where two belts cross, the thinner one goes over
  const flat = joined.filter((s) => s.y1 === s.y2), tall = joined.filter((s) => s.x1 === s.x2);
  for (const a of flat) for (const b of tall) {
    if (a.net === b.net) continue;
    const [x1, x2] = [Math.min(a.x1, a.x2), Math.max(a.x1, a.x2)], [y1, y2] = [Math.min(b.y1, b.y2), Math.max(b.y1, b.y2)];
    if (b.x1 > x1 + 1 && b.x1 < x2 - 1 && a.y1 > y1 + 1 && a.y1 < y2 - 1) (a.rate <= b.rate || Math.min(a.y1 - y1, y2 - a.y1) < 9 ? a.hops.push(b.x1) : b.hops.push(a.y1));
  }

  return { W, H, pos, segs: joined, squares, ends, labels: placeLabels(joined, squares, pos, nets, node, O), cols: nCols, colX: X, colW, crossings: best, loops: loopNets.length };
}

// Each rate goes on the part of the belt only that taker uses: in line on a long enough
// stretch, or above it where the gap is short. `O.width(text)` measures; O.text(key) is the
// writing, or null for a belt that needs none (its number is in a box at the edge).
function placeLabels(segs, squares, pos, nets, node, O) {
  if (!O.text) return [];
  const taken = [], out = [];
  for (const p of pos.values()) {
    const n = node.get(p.id);
    if (p.w) taken.push([p.x, p.y, p.x + p.w, p.y + (n.text?.top ?? p.h)]);
    if (n.text) taken.push([p.x - 4, p.y + n.text.top, p.x + n.text.w + 6, p.y + p.h]);
  }
  for (const s of squares) taken.push([s.x - 8, s.y - 8, s.x + 8, s.y + 8]);
  const hit = (r, own) => {
    let c = 0;
    for (const t of taken) { const w = Math.min(r[2], t[2]) - Math.max(r[0], t[0]), h = Math.min(r[3], t[3]) - Math.max(r[1], t[1]); if (w > 0 && h > 0) c += 4; }
    for (const s of segs) {
      if (s === own) { if (s.hops.some((v) => (s.y1 === s.y2 ? v > r[0] - 9 && v < r[2] + 9 : v > r[1] - 9 && v < r[3] + 9))) c += 3; continue; }
      const [x1, x2, y1, y2] = [Math.min(s.x1, s.x2), Math.max(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.y1, s.y2)];
      if (x2 > r[0] && x1 < r[2] && y2 > r[1] - 1 && y1 < r[3] + 1) c += 2;
    }
    return c;
  };
  for (const net of nets) for (const t of net.to) {
    const text = O.text(t, net);
    if (text == null) continue;
    const w = O.width(text), h = 16, own = segs.filter((s) => s.net === net && s.keys.length === 1 && s.keys[0] === t.key);
    let best = null;
    const tryAt = (s, x, y, base, above) => { const r = [x - w / 2 - 4, y - h / 2, x + w / 2 + 4, y + h / 2], c = base + hit(r, above ? null : s); if (!best || c < best.c - 1e-9) best = { c, x, y, above, r }; };
    for (const s of own) {
      if (s.y1 === s.y2) {
        const a = Math.min(s.x1, s.x2) + 8, b = Math.max(s.x1, s.x2) - (s.end ? 14 : 8), len = b - a;
        if (len >= w + 14) for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) { const x = a + len * f; if (x - w / 2 - 5 >= a && x + w / 2 + 5 <= b) tryAt(s, x, s.y1, Math.abs(f - 0.5) + (len < 60 ? 0.3 : 0), false); }
        else { tryAt(s, (a + b) / 2, s.y1 - 12, 1.2, true); tryAt(s, (a + b) / 2, s.y1 + 13, 1.4, true); }
      } else {
        const a = Math.min(s.y1, s.y2) + 8, b = Math.max(s.y1, s.y2) - 8;
        if (b - a >= 26) for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) { const y = a + (b - a) * f; if (y - 11 >= a && y + 11 <= b) tryAt(s, s.x1, y, 0.5 + Math.abs(f - 0.5), false); }
      }
    }
    if (!best) continue;
    taken.push(best.r);
    out.push({ key: t.key, net, text, x: Math.round(best.x), y: Math.round(best.y), above: best.above });
  }
  return out;
}

/** What a belt's path is drawn as: straight, with an 8 px arc over each belt it crosses. */
export function segPath(s, { from = 0, to = 0 } = {}) {
  const R = 8, n = (v) => Math.round(v * 10) / 10;
  const flat = s.y1 === s.y2, dir = flat ? Math.sign(s.x2 - s.x1) : Math.sign(s.y2 - s.y1);
  const a = (flat ? s.x1 : s.y1) + from * dir, b = (flat ? s.x2 : s.y2) - to * dir;
  const at = (v) => (flat ? `${n(v)} ${n(s.y1)}` : `${n(s.x1)} ${n(v)}`);
  let d = "M" + at(a);
  // Crossings closer than a hop's width are taken in one longer hop.
  const groups = [];
  for (const v of s.hops.slice().sort((p, q) => dir * (p - q))) {
    const g = groups.at(-1);
    if (g && Math.abs(v - g[1]) < 2 * R + 2) g[1] = v; else groups.push([v, v]);
  }
  for (const [v, w] of groups) {
    const sweep = dir > 0 ? 1 : 0;
    const top = (c) => (flat ? `${n(c)} ${n(s.y1 - R)}` : `${n(s.x1 + R)} ${n(c)}`);
    d += `L${at(v - R * dir)}A${R} ${R} 0 0 ${sweep} ${top(v)}` + (v === w ? "" : `L${top(w)}`) + `A${R} ${R} 0 0 ${sweep} ${at(w + R * dir)}`;
  }
  return d + "L" + at(b);
}

/**
 * The same sheet running down a narrow page: a row per node, belts in lanes at the left.
 * @param {object[]} rows  { id, h, symH, ins: n → [y…], out: y } in drawing order
 * @param {object[]} nets  as above
 * @returns lanes as [{ net, lane, y0, y1, outY, turns: [{ key, y, rate }] }], with lane pitch
 */
export function tallLayout(rows, nets, { top = 14, free = true } = {}) {
  let y = top;
  const at = new Map();
  rows.forEach((r, i) => { at.set(r.id, { ...r, i, y }); y += r.h; });
  const nIn = new Map(rows.map((r) => [r.id, []]));
  const list = nets.map((net) => ({ net, to: net.to.filter((t) => at.has(t.node)) })).filter((n) => n.to.length && at.has(n.net.from));
  for (const n of list) for (const t of n.to) nIn.get(t.node).push([t.key, at.get(n.net.from).i]);
  const port = new Map();
  for (const [id, ins] of nIn) { const ys = at.get(id).ins(ins.length); ins.sort((a, b) => a[1] - b[1]).forEach(([key], i) => port.set(key, at.get(id).y + ys[Math.min(i, ys.length - 1)])); }
  const nOut = new Map();
  const out = list.map(({ net, to }) => {
    const r = at.get(net.from), k = nOut.get(r.id) ?? 0;
    nOut.set(r.id, k + 1);
    const outY = r.y + r.symH + 12 + k * 10, turns = to.map((t) => ({ key: t.key, node: t.node, rate: t.rate, y: port.get(t.key) })).sort((a, b) => a.y - b.y);
    return { net, k, outY, turns, y0: Math.min(outY, turns[0].y), y1: Math.max(outY, turns.at(-1).y) };
  }).sort((a, b) => a.y0 - b.y0);
  // The free lane nearest the symbols; lane 0 is beside them.
  const lanes = [];
  for (const n of out) {
    let l = lanes.findIndex((spans) => spans.every(([a, b]) => b < n.y0 - 4 || a > n.y1 + 4));
    if (l < 0) l = lanes.length;
    (lanes[l] ??= []).push([n.y0, n.y1]);
    n.lane = l;
  }
  let count = lanes.length;
  if (count > 9) { // the faintest share the last lane
    const load = lanes.map((_, l) => Math.max(...out.filter((n) => n.lane === l).map((n) => n.net.rate)));
    const order = lanes.map((_, l) => l).sort((a, b) => load[b] - load[a]), kept = new Set(order.slice(0, 8));
    const map = new Map([...kept].sort((a, b) => a - b).map((l, i) => [l, i]));
    for (const n of out) { n.shared = !kept.has(n.lane); n.lane = map.get(n.lane) ?? 8; }
    count = 9;
  }
  return { rows: [...at.values()], lanes: out, count, pitch: count > 6 ? 10 : 15, height: y + 4 };
}
