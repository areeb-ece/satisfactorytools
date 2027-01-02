// The flow sheet. `wideModel`, `tallModel` and `bankModel` place everything; `sheetOps`
// turns a model into drawing operations with colours named by token, which the page writes
// out as SVG and a saved picture draws (js/image.js). `Sheet` is the live one: plates are
// real buttons over the drawing, one Tab stop, traced on hover, focus and choice.
import { h, clear, symbol, rove, still, perMin } from "./ui.js";
import { symbolOf, countSize } from "./lib/symbols.js";
import { sheetLayout, tallLayout, columns, segPath } from "./lib/sheetlayout.js";
import { trace, beltFor, extraction, lineId, mainItem } from "./lib/flow.js";
import { buildings, itemName, fmt, pct } from "./lib/game.js";

export const WEIGHT = [0, 1.5, 2.25, 3.25, 4.5, 5.75, 7];
const FONT = '"Encode Sans", "Segoe UI", system-ui, sans-serif';

// ── text, measured the way it's drawn ────────────────────────────────────────
let ctx = null;
const cache = new Map();
/** Width of a run of text. `stretch` is the font-stretch in percent. */
export function widthOf(text, size, weight = 400, stretch = 108) {
  const key = `${size}|${weight}|${stretch}|${text}`;
  if (cache.has(key)) return cache.get(key);
  ctx ??= document.createElement("canvas").getContext("2d");
  // The stretch goes in the font itself: setting `font` resets ctx.fontStretch.
  const at = (word) => { ctx.font = `${word} ${weight} ${size}px ${FONT}`; return ctx.measureText(text).width; };
  const a = at("normal"), b = at("semi-expanded");
  const w = a + ((b - a) * (stretch - 100)) / 12.5;
  if (cache.size > 5000) cache.clear();
  cache.set(key, w);
  return w;
}
document.fonts?.addEventListener?.("loadingdone", () => cache.clear());
export function wrapText(text, max, size, weight, stretch) {
  const out = [];
  for (const word of String(text).split(" ")) {
    const next = out.length ? out.at(-1) + " " + word : word;
    if (out.length && widthOf(next, size, weight, stretch) <= max) out[out.length - 1] = next; else out.push(word);
  }
  return out;
}

export const plural = (name, n) => (n === 1 ? name : /y$/.test(name) ? name.slice(0, -1) + "ies" : name + "s");
const nameOf = (L) => L.recipe.name, building = (L) => buildings[L.recipe.b].name;
/** A line in words, for a screen reader. */
export const speak = (L) => `${nameOf(L)}. ${L.built} ${plural(building(L), L.built)} at ${pct(L.clock)}. ` +
  (L.in.length ? `Takes ${L.in.map(([i, n]) => `${fmt(n)} ${itemName(i)}`).join(" and ")}. ` : "") + `Makes ${L.out.map(([i, n], k) => fmt(n) + (k || L.out.length > 1 || itemName(i) !== nameOf(L) ? " " + itemName(i) : "")).join(" and ")} a minute.`;

// The writing under a line's symbol: [{ text, kind }] where kind is name, sub, tag or out.
function words(L, flow, cap, max, k, { outs = false } = {}) {
  const out = wrapText(nameOf(L), max, 15 * k, 650, 112).map((text) => ({ text, kind: "name" }));
  const item = itemName(mainItem(L));
  if (L.recipe.alt && !nameOf(L).includes(item)) out.push(...wrapText(item, max, 13 * k, 400, 108).map((text) => ({ text, kind: "sub" })));
  const at = `at ${pct(L.clock)}`, one = `${building(L)} ${at}`;
  if (widthOf(one, 13 * k) <= max) out.push({ text: one, kind: "sub" }); else out.push({ text: building(L), kind: "sub" }, { text: at, kind: "sub" });
  for (const net of flow.nets.filter((n) => n.from === lineId(L))) {
    const b = beltFor(net.item, net.rate + net.spare, cap);
    if (b.count > 1) out.push({ text: `needs ${b.count} ${b.liquid ? "pipes" : "belts"}`, kind: "tag" });
    if (net.spare > 1e-4) out.push(...wrapText(`${fmt(net.spare)} ${perMin(net.item)}${net.item === mainItem(L) ? "" : " " + itemName(net.item)} spare`, max, 12, 600, 108).map((text) => ({ text, kind: "tag" })));
    if (outs) for (const t of net.to) if (t.out) out.push({ text: fmt(t.rate), after: `${perMin(net.item)}${net.item === mainItem(L) ? "" : " " + itemName(net.item)} out`, kind: "out" });
  }
  return out;
}
const LH = { name: 1.24, sub: 1.34, tag: 1.5, out: 1.34 }, SIZE = { name: 15, sub: 13, tag: 12, out: 13 };
const sizeOf = (w, k) => (w.kind === "tag" ? 12 : SIZE[w.kind] * k);
const heightOf = (ws, k) => ws.reduce((t, w) => t + Math.round(sizeOf(w, k) * LH[w.kind]), 0);
const widthAll = (ws, k) => Math.max(0, ...ws.map((w) => widthOf(w.text + (w.after ? " " + w.after : ""), sizeOf(w, k), w.kind === "name" ? 650 : w.kind === "tag" ? 600 : 400, w.kind === "name" ? 112 : 108) + (w.kind === "tag" ? 8 : 0)));

// ── models ───────────────────────────────────────────────────────────────────
const spares = (flow, id) => flow.nets.filter((n) => n.from === id && n.spare > 1e-4);
const orders = new WeakMap(); // a plan's order, kept while it's tried at each size
/** Left to right, at scale S. `ends` gives the blocks at the edges: [{ item, h, port }]. */
export function wideModel({ res, flow, W, H, S = 1, small = false, cap, ends, pad = 48, tight = 0, only = false }) {
  const sw = small ? 48 : 96 * S, sh = small ? 30 : 60 * S, z = sw / 96, k = S > 1 ? 15 / 13 : 1;
  const ids = [...ends.src.map((s) => ({ id: "src:" + s.item, first: true })), ...[...flow.lines.keys()].map((id) => ({ id })), ...ends.out.map((o) => ({ id: "out:" + o.item, last: true }))];
  const nCols = columns(ids, flow.nets.filter((n) => n.to.length)).count;
  const max = Math.max(104, Math.min(190 * k, (W - 92 - sw) / Math.max(1, nCols - (tight ? 2.3 : 3)) - 50));
  const plates = new Map();
  const nodes = [
    ...ends.src.map((s) => ({ id: "src:" + s.item, first: true, w: 0, h: s.h, gap: s.gap ?? 14, outs: (n) => Array.from({ length: n }, () => [0, s.port]) })),
    ...[...flow.lines].map(([id, L]) => {
      const ws = small ? [] : words(L, flow, cap, max, k), sym = symbolOf(L.recipe.b), sp = spares(flow, id), tw = widthAll(ws, k);
      const scale = (p) => p.map(([x, y]) => [x * z, y * z]);
      plates.set(id, { id, L, words: ws, k, w: Math.ceil(Math.max(sw, tw)) + 2, sym: L.recipe.b, count: L.built, sw, sh, stubs: [] });
      return { id, w: sw, h: sh + (ws.length ? 5 + heightOf(ws, k) : 0), text: ws.length ? { top: sh + 5, w: tw } : null, ins: (n) => scale(sym.ins(n)), outs: (n) => scale(sym.outs(n + sp.length)).slice(0, Math.max(1, n)) };
    }),
    ...ends.out.map((o) => ({ id: "out:" + o.item, last: true, w: 0, h: o.h, gap: o.gap ?? 4, ins: (n) => Array.from({ length: n }, (_, i) => [0, o.port + (i - (n - 1) / 2) * 10]) })),
  ];
  const tr = small ? Math.max(5, 9 - tight * 2) : 14;
  const L = sheetLayout(nodes, flow.nets.map((n) => ({ ...n })), {
    W, H, padT: pad, padB: small ? 40 : 46, x0: small ? 10 : 24, x0Max: small ? 20 : 48, right: small ? 14 : 44, track: tr, stub: small ? 9 : 18, arrow: small ? 14 : 24, gutter: small ? 22 : 64,
    gapY: small ? 12 : 26, gapLane: small ? 8 : 16, gaps: small ? [26, 18, 12] : [62, 48, 36, 26], maxPitch: 380, only, memo: orders.get(flow) ?? orders.set(flow, new Map()).get(flow), branch: tight < 2,
    text: small ? null : (t, net) => (t.out || (net.from.startsWith("src:") && net.to.length === 1) ? null : fmt(t.rate)), width: (t) => widthOf(t, 12.5 * k, 600),
  });
  if (!L) return null;
  for (const [id, p] of plates) {
    Object.assign(p, { x: L.pos.get(id).x, y: L.pos.get(id).y });
    const sp = spares(flow, id), n = flow.nets.filter((t) => t.from === id && t.to.length).length, outs = symbolOf(p.sym).outs(n + sp.length);
    sp.forEach((net, i) => { const [x, y] = outs[Math.min(n + i, outs.length - 1)]; p.stubs.push({ x: p.x + x * z, y: p.y + y * z, item: net.item, rate: net.spare }); });
  }
  return { kind: "wide", small, S, k, W: L.W, H: L.H, flow, cap, plates: [...plates.values()], segs: L.segs, squares: L.squares, labels: L.labels, pos: L.pos, ports: new Map([...ends.src.map((s) => ["src:" + s.item, s.port]), ...ends.out.map((o) => ["out:" + o.item, o.port])]), fits: L.W <= W + 0.5 && L.H <= H + 0.5 };
}

/** Top to bottom, a row per source and line. */
export function tallModel({ res, flow, W, cap, picks, short = [] }) {
  const sw = W < 340 ? 64 : 72, sh = sw * 0.625, z = sw / 96;
  const rates = flow.nets.flatMap((n) => n.to.map((t) => fmt(t.rate))), gap = Math.max(38, Math.ceil(Math.max(...rates.map((t) => widthOf(t, 12, 600)), 0)) + 17);
  const fed = new Map();
  for (const n of flow.nets) for (const t of n.to) fed.set(t.node, (fed.get(t.node) ?? 0) + 1);
  const build = (lanesW) => {
    const xs = 16 + lanesW + gap, tx = xs + sw + 12, max = Math.max(84, W - tx - 12);
    const rows = [
      ...flow.sources.map((r) => {
        const x = extraction(r.item, r.rate, picks?.[r.item]), lack = short.find((s) => s.item === r.item), ws = wrapText(itemName(r.item), max, 15, 650, 112).map((text) => ({ text, kind: "name" }));
        if (lack) ws.push({ text: `${fmt(r.rate)} ${perMin(r.item)},`, kind: "short" }, { text: `${fmt(lack.limit)} at most`, kind: "short" });
        else ws.push({ text: `${fmt(r.rate)} ${perMin(r.item)}`, num: fmt(r.rate), unit: perMin(r.item), kind: "sub" });
        if (x) { const t = `${x.name}${x.usesPurity ? `, ${x.purity} nodes` : ""}`; ws.push(...wrapText(t, max, 13).map((text) => ({ text, kind: "sub" }))); }
        return { id: "src:" + r.item, src: r, item: r.item, sym: x ? x.by : null, count: x?.count, words: ws };
      }),
      ...[...flow.lines].map(([id, L]) => ({ id, L, sym: L.recipe.b, count: L.built, words: words(L, flow, cap, max, 1, { outs: true }), nOut: flow.nets.filter((n) => n.from === id && n.to.length).length })),
    ].map((r) => {
      // Belts in stand far enough apart for a rate over each, down a bar if the symbol is shorter.
      const n = fed.get(r.id) ?? 0, own = r.sym ? symbolOf(r.sym).ins(n).map(([, y]) => y * z) : [], close = own.some((y, i) => i && y - own[i - 1] < 14.5), y0 = Math.max(3, sh / 2 - 7.5 * (n - 1)), symH = close ? Math.max(sh, y0 + 15 * (n - 1) + 2) : sh;
      return { ...r, symH, bar: close ? [y0 - 2, y0 + 15 * (n - 1) + 2] : null, close: close ? y0 : null };
    }).map((r) => ({ ...r, h: Math.max(76, r.symH + 31 + 10 * Math.max(0, (r.nOut ?? 1) - 1), 14 + r.words.reduce((t, w) => t + Math.round((SIZE[w.kind] ?? 13) * (LH[w.kind] ?? 1.34)), 0)), ins: (n) => (r.close != null ? Array.from({ length: n }, (_, i) => r.close + 15 * i) : r.sym ? symbolOf(r.sym).ins(n).map(([, y]) => y * z) : [sh / 2]) }));
    return { xs, tx, T: tallLayout(rows, flow.nets.filter((n) => n.to.some((t) => !t.out)).map((n) => ({ ...n, to: n.to.filter((t) => !t.out) })), { top: 16 }) };
  };
  let b = build(45);
  b = build(b.T.count * b.T.pitch);
  const { xs, tx, T } = b, G = T.count * T.pitch, lx = (n) => 12 + G - n * T.pitch - T.pitch / 2;
  return { kind: "tall", W, H: T.height, k: 1, flow, cap, xs, tx, sw, sh, z, rows: T.rows, lanes: T.lanes.map((l) => ({ ...l, x: lx(l.lane) })), short };
}

/** One line's machines, every one numbered, with what feeds them and what they feed. */
export function bankModel({ res, flow, id, W, H, cap, picks, narrow = false }) {
  const L = flow.lines.get(id), inn = flow.nets.flatMap((net) => net.to.filter((t) => t.node === id).map((t) => ({ net, key: t.key, from: net.from, item: net.item, rate: t.rate })));
  const outs = flow.nets.filter((n) => n.from === id), to = outs.flatMap((net) => [...net.to.map((t) => ({ net, key: t.key, node: t.node, out: t.out, item: net.item, rate: t.rate })), ...(net.spare > 1e-4 ? [{ net, spare: true, item: net.item, rate: net.spare }] : [])]).sort((a, b) => b.rate - a.rate);
  const sw = narrow ? 56 : 72, sh = sw * 0.625, left = narrow ? 34 : 224, right = narrow ? 22 : 236, minP = sw + (narrow ? 16 : 14), io = Math.max(1, inn.length);
  const per = Math.max(1, Math.floor((W - left - right - 10) / minP)), rowH = sh + 32 + io * 7 + (outs.length - 1) * 8;
  const shown = L.built > 48 ? Math.min(L.built, per * 2) : L.built, cols = Math.min(shown, per), rows = Math.ceil(shown / cols), pitch = Math.min((W - left - right) / cols, 128);
  const topPad = narrow ? 22 + inn.length * 20 + io * 7 : 0, sideH = narrow ? 0 : Math.max(inn.length, to.length) * 104 + 40;
  const bankH = rows * rowH, y0 = narrow ? topPad : Math.max(70 + io * 7, (Math.max(H, sideH) - bankH) / 2 + 10);
  const HH = Math.max(narrow ? 0 : H, y0 + bankH + (L.built > shown ? 26 : 0) + (narrow ? to.length * 20 + 14 : 30), sideH);
  const cells = Array.from({ length: shown }, (_, i) => ({ i, r: Math.floor(i / cols), x: left + (i % cols) * pitch, y: y0 + Math.floor(i / cols) * rowH }));
  return { kind: "bank", id, L, W, H: Math.ceil(HH), flow, cap, narrow, inn, outs, to, sw, sh, left, cols, rows, pitch, y0, rowH, cells, more: L.built - shown, xe: left + cols * pitch, k: 1, picks };
}

// ── drawing operations. Colours are token names. ─────────────────────────────
const line = (d, color, sw, o = {}) => ({ t: "path", d, stroke: color, sw, cap: "square", ...o });
const head = (x, y, w, color, dir = 1) => { const a = Math.min(w, 9) / 2 + 4.5; return { t: "path", d: `M${x - (a + 4) * dir} ${y - a}L${x} ${y}L${x - (a + 4) * dir} ${y + a}Z`, fill: color }; };
/** A belt or pipe along a path. state: 0 outside the trace, 1, or 2 the chosen line's own. */
function beltOps(d, item, rate, cap, state, { scale = 1, loop = false, ground = "enamel" } = {}) {
  const b = beltFor(item, rate, cap), color = state ? "belt" : "edge", dash = loop ? [8, 5] : null, o = { dash, cap: loop ? "butt" : "square" };
  const w = state ? (b.liquid ? 2 : WEIGHT[b.mark]) * scale : 1.25;
  if (!state || (!b.liquid && b.count < 2)) return { w, under: [line(d, color, w, o)], over: [] };
  return { w: 2 * w + 3 * scale, under: [line(d, color, 2 * w + 3 * scale, o)], over: [line(d, ground, 3 * scale, { cap: "square" })] };
}
const tag = (x, y, text, state, k, ground = "enamel") => {
  const w = widthOf(text, 12.5 * k, 600) + 10, hh = 18 * k;
  return [{ t: "rect", rate: true, x: x - w / 2, y: y - hh / 2, w, h: hh, fill: state === 2 ? "chosen" : ground }, { t: "text", rate: true, x, y: y + 4.5 * k, text, size: 12.5 * k, weight: state ? 600 : 500, color: state === 2 ? "on-chosen" : state ? "ink" : "ink-2", anchor: "middle" }];
};
const ALL = { node: () => 1, key: () => 1 };

/** Marks for what to trace: one line (`act`) and any kept highlighted. */
export function marksFor(flow, act, kept = []) {
  const ids = [...(act ? [act] : []), ...kept].map((r) => "m:" + r).filter((id) => flow.lines.has(id));
  if (!ids.length) return ALL;
  const T = ids.map((id) => trace(flow, [id])), own = act && "m:" + act;
  const mine = new Set(own ? flow.nets.flatMap((n) => n.to.filter((t) => n.from === own || t.node === own).map((t) => t.key)) : []);
  return { node: (id) => (T.some((t) => t.nodes.has(id)) ? 1 : 0), key: (k) => (mine.has(k) ? 2 : T.some((t) => t.keys.has(k)) ? 1 : 0) };
}

/** marks: { node(id) → 0|1, key(key) → 0|1|2 } */
export function sheetOps(m, marks = ALL) {
  return m.kind === "wide" ? wideOps(m, marks) : m.kind === "tall" ? tallOps(m, marks) : bankOps(m, marks);
}
function wideOps(m, marks) {
  const out = [], scale = m.small ? 0.6 : 1, st = (keys) => Math.max(0, ...keys.map(marks.key));
  for (const pass of [0, 1, 2]) {
    const nets = new Map();
    for (const s of m.segs) { if (st(s.keys) !== pass) continue; if (!nets.has(s.net)) nets.set(s.net, []); nets.get(s.net).push(s); }
    for (const [net, segs] of nets) {
      const under = [], over = [], heads = [];
      for (const s of segs) {
        const lit = s.keys.filter((k) => marks.key(k) === pass), rate = pass && lit.length < s.keys.length ? lit.reduce((t, k) => t + net.to.find((x) => x.key === k).rate, 0) : s.rate;
        const probe = beltOps("", net.item, rate, m.cap, pass, { scale }), cut = s.end ? Math.min(probe.w, 9) / 2 + 6.5 : 0;
        const b = beltOps(segPath(s, { to: cut }), net.item, rate, m.cap, pass, { scale, loop: s.loop });
        under.push(...b.under); over.push(...b.over);
        if (s.end) heads.push(head(s.x2, s.y2, m.small ? 2 : b.w, pass ? "belt" : "edge"));
      }
      out.push(...under, ...over, ...heads);
    }
  }
  for (const s of m.squares) { const on = st(s.keys), r = m.small ? 3.5 : 6; out.push({ t: "rect", x: s.x - r, y: s.y - r, w: 2 * r, h: 2 * r, fill: "enamel", stroke: on ? "belt" : "edge", sw: m.small ? 1.5 : 2 }); }
  for (const l of m.labels) out.push(...tag(l.x, l.y, l.text, marks.key(l.key), m.k));
  for (const p of m.plates) for (const s of p.stubs) out.push(line(`M${s.x} ${s.y}H${s.x + (m.small ? 7 : 15)}`, "warn", m.small ? 1.5 : 2.25), line(`M${s.x + (m.small ? 7 : 15)} ${s.y - 6}V${s.y + 6}`, "warn", 2.5));
  for (const s of m.short ?? []) { const p = m.pos.get("src:" + s.item); if (p) { const y = p.y + (m.portOf?.(s.item) ?? 0); out.push(line(`M8 ${y - 12}V${y + 12}`, "bad", 4), line(`M15 ${y - 12}V${y + 12}`, "bad", 4)); } }
  return out;
}
function tallOps(m, marks) {
  const out = [], rowAt = new Map(m.rows.map((r) => [r.id, r])), W85 = 0.85;
  const hops = (x1, x2, y, own) => {
    const a = Math.min(x1, x2), b = Math.max(x1, x2), xs = [...new Set(m.lanes.filter((l) => l !== own && l.y0 < y - 1 && l.y1 > y + 1 && l.x > a + 6 && l.x < b - 6).map((l) => l.x))].sort((p, q) => p - q);
    return `M${a} ${y}` + xs.map((x) => `H${x - 5}A5 5 0 0 1 ${x + 5} ${y}`).join("") + `H${b}`;
  };
  const labels = [];
  for (const pass of [0, 1, 2]) for (const l of m.lanes) {
    const r = rowAt.get(l.net.from), item = l.net.item, on = l.turns.map((t) => marks.key(t.key)), top = Math.max(...on), xo = m.xs + (m.out0 ?? 14) + l.k * (m.outStep ?? 14);
    const draw = (d, rate, state, o) => { const b = beltOps(d, item, rate, m.cap, state, { scale: W85, ...o }); out.push(...b.under, ...b.over); return b; };
    if (top === pass) {
      const lit = l.turns.filter((t, i) => on[i] === top), rate = lit.reduce((t, x) => t + x.rate, 0), ys = [l.outY, ...lit.map((t) => t.y)];
      if (top && lit.length < l.turns.length) draw(`M${l.x} ${l.y0}V${l.y1}`, 1, 0);
      draw(`M${xo} ${r.start ?? r.y + (r.src ? m.sh * 0.62 : m.sh - 2)}V${l.outY}` + hops(l.x, xo, l.outY, l) + `M${l.x} ${Math.min(...ys)}V${Math.max(...ys)}`, rate, top);
    }
    l.turns.forEach((t, i) => {
      if (on[i] !== pass) return;
      const row = rowAt.get(t.node), ins = m.inX ? [[0]] : symbolOf(row.sym).ins(4), xe = m.xs + (m.inX ?? (row.close != null ? 0 : null) ?? (ins[0]?.[0] ?? 2) * m.z);
      const b = draw(hops(l.x, xe - 9, t.y, l), t.rate, pass, { loop: t.y < l.outY - 1 });
      out.push(head(xe, t.y, Math.min(b.w, 4), pass ? "belt" : "edge"));
      labels.push({ t: "text", rate: true, x: m.xs - 11, y: t.y - 5, text: fmt(t.rate, m.dp ?? 2), size: 12, weight: pass === 2 ? 700 : 600, color: pass ? "ink" : "ink-2", anchor: "end", halo: m.chosen === t.node ? "near" : "enamel" });
    });
  }
  out.push(...labels);
  for (const r of m.rows) if (r.bar) out.push(line(`M${m.xs} ${r.y + r.bar[0]}V${r.y + r.bar[1]}`, "belt", 2));
  for (const s of m.short) { const r = rowAt.get("src:" + s.item); if (r) { const y = r.y + m.sh + 3; out.push(line(`M${m.xs + 6} ${y}H${m.xs + 22}`, "bad", 3.5), line(`M${m.xs + 6} ${y + 6}H${m.xs + 22}`, "bad", 3.5)); } }
  return out;
}
function bankOps(m, marks) {
  const under = [], over = [], out = [], { L, inn, outs, sw, sh, left, cols, rows, pitch, rowH, y0, cells, xe } = m, io = inn.length, pick = m.pick;
  const draw = (d, item, rate, state = 1, o) => { const b = beltOps(d, item, rate, m.cap, state, { scale: m.narrow ? 0.85 : 1, ...o }); under.push(...b.under); over.push(...b.over); return b; };
  const symb = symbolOf(L.recipe.b), on = (i) => (pick == null || pick === i ? 1 : 0), part = (k) => (pick == null ? 1 : 0);
  const feedX = (i) => left - 18 - (io - 1 - i) * 9, feedY = (r, i) => y0 + r * rowH - 10 - (io - 1 - i) * 7, dropX = (j, i) => left + j * pitch + sw / 2 + (i - (io - 1) / 2) * Math.min(16, 40 / io);
  const outY = (r, k) => y0 + r * rowH + sh + 10 + k * 8, outX = (k) => xe + 6 + k * 9;
  for (const state of [0, 1]) {
    for (let r = 0; r < rows; r++) {
      const row = cells.filter((c) => c.r === r), n = row.length;
      inn.forEach((t, i) => {
        const each = t.rate / L.built;
        if (part() === state) draw(`M${feedX(i)} ${feedY(r, i)}H${dropX(n - 1, i)}`, t.item, each * n, state);
        row.forEach((c, j) => { if (on(c.i) === state) { const d = `M${dropX(j, i)} ${feedY(r, i)}V${c.y + sh * 0.35}`; draw(pick === c.i ? `M${feedX(i)} ${feedY(r, i)}H${dropX(j, i)}` + d : d, t.item, each, state); } });
      });
      outs.forEach((net, k) => {
        const each = (net.rate + net.spare) / L.built, x = (j) => left + j * pitch + sw / 2 + (k - (outs.length - 1) / 2) * 16;
        if (part() === state) draw(`M${x(0)} ${outY(r, k)}H${outX(k)}`, net.item, each * n, state);
        row.forEach((c, j) => { if (on(c.i) === state) draw(`M${x(j)} ${c.y + sh * 0.7}V${outY(r, k)}` + (pick === c.i ? `H${outX(k)}` : ""), net.item, each, state); });
      });
    }
  }
  inn.forEach((t, i) => { if (rows > 1 || !m.narrow) draw(`M${feedX(i)} ${feedY(0, i)}V${feedY(rows - 1, i)}`, t.item, t.rate); });
  outs.forEach((net, k) => draw(`M${outX(k)} ${outY(0, k)}V${outY(rows - 1, k)}`, net.item, net.rate + net.spare));
  const tags = [], heads = [], squares = [];
  if (!m.narrow) {
    const at = (n, count) => Math.max(50, Math.min(m.H - 110 - (count - 1) * 104, (y0 + y0 + rows * rowH) / 2 - ((count - 1) * 104) / 2 - 30)) + n * 104;
    m.sides = [];
    inn.forEach((t, i) => {
      const y = at(i, io), x = feedX(i), py = y + 26, fy = feedY(0, i);
      draw(`M108 ${py}H${x}V${fy}`, t.item, t.rate);
      tags.push(...tag((112 + x) / 2, py, fmt(t.rate), 1, 1));
      m.sides.push({ id: t.from, x: 20, y, item: t.item });
    });
    outs.forEach((net, k) => {
      const mine = m.to.filter((t) => t.net === net), mid = (outY(0, k) + outY(rows - 1, k)) / 2, tr = xe + 36 + k * 14;
      const total = net.rate + net.spare;
      draw(`M${outX(k)} ${mid}H${tr}`, net.item, total);
      const ys = mine.map((t) => at(m.to.indexOf(t), m.to.length) + 26);
      draw(`M${tr} ${Math.min(mid, ...ys)}V${Math.max(mid, ...ys)}`, net.item, total);
      mine.forEach((t, i) => {
        const y = ys[i], x2 = m.W - 116, end = t.out ? m.W : t.spare ? x2 - 4 : x2;
        const b = draw(`M${tr} ${y}H${end - (t.spare ? 0 : 11)}`, net.item, t.rate);
        if (t.spare) out.push(line(`M${end} ${y - 7}V${y + 7}`, "warn", 3)); else heads.push(head(end, y, b.w, "belt"));
        tags.push(...tag((tr + Math.min(end, x2)) / 2, y, fmt(t.rate), 1, 1));
        if (t.spare) m.sides.push({ spare: true, x: x2 + 6, y: y - 9, item: net.item }); else if (!t.out) m.sides.push({ id: t.node, x: x2 - 2, y: y - 26, item: net.item });
      });
      if (mine.length > 1) squares.push({ t: "rect", x: tr - 6, y: mid - 6, w: 12, h: 12, fill: "enamel", stroke: "belt", sw: 2 });
    });
  }
  return [...under, ...over, ...heads, ...out, ...squares, ...tags];
}

// ── to SVG, for the page ─────────────────────────────────────────────────────
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const r1 = (v) => Math.round(v * 10) / 10;
export function opsToSVG(ops) {
  return ops.map((o) => {
    if (o.t === "rect") { const i = o.stroke ? (o.sw || 1) / 2 : 0; return `<rect x="${r1(o.x + i)}" y="${r1(o.y + i)}" width="${r1(o.w - 2 * i)}" height="${r1(o.h - 2 * i)}" fill="var(--${o.fill})"${o.stroke ? ` stroke="var(--${o.stroke})" stroke-width="${o.sw}"` : ""}/>`; }
    if (o.t === "text") return `<text x="${r1(o.x)}" y="${r1(o.y)}" font-size="${o.size}" font-weight="${o.weight}" fill="var(--${o.color})" text-anchor="${o.anchor ?? "start"}"${o.halo ? ` stroke="var(--${o.halo})" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ""}>${esc(o.text)}</text>`;
    return `<path d="${o.d}" fill="${o.fill ? `var(--${o.fill})` : "none"}"${o.stroke ? ` stroke="var(--${o.stroke})" stroke-width="${o.sw}" stroke-linecap="${o.cap ?? "butt"}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash.join(" ")}"` : ""}/>`;
  }).join("");
}

// ── the live sheet ───────────────────────────────────────────────────────────
const LETTERS = "ABCDEF";
const wordsEl = (ws) => h("span", { class: "t", "aria-hidden": "true" }, ws.map((w) => h("span", { class: "w-" + w.kind }, w.after ? [h("b", { text: w.text }), " ", h("span", { class: "u", text: w.after })] : w.num ? [w.num, " ", h("span", { class: "u", text: w.unit })] : w.text)));

export class Sheet {
  /** on: { choose(recipeId|null), keep(recipeId), zoom(dir, event), scroll() } */
  constructor(box, on) {
    this.box = box; this.on = on; this.hover = null; this.plates = new Map();
    this.canvas = h("div", { class: "canvas" });
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.setAttribute("aria-hidden", "true");
    this.canvas.append(this.svg);
    box.append(this.canvas);
    this.canvas.addEventListener("click", (e) => {
      if (this.dragged) return;
      const b = e.target.closest("[data-line]");
      if (b) { if (e.shiftKey) on.keep(b.dataset.line); else on.choose(b.dataset.line === this.chosen && this.model.kind !== "bank" ? null : b.dataset.line); return; }
      const c = e.target.closest("[data-k]");
      if (c) { this.pick = this.pick === +c.dataset.k ? null : +c.dataset.k; this.paint(); on.pick?.(this.pick); }
    });
    const point = (id) => { if (id === this.hover) return; this.hover = id; if (this.model?.kind !== "bank") this.paint(); };
    this.canvas.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse") point(e.target.closest("[data-line]")?.dataset.line ?? null); });
    this.canvas.addEventListener("pointerleave", () => point(null));
    this.canvas.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) point(e.target.dataset.line ?? null); });
    this.canvas.addEventListener("focusout", () => point(null));
    rove(this.canvas, "button", { onMove: (el) => this.show(el) });
  }
  /** Bring a plate into the part of the sheet on screen. */
  show(el, smooth = true) {
    const b = this.box, r = el.getBoundingClientRect(), q = b.getBoundingClientRect(), m = 28;
    const dx = r.left < q.left + m ? r.left - q.left - m : r.right > q.right - m ? r.right - q.right + m : 0, dy = r.top < q.top + m ? r.top - q.top - m : r.bottom > q.bottom - m ? r.bottom - q.bottom + m : 0;
    if (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1) b.scrollBy({ left: dx, top: dy, behavior: smooth && !still() ? "smooth" : "auto" });
    else el.scrollIntoView({ block: "nearest", behavior: smooth && !still() ? "smooth" : "auto" });
  }
  draw(model, { chosen = null, kept = [], ghost = false } = {}) {
    const old = this.model, was = document.activeElement?.closest?.(".canvas") === this.canvas ? document.activeElement : null, key = was && (was.dataset.line ?? "#" + was.dataset.k);
    this.model = model; this.chosen = chosen; this.kept = kept;
    if (old?.kind !== model.kind || old?.id !== model.id) this.pick = null;
    this.canvas.className = "canvas " + model.kind + (model.small ? " small" : "") + (model.S > 1 ? " big" : "") + (ghost ? " ghost" : "");
    for (const [p, v] of [["width", model.W], ["height", model.H]]) { this.canvas.style.setProperty(p, v + "px"); this.svg.setAttribute(p, v); }
    const seen = new Set(), moving = old?.kind === model.kind && old?.small === model.small;
    const put = (id, make, x, y, w) => {
      seen.add(id);
      const next = make(), now = this.plates.get(id);
      if (now && moving && now.tagName === next.tagName) { now.replaceChildren(...next.childNodes); for (const a of [...now.attributes]) if (a.name !== "style") now.removeAttribute(a.name); for (const a of next.attributes) now.setAttribute(a.name, a.value); } else { now?.remove(); this.plates.set(id, next); this.canvas.append(next); if (old) next.classList.add("new"); }
      const el = this.plates.get(id);
      for (const [p, v] of [["left", x], ["top", y], ["width", w]]) if (v != null) el.style.setProperty(p, v + "px");
      return el;
    };
    const ops = this.place(model, put);
    for (const [id, el] of this.plates) if (!seen.has(id)) { el.remove(); this.plates.delete(id); }
    // The order on screen is the reading and arrow-key order.
    for (const id of seen) this.canvas.append(this.plates.get(id));
    this.stops();
    this.paint(moving && old !== model ? old : null);
    if (was) { const el = [...this.plates.values()].find((x) => (x.dataset.line ?? "#" + x.dataset.k) === key); if (el && document.activeElement !== el) el.focus({ preventScroll: true }); }
    return ops;
  }
  place(m, put) {
    const label = (L) => speak(L) + (this.kept.includes(L.recipe.id) ? ` Highlighted ${LETTERS[this.kept.indexOf(L.recipe.id)]}.` : "");
    const keep = (L) => { const i = this.kept.indexOf(L.recipe.id); return i < 0 ? null : h("span", { class: "keep", text: LETTERS[i], "aria-hidden": "true" }); };
    if (m.kind === "wide") for (const p of m.plates) put(p.id, () => h("button", { class: "plate", type: "button", "data-line": p.L.recipe.id, "aria-label": label(p.L), title: m.small ? nameOf(p.L) : null }, symbol(p.sym, p.count, { small: m.small }), keep(p.L), m.small ? h("span", { class: "nm", text: nameOf(p.L), "aria-hidden": "true" }) : wordsEl(p.words)), p.x, p.y, p.w);
    if (m.kind === "tall") for (const r of m.rows) {
      const body = [r.sym ? symbol(r.sym, r.count) : h("span", { class: "nosym" }), r.L ? keep(r.L) : null, wordsEl(r.words)];
      const el = put(r.id, () => (r.L ? h("button", { class: "row", type: "button", "data-line": r.L.recipe.id, "aria-label": label(r.L) }, body) : h("div", { class: "row src" }, body, h("span", { class: "vh", text: r.words.map((w) => w.text).join(" ") }))), 0, r.y - 9);
      el.style.setProperty("height", r.h + "px"); el.style.setProperty("--xs", m.xs + "px"); el.style.setProperty("--sw", m.sw + "px");
    }
    if (m.kind === "bank") {
      for (const c of m.cells) { const el = put("k" + c.i, () => h("button", { class: "cell", type: "button", "data-k": c.i, "aria-label": `${building(m.L)} ${c.i + 1} of ${m.L.built}` }, symbol(m.L.recipe.b, c.i + 1)), c.x, c.y, m.sw); el.style.setProperty("height", m.sh + "px"); }
      if (m.more) put("more", () => h("p", { class: "more", text: `and ${fmt(m.more)} more the same` }), m.left, m.y0 + m.rows * m.rowH + 2);
      sheetOps(m); // places the neighbours
      (m.sides ?? []).forEach((s, i) => {
        const L = m.flow.lines.get(s.id), name = L ? nameOf(L) : itemName(s.item);
        if (s.spare) return put("s" + i, () => h("span", { class: "w-tag side-tag", text: "spare" }), s.x, s.y);
        const x = L ? null : extraction(s.item, m.flow.sources.find((r) => r.item === s.item)?.rate ?? 0, m.picks?.[s.item]), sym = L ? symbol(L.recipe.b, L.built) : x ? symbol(x.by, x.count) : h("span", { class: "nosym" });
        put("s" + i, () => h(L ? "button" : "div", { class: "plate side", type: L ? "button" : null, "data-line": L?.recipe.id, "aria-label": L ? speak(L) : null }, sym, h("span", { class: "t" }, wrapText(name, 104, 15, 650, 112).map((t) => h("span", { class: "w-name", text: t })))), s.x, s.y, 112);
      });
      if (m.narrow) {
        put("in", () => h("p", { class: "flowlist" }, m.inn.map((t) => h("span", null, h("b", { text: fmt(t.rate) }), " ", h("span", { class: "u", text: perMin(t.item) }), ` ${itemName(t.item)} in`))), 16, 8);
        put("out", () => h("p", { class: "flowlist" }, m.to.map((t) => h("span", null, h("b", { text: fmt(t.rate) }), " ", h("span", { class: "u", text: perMin(t.item) }), t.out ? " out" : t.spare ? " spare" : " to " + nameOf(m.flow.lines.get(t.node))))), 16, m.y0 + m.rows * m.rowH + (m.more ? 26 : 0) + 2);
      }
    }
  }
  /** One Tab stop: the chosen line, or the first. */
  stops() {
    const bs = [...this.canvas.querySelectorAll("button")], at = bs.find((b) => b.dataset.line === this.chosen && this.model.kind !== "bank") ?? bs.find((b) => b.classList.contains(this.model.kind === "bank" ? "cell" : "plate")) ?? bs[0];
    for (const b of bs) b.tabIndex = b === at ? 0 : -1;
  }
  /** What's traced: a line and everything it takes from or feeds. */
  marks(act = this.model.kind === "bank" ? null : this.hover ?? this.chosen) {
    return marksFor(this.model.flow, act, this.kept);
  }
  paint(from = null) {
    const m = this.model;
    if (!m) return;
    const marks = this.marks();
    m.chosen = this.chosen && "m:" + this.chosen; m.pick = this.pick;
    for (const [id, el] of this.plates) {
      if (el.dataset.line) { el.setAttribute("aria-pressed", String(el.dataset.line === this.chosen && m.kind !== "bank")); el.classList.toggle("away", m.kind !== "bank" && !marks.node(id)); el.classList.toggle("lit", el.dataset.line === this.hover); }
      if (el.dataset.k != null) { el.setAttribute("aria-pressed", String(+el.dataset.k === this.pick)); el.classList.toggle("away", this.pick != null && +el.dataset.k !== this.pick); }
    }
    cancelAnimationFrame(this.raf);
    const put = (mm) => { this.svg.innerHTML = opsToSVG(sheetOps(mm, marks)); };
    if (!from || from.kind !== "wide" || still() || m.segs.length > 400) return put(m);
    // Belts slide with their symbols: a belt with the same bends moves, others just appear.
    const byNet = (x) => { const g = new Map(); for (const s of x.segs) { const k = s.net.id; (g.get(k) ?? g.set(k, []).get(k)).push(s); } return g; };
    const a = byNet(from), t0 = performance.now(), same = new Map();
    for (const [k, segs] of byNet(m)) { const o = a.get(k); if (o?.length === segs.length && segs.every((s, i) => (s.x1 === s.x2) === (o[i].x1 === o[i].x2))) segs.forEach((s, i) => same.set(s, o[i])); }
    const lab = new Map(from.labels.map((l) => [l.key, l])), sq = new Map(from.squares.map((s, i) => [s.net.id + i, s]));
    const mix = (p, q, f) => p + (q - p) * f;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 220), f = 1 - (1 - t) ** 3;
      if (t >= 1) return put(m);
      put({ ...m, segs: m.segs.map((s) => { const o = same.get(s); return o ? { ...s, x1: mix(o.x1, s.x1, f), x2: mix(o.x2, s.x2, f), y1: mix(o.y1, s.y1, f), y2: mix(o.y2, s.y2, f), hops: [] } : s; }),
        squares: m.squares.map((s, i) => { const o = sq.get(s.net.id + i); return o ? { ...s, x: mix(o.x, s.x, f), y: mix(o.y, s.y, f) } : s; }),
        labels: m.labels.map((l) => { const o = lab.get(l.key); return o ? { ...l, x: mix(o.x, l.x, f), y: mix(o.y, l.y, f) } : l; }) });
      this.raf = requestAnimationFrame(step);
    };
    step(t0);
  }
  focusLine(id) { const el = [...this.plates.values()].find((x) => x.dataset.line === id && x.matches("button")); el?.focus({ preventScroll: true }); return el; }
  plateOf(id) { return this.plates.get("m:" + id) ?? null; }
  destroy() { cancelAnimationFrame(this.raf); clear(this.box); }
}
/** Drag a sheet that's larger than its box. Returns what says whether a press was a drag. */
export function pannable(p, state = {}) {
  let from = null;
  p.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button === 0 && (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1)) from = [e.clientX, e.clientY, p.scrollLeft, p.scrollTop]; state.dragged = false; });
  const move = (e) => {
    if (!p.isConnected) { removeEventListener("pointermove", move); removeEventListener("pointerup", up); return; }
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (!state.dragged && Math.hypot(dx, dy) < 5) return;
    state.dragged = true; p.classList.add("drag");
    p.scrollLeft = from[2] - dx; p.scrollTop = from[3] - dy;
  };
  const up = () => { if (!from) return; from = null; p.classList.remove("drag"); setTimeout(() => (state.dragged = false)); };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  return state;
}
export { nameOf as lineName, building as buildingName };
