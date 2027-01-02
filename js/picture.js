// What goes in a saved picture. Each part is { w, h, ops }, and `compose` stacks them: title,
// sheet, panels, foot. The same models and symbols as the page, with every box and select as
// plain text and the buttons left out.
import { perMin, mwParts, mwText } from "./ui.js";
import { widthOf, wrapText, wideModel, bankModel, sheetOps, marksFor, lineName, buildingName, plural } from "./sheet.js";
import { symbolOf, countSize } from "./lib/symbols.js";
import { extraction, byBuilding, machineCount, mainItem, lineId, beltFor } from "./lib/flow.js";
import { fmt, pct, itemName, BELTS, isConversion, recipeById } from "./lib/game.js";
import { splitModel, grouped, moreText } from "./splitsheet.js";
import { drawn } from "./split.js";

const M = 24, LETTERS = "ABCDEF", SX = 112.5;
export const CREDIT = "Independent fan project, not affiliated with Coffee Stain Studios. Data: greeny/SatisfactoryTools, game 1.0.";
const T = (x, y, text, size, o = {}) => ({ t: "text", x, y, text, size, weight: 400, color: "ink", ...o });
const width = (text, size, weight = 400, wide = false) => widthOf(text, size, weight, wide ? 125 : SX);
const G = (x, y, ops, o = {}) => ({ t: "group", x, y, ops, ...o });
const wrap = (text, max, size, weight, wide) => wrapText(text, max, size, weight, wide ? 125 : SX);

// ── runs of words: { text, weight?, color?, size?, tag? } ────────────────────
const sizeR = (r) => r.size ?? 13;
const widthR = (r) => width(r.text, sizeR(r), r.weight) + (r.tag ? 10 : 0);
const widthL = (l) => l.reduce((t, r) => t + widthR(r), 0);
/** One line of runs from x, baseline y; anchored at its right edge with `end`. */
function lineOps(l, x, y, end) {
  let at = end ? x - widthL(l) : x;
  return l.flatMap((r) => {
    const w = widthR(r), out = r.tag
      ? [{ t: "rect", x: at, y: y - 13, w: w, h: 18, fill: r.tag === "warn" ? "warn-bg" : "panel", ...(r.tag === "warn" ? {} : { stroke: "ink", sw: 1.5 }) }, T(at + 5, y, r.text, 12, { weight: 600, color: r.tag === "warn" ? "warn" : "ink" })]
      : [T(at, y, r.text, sizeR(r), { weight: r.weight ?? 400, color: r.color ?? "ink" })];
    at += w;
    return out;
  });
}
const num = (n, unit, size = 13) => [{ text: n, weight: 650, size }, { text: " " + unit, color: "ink-2", size }];

/** An equipment symbol `w` wide. look: "away", "ghost" or "on". */
export function symbolOps(key, count, x, y, w, { look, small } = {}) {
  const S = symbolOf(key), t = typeof count === "number" ? fmt(count, 0) : count ?? "", k = w / 96, away = look === "away", on = look === "on";
  const size = countSize(t) * (w < 72 ? 1.17 : 1), sw = (away ? 1.25 : 2) * (w < 90 ? Math.min(1.5, 90 / w) : 1);
  return G(x, y, [
    { t: "path", d: S.d, fill: away ? "enamel" : on ? "chosen" : "plate", stroke: away ? "edge" : "ink", sw, dash: look === "ghost" ? [6, 4] : null },
    ...(S.inner && !small ? [{ t: "path", d: S.inner, stroke: on ? "on-chosen" : away ? "edge" : "ink", sw }] : []),
    T(S.cx, S.cy + size * 0.36, t, size, { weight: 650, anchor: "middle", color: on ? "on-chosen" : away ? "ink-2" : "ink" }),
  ], { k });
}

// ── tables ───────────────────────────────────────────────────────────────────
// cols: [{ head: line|lines, end?, bar? }], rows: [{ cells: [{ lines, sym?, bar? }], rule? }]
const LINE = 18;
const cellW = (c) => (c.sym ? 64 + (widthL(c.lines[0] ?? []) ? 12 : 0) : 0) + Math.max(0, ...c.lines.map(widthL)) + (c.bar != null ? 180 : 0);
export function tablePart(cols, rows, min = 0) {
  const gap = 24, heads = cols.map((c) => (c.head ?? []).map((l) => l.map((r) => ({ size: 13, weight: 550, color: "ink-2", ...r }))));
  const w = cols.map((c, i) => Math.ceil(Math.max(...heads[i].map(widthL), ...rows.map((r) => (r.cells[i] ? cellW(r.cells[i]) : 0)), 0)));
  const total = () => w.reduce((t, x) => t + x, 0) + gap * (cols.length - 1);
  const slack = Math.max(0, min - total()) / cols.length;
  if (slack) for (let i = 0; i < w.length; i++) w[i] += slack;
  const W = total(), ops = [], xs = w.map((_, i) => w.slice(0, i).reduce((t, x) => t + x + gap, 0));
  const headH = Math.max(1, ...heads.map((x) => x.length)) * 17 + 10;
  heads.forEach((ls, i) => ls.forEach((l, k) => ops.push(...lineOps(l, cols[i].end ? xs[i] + w[i] : xs[i], headH - 10 - (ls.length - 1 - k) * 17, cols[i].end))));
  ops.push({ t: "path", d: `M0 ${headH}H${W}`, stroke: "ink", sw: 2 });
  let y = headH + 1;
  rows.forEach((r, n) => {
    const hh = Math.max(36, ...r.cells.map((c) => Math.max(c.lines.length * LINE + 14, c.sym ? 54 : 0)));
    if (n) ops.push({ t: "path", d: `M0 ${y}H${W}`, stroke: r.rule ? "ink" : "rule", sw: 1 });
    r.cells.forEach((c, i) => {
      const end = cols[i]?.end, x = end ? xs[i] + w[i] : xs[i], top = y + (hh - c.lines.length * LINE) / 2 + 13;
      if (c.sym) ops.push(symbolOps(c.sym.key, c.sym.count, x, y + (hh - 40) / 2, 64, { small: true }));
      if (c.bar != null) ops.push({ t: "rect", x, y: y + hh / 2 - 6, w: Math.max(1, (w[i] * c.bar) / 100), h: 12, fill: "ink" });
      c.lines.forEach((l, k) => ops.push(...lineOps(l, x + (c.sym ? 76 : 0), top + k * LINE, end)));
    });
    y += hh;
  });
  return { w: W, h: y, ops };
}

/** A table on the page, read into cells. Folded columns are included; buttons aren't. */
export function readTable(el) {
  const ths = [...el.querySelectorAll("thead th")];
  const cols = ths.map((t) => ({ head: readCell(t, {}).lines.filter((l) => l.length), end: t.classList.contains("r") }));
  const rows = [...el.querySelectorAll("tbody tr:not(.more-r)")].map((tr) => ({ rule: tr.classList.contains("newg"), cells: [...tr.children].filter((c) => !c.matches(".more-c")).map((c) => readCell(c)) }));
  return { cols, rows };
}
function readCell(td, base) {
  const out = { lines: [[]] }, fresh = () => { if (out.lines.at(-1).length) out.lines.push([]); };
  const walk = (node, look) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        let text = n.data.replace(/\s+/g, " ");
        const l = out.lines.at(-1);
        if (!l.length || /\s$/.test(l.at(-1).text)) text = text.trimStart();
        if (text) l.push({ text, ...look });
        continue;
      }
      if (n.nodeType !== 1 || n.matches(".vh, button:not(.pickc, .m)")) continue;
      if (n.matches("svg")) { if (n.dataset.sym) out.sym = { key: n.dataset.sym, count: n.textContent }; continue; }
      if (n.matches("br")) { fresh(); continue; }
      const cs = getComputedStyle(n);
      if (cs.display === "none") continue;
      const bar = n.style.getPropertyValue("--w");
      if (bar) { out.bar = parseFloat(bar); continue; }
      if (n.matches(".tag, .w-tag")) { const l = out.lines.at(-1); l.push({ text: n.textContent, tag: n.matches(".w-tag") ? "warn" : "ink", size: 12, weight: 600 }, { text: " " }); continue; }
      const block = /^(block|flex|grid|list-item)$/.test(cs.display) && !n.matches("button");
      if (block) fresh();
      walk(n, base ?? { weight: +cs.fontWeight >= 600 ? 650 : 400, color: n.matches(".u, .two-l, .two-l *") ? "ink-2" : "ink" });
      if (block) fresh();
    }
  };
  walk(td, base ?? { weight: +getComputedStyle(td).fontWeight >= 600 ? 650 : 400, color: "ink" });
  out.lines = out.lines.map((l) => { while (l.length && !l.at(-1).text.trim()) l.pop(); if (l.length) l[l.length - 1].text = l.at(-1).text.trimEnd(); return l; }).filter((l) => l.length);
  return out;
}

// ── the plan ─────────────────────────────────────────────────────────────────
const unitless = (i) => (perMin(i) === "/min" ? "" : " m³");
/** "10 Modular Frame, 60 m³ Fuel /min" */
export const planTitle = (st) => st.targets.filter((t) => t.item && t.rate > 0).map((t) => `${fmt(t.rate, 4)}${unitless(t.item)} ${itemName(t.item)}`).join(", ") + " /min";
function planLine(info) {
  const { st, out } = info, n = machineCount(out.res), alts = st.alts.filter((id) => recipeById[id]?.alt).length;
  const lead = out.state === "ok" ? "" : out.state === "recipe" ? "The rest takes " : "Would take ";
  return lead + [`${fmt(n, 0)} ${plural("machine", n)}`, mwText(out.res.power), `up to ${pct(st.maxClock, 0)}`, BELTS[st.belt].name.replace("Belt ", "") + " belts",
    st.objective === "resources" ? null : `least ${st.objective}`,
    alts || st.off.length || st.alts.some((id) => isConversion(recipeById[id] ?? {})) ? [alts ? `${alts} ${plural("alternate", alts)} on` : null, st.off.length ? `${st.off.length} standard off` : null, st.alts.some((id) => isConversion(recipeById[id] ?? {})) ? "converters on" : null].filter(Boolean).join(", ") : "standard recipes"].filter(Boolean).join(", ");
}

const EDGE_IN = 216, EDGE_OUT = 196;
/** What's typed at the edges, as text. port: where the belt meets the block. */
function edgeBlocks({ st, flow, picks, out }, { compact } = {}) {
  const src = flow.sources.map((r) => {
    const x = extraction(r.item, r.rate, picks?.[r.item]);
    if (compact) return { item: r.item, h: 42, port: 19, ops: [T(0, 15, itemName(r.item), 13, { weight: 650 }), ...lineOps(num(fmt(r.rate), perMin(r.item)), 0, 33), ...(x ? [symbolOps(x.by, x.count, EDGE_IN - M - 56, 2, 56, { small: true })] : [])] };
    const at = st.inputs.find((i) => i.item === r.item && i.rate != null)?.rate, lack = out.state === "limit" && out.short.some((s) => s.item === r.item), ops = [], W = EDGE_IN - M - 16;
    let y = 15;
    for (const l of wrap(itemName(r.item), W, 15, 650)) { ops.push(T(0, y, l, 15, { weight: 650 })); y += 19; }
    ops.push(...lineOps(num(fmt(r.rate), perMin(r.item)), 0, y)); y += 18;
    if (at != null) { ops.push(T(0, y, `${fmt(at, 4)} at most`, 13, { color: lack ? "bad" : "ink", weight: lack ? 650 : 400 })); y += 18; }
    let port = y - 22;
    if (x) {
      ops.push(symbolOps(x.by, x.count, W - 48, y - 8, 64, { small: true }));
      port = y + 6; y += 50;
      for (const l of wrap(`${x.name} at 100%${x.usesPurity ? `, ${x.purity} nodes` : ""}`, W, 13)) { ops.push(T(0, y, l, 13)); y += 17; }
    }
    return { item: r.item, h: y, port, ops, gap: 20 };
  });
  const by = new Map();
  for (const t of st.targets) if (t.rate > 0) by.set(t.item, (by.get(t.item) ?? 0) + t.rate);
  const outs = [...by].map(([item, rate]) => {
    const stuck = out.state === "recipe" && out.stuck.includes(item), ops = []; let y = 15;
    for (const l of wrap(itemName(item), EDGE_OUT - M - 18, 15, 650)) { ops.push(T(0, y, l, 15, { weight: 650, color: stuck ? "bad" : "ink" })); y += 19; }
    ops.push(...lineOps([{ text: fmt(rate, 4), weight: 650, size: 18 }, { text: " " + perMin(item), color: "ink-2" }], 0, y + 5));
    return { item, h: y + 22, port: y - 1, ops, gap: 10 };
  });
  return { src, out: outs };
}
const panelRect = (x, w, h) => ({ t: "rect", x, y: 0, w, h, fill: "panel" });

/** Lines at full size, with both edges. marks dims what isn't traced. */
function sheetPart(info, W, { marks, kept = [], rates = true } = {}) {
  const E = edgeBlocks(info), m = wideModel({ res: info.out.res, flow: info.flow, W: W - EDGE_IN - EDGE_OUT, H: 200, S: 1, cap: info.cap, ends: E, pad: 28 });
  m.short = info.out.state === "limit" ? info.out.short : [];
  m.portOf = (i) => E.src.find((e) => e.item === i)?.port ?? 0;
  const mid = modelOps(m, { marks, kept, rates, ghost: info.out.state === "limit" }), w = EDGE_IN + m.W + EDGE_OUT;
  return { w, h: m.H, ops: [{ t: "rect", x: 0, y: 0, w, h: m.H, fill: "enamel" }, panelRect(0, EDGE_IN, m.H), panelRect(w - EDGE_OUT, EDGE_OUT, m.H), G(EDGE_IN, 0, mid),
    ...E.src.map((e) => G(M, m.pos.get("src:" + e.item).y, e.ops)), ...E.out.filter((e) => m.pos.has("out:" + e.item)).map((e) => G(w - EDGE_OUT + 18, m.pos.get("out:" + e.item).y, e.ops))] };
}

/** Everything a model shows: belts, symbols and the writing beside them. */
function modelOps(m, { marks, kept = [], chosen, rates = true, ghost = false } = {}) {
  const ops = sheetOps(m, marks).filter((o) => rates || !o.rate), look = (id, L) => (marks && !marks.node(id) ? "away" : L && chosen === L.recipe.id ? "on" : ghost ? "ghost" : undefined);
  const letter = (L, x, y) => { const i = L ? kept.indexOf(L.recipe.id) : -1; return i < 0 ? [] : [{ t: "rect", x, y, w: 18, h: 18, fill: "panel", stroke: "ink", sw: 1.5 }, T(x + 9, y + 13.5, LETTERS[i], 12, { weight: 700, anchor: "middle" })]; };
  const words = (ws, x, y, k, away) => ws.flatMap((w) => {
    const size = w.kind === "name" ? 15 * k : w.kind === "tag" ? 12 : 13 * k, lh = w.kind === "name" ? 19 * k : w.kind === "tag" ? 18 : 17 * k, color = away ? "ink-2" : w.kind === "short" ? "bad" : "ink", at = y;
    y += lh;
    if (w.kind === "tag") return lineOps([{ text: w.text, tag: "warn", size: 12, weight: 600 }], x, at + 14);
    if (w.after || w.num) return lineOps([{ text: w.after ? w.text : w.num, weight: w.after ? 650 : 400, size, color }, { text: " " + (w.after ?? w.unit), size, color: "ink-2" }], x, at + size);
    return [T(x, at + size, w.text, size, { weight: w.kind === "name" ? (away ? 500 : 650) : w.kind === "short" ? 650 : 400, color })];
  });
  if (m.kind === "wide") for (const p of m.plates) { const l = look(p.id, p.L); ops.push(symbolOps(p.sym, p.count, p.x, p.y, p.sw, { look: l, small: m.small }), ...letter(p.L, p.x + p.sw - 8, p.y - 8), ...words(p.words, p.x, p.y + p.sh + 5, p.k, l === "away")); }
  if (m.kind === "tall") for (const r of m.rows) { const l = look(r.id, r.L); if (r.sym) ops.push(symbolOps(r.sym, r.count, m.xs, r.y, m.sw, { look: l })); ops.push(...letter(r.L, m.xs + m.sw - 12, r.y - 7), ...words(r.words, m.tx, r.y - 3, 1, l === "away")); }
  if (m.kind === "bank") {
    for (const c of m.cells) ops.push(symbolOps(m.L.recipe.b, c.i + 1, c.x, c.y, m.sw, { look: m.pick != null && m.pick !== c.i ? "away" : undefined }));
    if (m.more) ops.push(T(m.left, m.y0 + m.rows * m.rowH + 14, `and ${fmt(m.more)} more the same`, 13));
    for (const s of m.sides ?? []) {
      if (s.spare) { ops.push(...lineOps([{ text: "spare", tag: "warn", size: 12 }], s.x, s.y + 13)); continue; }
      const L = m.flow.lines.get(s.id), x = L ? null : extraction(s.item, m.flow.sources.find((r) => r.item === s.item)?.rate ?? 0, m.picks?.[s.item]);
      if (L || x) ops.push(symbolOps(L ? L.recipe.b : x.by, L ? L.built : x.count, s.x, s.y, 96));
      wrap(L ? lineName(L) : itemName(s.item), 120, 15, 650).forEach((t, i) => ops.push(T(s.x, s.y + 80 + i * 19, t, 15, { weight: 650 })));
    }
  }
  return ops;
}

function bankPart(info, W, { pick = null, rates }) {
  const m = bankModel({ res: info.out.res, flow: info.flow, id: "m:" + info.chosen, W: W - 2 * M, H: 300, cap: info.cap, picks: info.picks });
  m.pick = pick;
  return { w: W, h: m.H, ops: [{ t: "rect", x: 0, y: 0, w: W, h: m.H, fill: "enamel" }, G(M, 0, modelOps(m, { rates }))] };
}

/** The part of the sheet that's in its window now, at its level, highlighted as it is. */
function screenPart(info, { rates }) {
  const { model: m, box } = info, marks = m.kind === "bank" ? undefined : marksFor(info.flow, info.chosen, info.kept), q = box.getBoundingClientRect(), tall = m.kind === "tall" || m.narrow;
  const top = tall ? Math.max(0, 110 - q.top) : 0, w = tall ? m.W : Math.min(box.clientWidth, m.W), h = tall ? Math.max(120, Math.min(m.H, innerHeight - q.top) - top) : Math.min(box.clientHeight, m.H);
  const x = tall ? 0 : box.scrollLeft, y = tall ? top : box.scrollTop;
  const mid = (at) => G(at, 0, [G(-x, -y, modelOps(m, { marks, kept: info.kept, chosen: m.kind === "bank" ? null : info.chosen, rates, ghost: info.out.state === "limit" }))], { clip: [w, h] });
  if (tall || m.kind === "bank") return { w, h, ops: [{ t: "rect", x: 0, y: 0, w, h, fill: "enamel" }, mid(0)] };
  const E = edgeBlocks(info, { compact: info.flow.sources.length > 3 }), W = EDGE_IN + w + EDGE_OUT;
  const side = (l, k, at) => G(at, 0, l.filter((e) => m.pos.has(k + e.item)).map((e) => G(0, m.pos.get(k + e.item).y + (m.ports.get(k + e.item) ?? 0) - e.port - y, e.ops)), { clip: [EDGE_IN - M, h] });
  return { w: W, h, ops: [{ t: "rect", x: 0, y: 0, w: W, h, fill: "enamel" }, mid(EDGE_IN), panelRect(0, EDGE_IN, h), panelRect(W - EDGE_OUT, EDGE_OUT, h), side(E.src, "src:", M), side(E.out, "out:", W - EDGE_OUT + 18)] };
}

/** The List, and the totals by building beside it. */
function planPanels(info, W) {
  const { out: { res }, flow, cap } = info;
  const pack = (bits, max) => { const ls = [[]]; bits.forEach((b, i) => { const last = i === bits.length - 1 ? b : [...b, { text: ", " }]; if (ls.at(-1).length && widthL(ls.at(-1)) + widthL(last) > max) ls.push([]); ls.at(-1).push(...last); }); return ls; };
  const one = (text, weight) => ({ lines: [[{ text, weight }]] });
  const list = tablePart(
    [{ head: [[{ text: "Line" }]] }, { head: [[{ text: "Build" }]] }, { head: [[{ text: "Clock" }]], end: true }, { head: [[{ text: "Power, MW" }]], end: true }, { head: [[{ text: "Takes, /min" }]] }, { head: [[{ text: "Makes, /min" }]] }, { head: [[{ text: "Belt" }]] }],
    [...flow.lines.values()].map((L) => ({ cells: [one(lineName(L), 650), { lines: [[{ text: fmt(L.built, 0), weight: 650 }, { text: " " + buildingName(L) }]] }, one(pct(L.clock)), one(fmt(L.power, 1)),
      { lines: pack(L.in.map(([i, n]) => [{ text: `${fmt(n)}${unitless(i)} ${itemName(i)}` }]), 250) },
      { lines: [...pack(L.out.map(([i, n], k) => [{ text: fmt(n), weight: 650 }, { text: unitless(i) + (k || i !== mainItem(L) ? " " + itemName(i) : "") }]).map((b) => b.filter((r) => r.text)), 180), ...flow.nets.filter((n) => n.from === lineId(L) && n.spare > 1e-4).map((n) => [{ text: `${fmt(n.spare)}${unitless(n.item)} spare`, tag: "warn", size: 12 }])] },
      one(beltFor(mainItem(L), L.out[0][1], cap).text)] })));
  const tot = { w: 210, h: 0, ops: [] };
  for (const b of byBuilding(res)) { tot.ops.push(symbolOps(b.b, b.count, 0, tot.h, 80), T(92, tot.h + 20, b.name, 13, { weight: 650 }), ...lineOps(num(...mwParts(b.power)), 92, tot.h + 38)); tot.w = Math.max(tot.w, 92 + width(b.name, 13, 650)); tot.h += 62; }
  const x = Math.max(list.w + 56, W - 2 * M - tot.w);
  return { w: x + tot.w, h: Math.max(list.h, tot.h), ops: [...list.ops, G(x, 0, tot.ops)], x: M };
}

// ── a splitter build ─────────────────────────────────────────────────────────
function splitPart(info, W, { rates }) {
  const b = info.split, D = drawn(b, info.opened);
  if (D.tooMany) return null;
  const pm = perMin(b.item), list = (l) => (info.own ? l.map((x, i) => ({ key: i, x, i, n: 1, all: [i] })) : grouped(l));
  const block = (e, k) => {
    const g = b.got[e.i], ops = [], belts = k === "in" ? b.inBelts[e.i] : g.belts; let y = 15;
    for (const l of wrap(e.x.group ?? (e.x.label || (k === "in" ? "Input " : "Output ") + (e.i + 1)), 156, 15, 650)) { ops.push(T(0, y, l, 15, { weight: 650 })); y += 19; }
    ops.push(...lineOps([...(k === "out" && e.n === 1 ? [{ text: g.share + ", " }] : []), ...num(fmt(k === "in" ? e.x.rate : g.rate, 4), pm + (e.n > 1 ? " each" : ""))], 0, y));
    if (belts > 1) { y += 18; ops.push(T(0, y, `on ${belts} ${b.liquid ? "pipes" : "belts"}`, 13)); }
    return { ...e, h: y + 6, port: y - 4, ops };
  };
  const E = { ins: list(b.ins).map((e) => block(e, "in")), outs: list(b.outs).map((e) => block(e, "out")) };
  const m = splitModel(b, D, E, { W: W - EDGE_IN - EDGE_OUT, H: 200, top: 28 }), w = EDGE_IN + m.W + EDGE_OUT;
  const joints = D.joints.flatMap((j) => {
    const { x, y } = m.pos.get(j.id), n = D.more.get(j.id), no = b.liquid ? j.name.split(" ")[1] : String(j.no);
    return [b.liquid || j.split ? { t: "rect", x, y, w: 24, h: 24, fill: "plate", stroke: "ink", sw: 2 } : { t: "path", d: `M${x + 12} ${y - 2}L${x + 26} ${y + 12}L${x + 12} ${y + 26}L${x - 2} ${y + 12}Z`, fill: "plate", stroke: "ink", sw: 2 }, T(x + 12, y + 16.3, no, 12, { weight: 700, anchor: "middle" }), ...(n ? [T(x, y + 41, moreText(n), 13, { weight: 550 })] : [])];
  });
  return { w, h: m.H, ops: [{ t: "rect", x: 0, y: 0, w, h: m.H, fill: "enamel" }, panelRect(0, EDGE_IN, m.H), panelRect(w - EDGE_OUT, EDGE_OUT, m.H), G(EDGE_IN, 0, [...sheetOps(m).filter((o) => rates || !o.rate), ...joints]),
    ...E.ins.map((e) => G(M, m.pos.get("src:" + e.i).y, e.ops)), ...E.outs.map((e) => G(w - EDGE_OUT + 18, m.pos.get("out:" + e.i).y, e.ops))] };
}
function stepsPart(steps, W) {
  const n = W - 2 * M >= 900 ? 2 : 1, cw = (W - 2 * M - (n - 1) * 40) / n, blocks = steps.map((s) => { const lead = s.name + " takes", ls = wrap(lead + " " + s.text, cw, 13); return { s, ls, h: ls.length * 18 + 8 }; });
  const half = blocks.reduce((t, b) => t + b.h, 0) / n, ops = []; let x = 0, y = 0, hh = 0;
  for (const b of blocks) {
    if (n > 1 && !x && y && y + b.h / 2 > half) { x = cw + 40; y = 0; }
    b.ls.forEach((l, i) => { const y1 = y + 14 + i * 18; if (i === 0 && l.startsWith(b.s.name)) ops.push(...lineOps([{ text: b.s.name, weight: 650 }, { text: l.slice(b.s.name.length) }], x, y1)); else ops.push(T(x, y1, l, 13)); });
    y += b.h; hh = Math.max(hh, y);
  }
  return { w: W - 2 * M, h: hh, ops, x: M };
}

// ── all together ─────────────────────────────────────────────────────────────
/** What can be drawn: [{ id, label }], the best first choice leading nothing. */
export function choices(info) {
  if (!info.plan) return [];
  return [{ id: "plan", label: "Whole plan" }, info.kept.length ? { id: "kept", label: "Highlighted lines" } : null,
    ...(info.chosen && info.flow.lines.get("m:" + info.chosen) ? [{ id: "machines", label: `${lineName(info.flow.lines.get("m:" + info.chosen))}’s machines` }, { id: "chain", label: "One machine’s chain" }] : []),
    info.list ? null : { id: "screen", label: "What’s on screen" }, { id: "list", label: "Only the List" }].filter(Boolean);
}
export const hasPanels = (info, what) => (info.plan ? !["machines", "chain", "screen", "list"].includes(what) : !!(info.split && info.steps));
export const hasRates = (info, what) => (info.plan ? what !== "list" : !!info.split);

/** o: { what, title, rates, panels } → { width, height, ops, bg } */
export function compose(info, o) {
  const parts = [], lines = [];
  let title = info.title, sub = info.sub, min = 760;
  if (info.plan) {
    const L = info.flow.lines.get("m:" + info.chosen);
    title = planTitle(info.st); sub = planLine(info); min = 1200;
    if (o.what === "machines") { title = `${lineName(L)}, ${fmt(L.built, 0)} ${plural(buildingName(L), L.built)} at ${pct(L.clock)}`; sub = mwText(L.power); parts.push(bankPart(info, min, o)); }
    else if (o.what === "chain") { title = `${lineName(L)}, ${buildingName(L)} ${(info.pick ?? 0) + 1} of ${fmt(L.built, 0)} at ${pct(L.clock)}`; sub = mwText(L.power / L.built); parts.push(bankPart(info, min, { ...o, pick: info.pick ?? 0 })); }
    else if (o.what === "screen") { min = 320; parts.push(screenPart(info, o)); }
    else if (o.what === "kept") { const names = info.kept.map((k, i) => `${LETTERS[i]} ${lineName(info.flow.lines.get("m:" + k))}`); lines.push([`Highlighted: ${names.join(", ")}`, "ink"]); parts.push(sheetPart(info, min, { marks: marksFor(info.flow, null, info.kept), kept: info.kept, rates: o.rates })); }
    else if (o.what === "plan") parts.push(sheetPart(info, min, { rates: o.rates }));
    if (o.what === "list" || (o.panels && hasPanels(info, o.what))) parts.push(planPanels(info, Math.max(min, parts[0]?.w ?? 0)));
  } else if (info.split) {
    const p = splitPart(info, 1100, o);
    min = 1100;
    if (p) parts.push(p); else lines.push(["Too many splitters and mergers to draw.", "ink"]);
    if (o.panels && info.steps) parts.push(stepsPart(info.steps, Math.max(min, p?.w ?? 0)));
  } else {
    (info.tables ?? []).filter(Boolean).forEach((t, i) => { const { cols, rows } = readTable(t), p = tablePart(cols, rows, min - 2 * M); if (info.names?.[i]) { p.ops = [T(0, 15, info.names[i], 15, { weight: 650 }), G(0, 24, p.ops)]; p.h += 24; } parts.push({ ...p, x: M }); });
    if (info.rows?.length) { let y = 0; const ops = info.rows.flatMap(([k, v]) => { y += 28; return [T(0, y - 9, k, 14, { color: "ink-2" }), T(380, y - 9, v, 14, { weight: 650, anchor: "end" })]; }); parts.unshift({ w: 380, h: y, ops, x: M }); }
  }
  // A plan that can't be made, or the last one that could, always says so.
  const warn = info.stop ? [info.stop, "bad"] : info.stale ? ["Last valid plan", "warn"] : null;
  const W = Math.ceil(Math.max(min, ...parts.map((p) => p.w + (p.x ? 2 * M : 0)))), ops = [];
  let y = M;
  const put = (text, size, lh, look) => { for (const l of wrap(text, W - 2 * M, size, look.weight ?? 400, look.wide)) { ops.push(T(M, y + size * 0.95, l, size, look)); y += lh; } };
  if (o.title) { if (title) put(title, 24, 31, { weight: 650, wide: true }); if (sub) put(sub, 14, 20, { color: "ink-2" }); for (const [t, color] of lines) put(t, 14, 20, { color, weight: 600 }); }
  if (warn) { if (o.title) y += 6; const ls = wrap(warn[0], W - 2 * M - 24, 14, 600), hh = ls.length * 20 + 14; ops.push({ t: "rect", x: M, y, w: W - 2 * M, h: hh, fill: warn[1] + "-bg" }); ls.forEach((l, i) => ops.push(T(M + 12, y + 21 + i * 20, l, 14, { weight: 600, color: warn[1] }))); y += hh; }
  if (y > M) y += 18;
  parts.forEach((p, i) => { if (i) y += M; if (!p.x && p.w < W) ops.push({ t: "rect", x: 0, y, w: W, h: p.h, fill: "enamel" }); ops.push(G(p.x ?? Math.floor((W - p.w) / 2), y, p.ops)); y += p.h; });
  y += M;
  put(CREDIT, 12, 17, { color: "ink-2" });
  return { width: W, height: Math.ceil(y + M - 6), bg: "panel", ops };
}
