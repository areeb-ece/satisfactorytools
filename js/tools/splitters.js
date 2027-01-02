// Belt splitter & merger: any belts in, shared over any outputs exactly. The build is drawn as
// a flow sheet, with its inputs typed at the left edge and its outputs at the right.
import { h, clear, load, save, num, select, itemBox, field, btn, closeBtn, dialog, toggle, staleTag, markStale, perMin, u, rove, nextId, WIDE, sum, icon } from "../ui.js";
import { fmt, BELTS, PIPES, isLiquid, itemName, items } from "../lib/game.js";
import { shares, beltFor } from "../lib/flow.js";
import { sheetLayout, tallLayout } from "../lib/sheetlayout.js";
import { sheetOps, opsToSVG, widthOf, pannable, lineName, plural } from "../sheet.js";
import { TOOL_DEFAULTS, dividing, tidy } from "../open.js";
import { linesRail, backs, savePic } from "../shape.js";
import { current, chosenLine } from "../plan.js";
import { build, drawn, steps } from "../split.js";

const KEY = "splitters", TOP = 44, PLAN_TOL = 1e-7;

export default {
  id: "splitters", tab: "Splitter", title: "Belt splitter & merger",
  mount(view) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    // Saved before inputs existed: one input, of the old total. (load() fills `ins` in from
    // the defaults, so the old `total` is what tells.)
    if ("total" in st || !Array.isArray(st.ins)) st.ins = [{ label: "In", rate: st.total > 0 ? st.total : st.outs.reduce((t, o) => t + (o.rate || 0), 0) }];
    delete st.total;
    if (!(st.belt >= 0 && st.belt < BELTS.length)) st.belt = BELTS.length - 1;
    if (!items[st.item]) st.item = "IronIngot";
    for (const l of [st.ins, st.outs]) for (const x of l) if (!(x.rate > 0)) x.rate = 1; // an old save could hold a blank
    const persist = () => save(KEY, st);
    const S = { opened: new Set(), chosen: null, done: new Set() };
    let b = null, W0 = 0;

    // ── the plan's line this came from, in its two stages ──────────────────
    const fromPlan = () => {
      if (!st.plan) return null;
      const { res } = current(), L = res?.lines.find((l) => l.recipe.id === chosenLine() && l.out.some(([i]) => i === st.plan.item));
      return L && dividing(L, res) ? { L, res, to: shares(res, st.plan.item) } : null;
    };
    const P = fromPlan();
    if (!P) delete st.plan;
    const machines = (x) => (x.line ? `${x.line.built} ${lineName(x.line)}` : x.out ? "Goes out" : "Spare");
    const stages = () => {
      const runs = P.to.filter((x) => x.line?.built > 1), all = P.to.reduce((t, x) => t + (x.line?.built ?? 1), 0);
      return [{ value: "between", label: "Between lines" }, ...runs.map((x) => ({ value: "to:" + x.line.recipe.id, label: `To ${x.line.built} ${lineName(x.line)} machines` })), ...(runs.length ? [{ value: "all", label: `One build for all ${all}` }] : [])];
    };
    /** What goes in and out now: the person's own numbers, or a stage worked out from the plan. */
    function sums() {
      const stage = st.plan?.stage ?? "between";
      if (!P || stage === "between") return { ins: st.ins, outs: st.outs, own: true };
      const each = (x, n) => Array.from({ length: n }, (_, i) => ({ label: n > 1 ? `${machines(x).replace(/^[\d,]+ /, "")} ${i + 1}` : machines(x), rate: x.rate / n, group: machines(x) }));
      const taker = P.to.find((x) => "to:" + x.line?.recipe.id === stage), made = P.L.out.find(([i]) => i === st.plan.item)[1];
      if (taker) return { ins: [{ label: lineName(P.L), rate: taker.rate }], outs: each(taker, taker.line.built), tol: PLAN_TOL };
      return { ins: Array.from({ length: P.L.built }, (_, i) => ({ label: P.L.built > 1 ? `${lineName(P.L)} ${i + 1}` : lineName(P.L), rate: made / P.L.built, group: `${P.L.built} ${lineName(P.L)}` })), outs: P.to.flatMap((x) => each(x, x.line?.built ?? 1)), tol: PLAN_TOL };
    }

    // ── the page ───────────────────────────────────────────────────────────
    const read = h("div", { class: "read" }), stop = h("div", { class: "stop-at" }), list = h("section", { class: "steps", "data-results": "" });
    const back = backs(KEY, (o) => `${itemName(o.item)}, ${o.ins.length} in, ${o.outs.length} out`);
    const edit = () => { persist(); back.edited(); run(); };
    const answer = h("div", { class: "answer", "data-results": "" }, read, h("div", { class: "opts" },
      opt("Item", itemBox(st.item, (id) => { st.item = id; persist(); back.edited(); beltOpt.hidden = isLiquid(id); run(true); }, { kind: "all" })),
      opt("Belts up to", select(BELTS.map((x, i) => ({ value: String(i), label: x.name.replace("Belt ", "") })).reverse(), String(st.belt), (v) => { st.belt = +v; edit(); })),
      btn("Limits", limits, { kind: "text" }), savePic(view)));
    const beltOpt = answer.querySelectorAll(".opt")[1];
    beltOpt.hidden = isLiquid(st.item);
    const swap = P ? toggle(stages(), st.plan.stage, (v) => { st.plan.stage = v; S.opened.clear(); S.done.clear(); S.chosen = null; persist(); page(); }, { label: "Which split", cls: "stages" }) : null;
    const body = h("div", { class: "splitbody" });
    view.append(h("div", { class: "ocgrid two split" }, linesRail(KEY, { filter: (L, res) => !!dividing(L, res), on: (L) => !!P && L === P.L }), sum(h("div", { class: "splitmain" }, answer, h("div", { class: "swrow" }, swap, back), stop, body, list))));
    function opt(label, control) { const id = nextId("o"), c = control.matches("select") ? control : control.input; c.id = id; c.removeAttribute("aria-label"); return h("div", { class: "opt" }, h("label", { for: id, text: label }), control); }
    function limits() {
      dialog("Most a belt or pipe carries", h("div", { class: "dlg-b" }, h("table", { class: "tbl" }, h("tbody", null, [...BELTS, ...PIPES].map((x) => h("tr", null, h("th", { scope: "row", text: x.name }), h("td", { class: "r" }, h("b", { text: fmt(x.rate) }), " ", u(x.name.startsWith("Pipe") ? "m³/min" : "/min"))))))), { cls: "pick limits" });
    }

    let ui = {};
    function page() {
      clear(body);
      const wide = WIDE.matches, { own } = sums();
      ui = { wide, own, fresh: true, src: new Map(), out: new Map() };
      ui.srcs = h("div", { class: "blocks" }); ui.prods = h("div", { class: "blocks" });
      ui.canvas = h("div", { class: "canvas joints" }); ui.pan = h("div", { class: wide ? "pan" : "", role: "group", "aria-label": "The build", id: "result", tabindex: "-1" }, ui.canvas);
      const pm = u(perMin(st.item));
      ui.units = [pm];
      const add = (l, name, kind) => btn(name, () => { l.push(kind === "in" ? { label: "In " + (l.length + 1), rate: 60 } : { label: String.fromCharCode(65 + (l.length % 26)), rate: Math.max(1, tidy(l.reduce((t, x) => t + x.rate, 0) / Math.max(1, l.length))) }); edit(); const all = (kind === "in" ? ui.srcs : ui.prods).querySelectorAll(".rt"); all[all.length - 1]?.focus(); }, { kind: "add" });
      const equal = btn("Split equally", () => { for (const x of st.outs) x.rate = 1; edit(); for (const [x, el] of ui.out) el.box?.show(x.rate); }, { kind: "text" });
      if (wide) {
        body.append(h("div", { class: "sheet", "data-results": "" }, h("section", { class: "edgeP in", "aria-label": "Inputs" }, h("h2", null, "In ", pm), ui.srcs, own ? add(st.ins, "Add input", "in") : null), h("div", { class: "mid" }, ui.pan),
          h("section", { class: "edgeP out", "aria-label": "Outputs" }, h("h2", null, "Out"), ui.prods, own ? h("div", { class: "addrow" }, add(st.outs, "Add output", "out"), st.outs.length > 1 ? equal : null) : null)));
        pannable(ui.pan, S);
        const follow = () => { for (const x of [ui.srcs, ui.prods]) x.style.setProperty("--y", -ui.pan.scrollTop + "px"); };
        ui.pan.addEventListener("scroll", follow);
        for (const x of [ui.srcs, ui.prods]) { x.addEventListener("wheel", (e) => { if (ui.pan.scrollHeight > ui.pan.clientHeight + 1) { ui.pan.scrollTop += e.deltaY; e.preventDefault(); } }, { passive: false }); x.addEventListener("scroll", () => { if (x.scrollTop) { ui.pan.scrollTop += x.scrollTop; x.scrollTop = 0; } }); }
      } else {
        if (own) body.append(h("div", { class: "editor" }, h("section", null, h("div", { class: "eh" }, h("h2", null, "In ", pm)), ui.srcs, add(st.ins, "Add input", "in")), h("section", null, h("div", { class: "eh" }, h("h2", { text: "Out" })), ui.prods, h("div", { class: "addrow" }, add(st.outs, "Add output", "out"), equal))));
        body.append(h("div", { class: "vsheet", "data-results": "" }, ui.pan));
      }
      ui.canvas.addEventListener("click", (e) => { const o = e.target.closest("[data-open]"), j = e.target.closest("[data-j]"); if (S.dragged) return; if (o) { S.opened.add(o.dataset.open); draw(); } else if (j) choose(j.dataset.j); });
      rove(ui.canvas, "button", { onMove: (el) => el.scrollIntoView({ block: "nearest", inline: "nearest" }) });
      ui.ro?.disconnect();
      ui.ro = new ResizeObserver(() => { const w = ui.pan.clientWidth; if (w !== W0 && b) { W0 = w; draw(); } });
      ui.ro.observe(ui.pan);
      run(true);
    }
    const choose = (id) => { S.chosen = S.chosen === id ? null : id; paint(); if (S.chosen) list.querySelector(`[data-step="${id}"]`)?.scrollIntoView({ block: "nearest" }); };
    function paint() {
      for (const el of ui.canvas.querySelectorAll("[data-j]")) el.setAttribute("aria-pressed", String(el.dataset.j === S.chosen));
      for (const el of list.querySelectorAll("[data-step]")) el.classList.toggle("on", el.dataset.step === S.chosen);
    }

    let timer;
    function run(now = false) { clearTimeout(timer); timer = setTimeout(work, now ? 0 : 120); if (now) { clearTimeout(timer); work(); } }
    function work() {
      if (!view.contains(body)) return;
      const { ins, outs, tol } = sums(), small = ins.length === 1 && outs.length === 1;
      for (const x of ui.units) x.textContent = perMin(st.item);
      b = small ? { error: "small" } : build(ins, outs, { item: st.item, belt: st.belt, tol });
      stop.replaceChildren(...(b.error && b.error !== "small" ? [h("div", { class: "stop", role: "alert" }, h("p", null, icon("cross"), h("span", null, h("strong", { text: "Can’t be built." }), ` ${b.error[0].toUpperCase() + b.error.slice(1)}.`)))] : []));
      if (b.error) {
        read.replaceChildren(h("span", { class: "would", text: b.error === "small" ? "Nothing to split or merge yet" : "" }));
        clear(list); view.imageInfo = null;
      } else {
        const n = b.splitters + b.mergers, count = (k, w) => h("span", null, h("b", { text: fmt(k, 0) }), u(plural(w, k))), busy = beltFor(st.item, b.busiest, b.capacity);
        read.replaceChildren(staleTag("Last valid build"), h("span", { class: "totals" }, b.liquid ? count(n, "pipe junction") : [count(b.splitters, "splitter"), count(b.mergers, "merger")]),
          h("span", { class: "would", text: b.off ? `Not exact, up to ${fmt(b.off, 3)} ${perMin(st.item)} off` : "Exact" }), h("span", { class: "busy" }, "Busiest ", h("span", { class: "n" }, h("b", { text: fmt(b.busiest, 3) }), " ", u(perMin(st.item))), `, ${busy.name}`));
        const all = steps(b);
        list.replaceChildren(h("h2", { text: "Build it" }), all.length > 600 ? h("p", { text: `${fmt(all.length, 0)} steps are too many to list.` }) : h("ol", null, all.map((x) => { const c = h("input", { type: "checkbox" }); c.checked = S.done.has(x.id); c.addEventListener("change", () => { if (c.checked) S.done.add(x.id); else S.done.delete(x.id); }); return h("li", { "data-step": x.id }, h("label", null, c, h("span", null, h("b", { text: x.name }), " takes " + x.text))); })));
        list.hidden = !all.length;
        view.imageInfo = () => ({ title: `${fmt(b.total, 3)} ${perMin(st.item)} of ${itemName(st.item)}, split ${outs.length} way${outs.length === 1 ? "" : "s"}`, sub: `${b.liquid ? `${n} pipe junctions` : `${b.splitters} ${plural("splitter", b.splitters)}, ${b.mergers} ${plural("merger", b.mergers)}`}, ${b.off ? "not exact" : "exact"}, ${b.liquid ? "pipes" : BELTS[st.belt].name.replace("Belt ", "") + " belts"}`, split: b, rows: outs.length <= 40 ? outs.map((x, i) => [x.label || "Output " + (i + 1), `${b.got[i].share}, ${fmt(b.got[i].rate, 3)} ${perMin(st.item)}`]) : null, steps: all.length <= 60 ? all : null });
      }
      draw();
      back.show();
      markStale();
      paint();
    }

    // ── the edges ──────────────────────────────────────────────────────────
    const nameBox = (x, label) => h("input", { type: "text", class: "nm-in", value: x.label ?? "", "aria-label": label, autocomplete: "off", on: { input: (e) => { x.label = e.target.value; edit(); } } });
    function block(x, i, kind) {
      const l = kind === "in" ? st.ins : st.outs, what = kind === "in" ? "input" : "output", got = h("p", { class: "got" });
      if (!ui.own) return Object.assign(h("div", { class: kind === "in" ? "src" : "prod" }, h("p", { class: "nameb", text: x.group ?? x.label }), got), { got });
      const box = num(x.rate, (v) => { x.rate = v; edit(); }, { label: (kind === "in" ? "Rate of " : "Share or rate for ") + (x.label || what + " " + (i + 1)), cls: "rt" });
      const rm = closeBtn(`Remove ${x.label || what + " " + (i + 1)}`, () => { const at = l.indexOf(x); l.splice(at, 1); edit(); run(true); (kind === "in" ? ui.srcs : ui.prods).querySelectorAll(".rt")[Math.min(at, l.length - 1)]?.focus(); });
      const el = h("div", { class: (kind === "in" ? "src" : "prod") + " errbox" }, nameBox(x, `Name of ${what} ${i + 1}`), h("div", { class: "pr" }, box, rm), got);
      return Object.assign(el, { got, box, rm });
    }
    function edges() {
      const { ins, outs } = sums(), group = (l) => (ui.own ? l.map((x, i) => ({ key: x, x, i, n: 1, all: [i] })) : [...l.reduce((m, x, i) => { const k = x.group ?? i, g = m.get(k); if (g) { g.n++; g.all.push(i); } else m.set(k, { key: String(k), x, i, n: 1, all: [i] }); return m; }, new Map()).values()]);
      const put = (l, map, box, kind) => {
        const g = group(l), keys = new Set(g.map((x) => x.key));
        for (const [k, el] of map) if (!keys.has(k)) { el.remove(); map.delete(k); }
        for (const e of g) { let el = map.get(e.key); if (!el) { el = block(e.x, e.i, kind); map.set(e.key, el); box.append(el); } e.el = el; if (el.rm) el.rm.hidden = l.length < 2; const r = b.error ? null : kind === "in" ? { rate: e.x.rate, belts: b.inBelts[e.i] } : b.got[e.i];
          el.got.replaceChildren(...(!r ? [] : kind === "in" ? [e.n > 1 || !ui.own ? h("span", { class: "n" }, h("b", { text: fmt(r.rate, 3) }), " ", u(perMin(st.item) + (e.n > 1 ? " each" : ""))) : "", r.belts > 1 ? `On ${r.belts} ${b.liquid ? "pipes" : "belts"}` : ""] : [e.n > 1 ? "" : r.share + ", ", h("span", { class: "n" }, h("b", { text: fmt(r.rate, 3) }), " ", u(perMin(st.item) + (e.n > 1 ? " each" : ""))), r.belts > 1 ? `, on ${r.belts} ${b.liquid ? "pipes" : "belts"}` : ""])); }
        return g;
      };
      return { ins: put(ins, ui.src, ui.srcs, "in"), outs: put(outs, ui.out, ui.prods, "out") };
    }

    // ── the sheet ──────────────────────────────────────────────────────────
    function draw() {
      const E = edges();
      ui.canvas.replaceChildren();
      if (b.error) return;
      const D = drawn(b, S.opened);
      const W = ui.pan.clientWidth, H = ui.pan.clientHeight;
      W0 = W;
      if (!W) return;
      if (D.tooMany) { ui.canvas.append(h("p", { class: "none", text: `${fmt(D.joints.length, 0)} splitters and mergers are too many to draw. The list has them all.` })); if (ui.wide) for (const g of [E.ins, E.outs]) { let y = 8; for (const e of g) { e.el.style.setProperty("top", y + "px"); y += e.el.offsetHeight + 12; } } return; }
      const end = new Map([...E.ins.flatMap((g) => g.all.map((i) => ["src:" + i, "src:" + g.i])), ...E.outs.flatMap((g) => g.all.map((i) => ["out:" + i, "out:" + g.i]))]);
      const nets = D.edges.map((e) => ({ id: e.key, from: end.get(e.from) ?? e.from, item: st.item, rate: e.rate, spare: 0, to: [{ key: e.key, node: end.get(e.to) ?? e.to, rate: e.rate }] }));
      const model = ui.wide ? splitWide(D, nets, E, W, H) : splitTall(D, nets, E, W);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("aria-hidden", "true");
      for (const [k, v] of [["width", model.W], ["height", model.H]]) { ui.canvas.style.setProperty(k, v + "px"); svg.setAttribute(k, v); }
      svg.innerHTML = opsToSVG(sheetOps(model));
      ui.canvas.append(svg, ...model.els.map(([el, x, y]) => { el.style.setProperty("left", x + "px"); el.style.setProperty("top", y + "px"); return el; }));
      if (ui.fresh && ui.wide && model.els.length) { ui.fresh = false; ui.pan.scrollTop = Math.max(0, Math.min(...model.els.map((e) => e[2])) - TOP * 2); } // a tall build opens at its first piece
      const bs = [...ui.canvas.querySelectorAll("button")];
      bs.forEach((x, i) => (x.tabIndex = i ? -1 : 0));
      paint();
    }
    const joint = (j, words) => h("button", { type: "button", class: "jn " + (b.liquid || j.split ? "sp" : "mg"), "data-j": j.id, "aria-label": j.name }, h("i", { text: b.liquid ? j.name.split(" ")[1] : j.no }), words ?? null);
    const moreText = (n) => `and ${n} more the same`;
    function splitWide(D, nets, E, W, H) {
      const spread = (n, hh) => Array.from({ length: n }, (_, i) => [0, n === 1 ? hh : hh - 20 + (i * Math.max(40, n * 13)) / n]);
      const port = (e) => { const r = (e.el.box ?? e.el.got).getBoundingClientRect(); return r.top - e.el.getBoundingClientRect().top + r.height / 2; };
      const count = (id, k) => nets.filter((n) => (k === "out" ? n.to[0].node : n.from) === id).length;
      const side = (g, k) => g.map((e) => { const id = k + ":" + e.i, n = count(id, k), p0 = port(e), hh = Math.max(e.el.offsetHeight + 14, 40 + n * 13 + p0 - 20); return { id, w: 0, h: hh, first: k === "src", last: k === "out", gap: 6, outs: (m) => spread(m, p0), ins: (m) => spread(m, p0), e }; });
      const sz = 24, many = new Set([...E.ins.filter((e) => e.n > 1).map((e) => "src:" + e.i), ...E.outs.filter((e) => e.n > 1).map((e) => "out:" + e.i)]), nodes = [...side(E.ins, "src"), ...D.joints.map((j) => { const n = D.more.get(j.id), w = n ? widthOf(moreText(n), 13, 550) : 0; return { id: j.id, w: sz, h: n ? 50 : sz, text: n ? { top: 27, w } : null, ins: (k) => Array.from({ length: k }, (_, i) => [0, k === 1 ? 12 : 4 + (16 * i) / (k - 1)]), outs: (k) => Array.from({ length: k }, (_, i) => [sz, k === 1 ? 12 : 4 + (16 * i) / (k - 1)]) }; }), ...side(E.outs, "out")];
      const base = { W, H, padT: TOP, padB: 30, x0: 20, x0Max: 40, track: 12, stub: 14, arrow: 20, maxPitch: 260, branch: false, text: (t, net) => (many.has(t.node) || many.has(net.from) ? null : fmt(t.rate, 3)), width: (t) => widthOf(t, 12.5, 600) };
      let L = null;
      for (const o of [{ gutter: 92, gapY: 30, gaps: [60, 44, 30], right: 76 }, { gutter: 64, gapY: 24, gaps: [36, 24], right: 60 }, { gutter: 48, gapY: 24, gaps: [36, 24], right: 50 }, { gutter: 40, gapY: 24, gaps: [36, 24], right: 44, track: 10, stub: 10 }]) { L = sheetLayout(nodes, nets, { ...base, ...o }); if (L.W <= W + 0.5) break; }
      for (const n of nodes) if (n.e) { n.e.el.style.setProperty("top", Math.round(L.pos.get(n.id).y - TOP) + "px"); }
      return { kind: "wide", small: false, S: 1, k: 1, W: L.W, H: L.H, cap: b.capacity, plates: [], segs: L.segs, squares: L.squares, labels: L.labels, pos: L.pos, els: D.joints.flatMap((j) => { const p = L.pos.get(j.id), n = D.more.get(j.id); return [[joint(j), p.x, p.y], ...(n ? [[h("button", { type: "button", class: "text moreb", "data-open": j.id, text: moreText(n) }), p.x, p.y + 25]] : [])]; }) };
    }
    function splitTall(D, nets, E, W) {
      const to = (id) => nets.filter((n) => n.from === id).map((n) => n.to[0].node), nameOf = (id) => (id.startsWith("out:") ? E.outs.find((e) => "out:" + e.i === id)?.x : null);
      const nm = (id) => { const o = nameOf(id); return o ? o.group ?? (o.label || "an output") : b.joints.get(id).name; };
      const rows = [...E.ins.map((e) => ({ id: "src:" + e.i, src: true, name: e.x.group ?? (e.x.label || "Input " + (e.i + 1)), sub: [`${fmt(e.x.rate, 3)} ${perMin(st.item)}`] })), ...D.joints.map((j) => ({ id: j.id, j, name: j.name, sub: ["To " + [...new Set(to(j.id).map(nm))].join(", ")], more: D.more.get(j.id) })),
        ...E.outs.map((e) => { const g = b.got[e.i]; return { id: "out:" + e.i, out: true, name: e.x.group ?? (e.x.label || "Output " + (e.i + 1)), sub: [e.n > 1 ? `${fmt(g.rate, 3)} ${perMin(st.item)} each` : `${g.share}, ${fmt(g.rate, 3)} ${perMin(st.item)}`] }; })]
        .map((r) => { const nOut = nets.filter((n) => n.from === r.id).length, nIn = nets.filter((n) => n.to[0].node === r.id).length, symH = Math.max(24, nIn * 15); return { ...r, nOut, nIn, symH, h: Math.max(r.more ? 84 : 58, symH + 26 + 10 * Math.max(0, nOut - 1)), ins: (n) => (n === 1 ? [12] : Array.from({ length: n }, (_, i) => 4 + (i * (symH - 8)) / (n - 1))) }; });
      const gap = Math.max(...nets.map((n) => widthOf(fmt(n.rate, 3), 12, 600))) + 18, T = tallLayout(rows, nets, { top: 16 }), G = T.count * T.pitch, xs = 16 + G + gap;
      return { kind: "tall", W, H: T.height, k: 1, dp: 3, cap: b.capacity, xs, tx: xs + 44, sw: 24, sh: 24, z: 1, inX: 1, out0: 6, outStep: 6, rows: T.rows.map((r) => ({ ...r, start: r.y + r.symH / 2 + 8, bar: r.nIn > 1 ? [4, r.symH - 4] : null })), lanes: T.lanes.map((l) => ({ ...l, x: 12 + G - l.lane * T.pitch - T.pitch / 2 })), short: [],
        els: T.rows.flatMap((r) => [[r.j ? joint(r.j) : h("span", { class: "jn end" }), xs, r.y + (r.symH - 24) / 2], [h("span", { class: "jt" }, h("b", { text: r.name }), h("span", { text: r.sub[0] }), r.more ? h("button", { type: "button", class: "text moreb", "data-open": r.id, text: moreText(r.more) }) : null), xs + 44, r.y - 8]]) };
    }

    const relay = () => page();
    WIDE.addEventListener("change", relay);
    page();
    document.fonts?.ready.then(() => { if (view.contains(body) && b) draw(); });
    return () => { WIDE.removeEventListener("change", relay); ui.ro?.disconnect(); clearTimeout(timer); };
  },
};
