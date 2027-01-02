// Miner & node: what an extractor gives by purity and clock, how many a target needs, and a
// resource well.
import { h, u, load, save, num, select, toggle, field, power, staleTag, markStale, perMin, rate } from "../ui.js";
import { itemName, isLiquid, fmt, pct, BELTS, PIPES, PURITY } from "../lib/game.js";
import { EXTRACTORS, extractor, extraction, clockForCap, forTarget, well } from "../lib/extract.js";
import { extraction as planned, beltFor } from "../lib/flow.js";
import { TOOL_DEFAULTS, mineable, openMiner } from "../open.js";
import { rail, backs, facts, savePic, layout3 } from "../shape.js";
import { current, sourcePicks } from "../plan.js";

const KEY = "extract", WELL = "FrackingExtractor";
const PUR = [["impure", "Impure"], ["normal", "Normal"], ["pure", "Pure"]];
const kindOf = (k) => (k === WELL ? "well" : /^Miner/.test(k) ? "miner" : "extractor");
const KINDS = { miner: Object.keys(EXTRACTORS).filter((k) => /^Miner/.test(k)), extractor: Object.keys(EXTRACTORS).filter((k) => !/^Miner/.test(k) && k !== WELL), well: [WELL] };
const many = (name, n) => (n === 1 ? name : name.replace(/^(Miner|.*Extractor)/, "$1s"));

export default {
  id: "extract", tab: "Miner", title: "Miner & node",
  mount(view) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    if (!EXTRACTORS[st.kind]) st.kind = "MinerMk2";
    for (const k of ["clock", "wellClock"]) if (!(st[k] >= 1 && st[k] <= 250)) st[k] = 100;
    for (const k of ["target", "count"]) if (!(st[k] > 0)) st[k] = TOOL_DEFAULTS[KEY][k];
    const persist = () => save(KEY, st);
    const read = h("div", { class: "read" }), main = h("div"), side = h("div", { class: "one-in", "data-results": "" }), out = h("div", { "data-results": "" }), fast = h("h2");
    const p = current(), plan = p.res ? mineable(p.res) : [];
    const back = backs(KEY, (o) => (o.kind === WELL ? itemName(o.wellRes) + " well" : `${EXTRACTORS[o.kind].name}, ${itemName(o.resource)}`));
    const edit = () => { persist(); back.edited(); run(); };

    function build() {
      const k = kindOf(st.kind), sw = toggle([{ value: "miner", label: "Miner" }, { value: "extractor", label: "Extractor" }, { value: "well", label: "Resource well" }], k, (v) => { st.kind = v === "well" ? WELL : v === "miner" ? "MinerMk2" : KINDS.extractor[0]; fix(); persist(); back.edited(); build(); }, { label: "What digs it up" });
      const clockOf = (key) => num(st[key], (v) => { st[key] = v; edit(); }, { min: 1, max: 250 });
      const target = num(st.target, (v) => { st.target = v; edit(); });
      const res = EXTRACTORS[st.kind].res;
      const form = h("div", { class: "form" },
        k === "well" ? [field("Resource", select(res.map((r) => ({ value: r, label: itemName(r) })), st.wellRes, (v) => { st.wellRes = v; edit(); })),
          PUR.map(([id, name]) => field(name + " nodes", num(st.well[id], (v) => { st.well[id] = v; edit(); }, { zero: true, int: true }), { cls: "tiny" })),
          field("Pressurizer clock, %", clockOf("wellClock")), field(`Target, ${perMin(st.wellRes)}`, target)]
        : [KINDS[k].length > 1 ? field(k === "miner" ? "Miner" : "Extractor", select(KINDS[k].map((x) => ({ value: x, label: EXTRACTORS[x].name })), st.kind, (v) => { st.kind = v; fix(); persist(); back.edited(); build(); })) : null,
          res.length > 1 ? field("Resource", select(res.map((r) => ({ value: r, label: itemName(r) })), st.resource, (v) => { st.resource = v; edit(); })) : null,
          EXTRACTORS[st.kind].purity ? field("Nodes", select(PUR.map(([value, label]) => ({ value, label })), st.purity, (v) => { st.purity = v; edit(); })) : null,
          field("Clock, %", clockOf("clock")), field("How many", num(st.count, (v) => { st.count = v; edit(); }, { min: 1, int: true, above: null })), field(`Target, ${perMin(st.resource)}`, target)],
        back);
      main.replaceChildren(h("div", { class: "swrow" }, sw), form, out);
      run();
    }
    const fix = () => { const e = EXTRACTORS[st.kind]; if (st.kind !== WELL && !e.res.includes(st.resource)) st.resource = e.res[0]; };

    function run() {
      const isWell = st.kind === WELL, e = EXTRACTORS[st.kind], item = isWell ? st.wellRes : st.resource, liquid = isLiquid(item), pm = perMin(item);
      if (isWell) {
        const w = well(st.well, st.wellClock / 100), full = well(st.well, 1).rate, need = full ? st.target / full : Infinity, b = beltFor(item, w.rate);
        read.replaceChildren(staleTag("Last valid answer"), h("span", { class: "totals" }, big(w.rate, pm), w.rate ? h("span", null, h("b", { text: b.text })) : null),
          h("span", { class: "would" }, !full ? "Add a node" : need <= 2.5 ? [`${fmt(st.target)} `, h("span", { class: "u", text: pm }), ` needs ${pct(Math.max(0.01, need))}`] : [`${fmt(st.target)} `, h("span", { class: "u", text: pm }), ` is more than these nodes give, ${fmt(full * 2.5)} at most`]));
        out.replaceChildren(simple([["Clock", ...PUR.map(([, n]) => [`${n} node `, u(pm)])], ...[0.5, 1, 1.5, 2, 2.5].map((c) => [pct(c, 0), ...PUR.map(([id]) => fmt(EXTRACTORS[WELL].rate * PURITY[id] * c))])]));
        fast.textContent = `Resource Well Pressurizer at ${pct(st.wellClock / 100)}`;
        side.replaceChildren(facts([["Power", power(w.power)], ["Power Shards", h("b", { text: String(w.shards) })]]), savePic(view));
        view.imageInfo = () => ({ title: `${itemName(item)} well, ${fmt(w.rate)} ${pm}`, sub: PUR.filter(([id]) => st.well[id]).map(([id, n]) => `${st.well[id]} ${n.toLowerCase()} node${st.well[id] > 1 ? "s" : ""}`).join(", ") + `, Pressurizer at ${pct(st.wellClock / 100)}, ${fmt(w.power, 1)} MW`, tables: [out.querySelector("table")] });
      } else {
        const x = extraction(st.kind, st.resource, st.purity, st.clock / 100, st.count), t = forTarget(st.kind, st.purity, st.target, st.clock / 100), b = beltFor(item, x.rate);
        read.replaceChildren(staleTag("Last valid answer"), h("span", { class: "totals" }, big(x.total, pm), big(x.totalPower, "MW", 1), h("span", null, h("b", { text: (liquid ? "" : "Belt ") + b.text }), st.count > 1 ? h("span", { class: "u", text: "each" }) : null)),
          h("span", { class: "would" }, `${fmt(st.target)} `, h("span", { class: "u", text: pm }), ` takes ${t.n} at ${pct(t.clock)}`));
        const cs = [...new Set([0.5, 1, 1.5, 2, 2.5, st.clock / 100])].sort((p2, q) => p2 - q), purs = PUR.filter(([id]) => e.purity || id === "normal");
        const cell = (c, id) => {
          const r = extractor(st.kind, id, c).rate, belt = beltFor(item, r), on = Math.abs(c * 100 - st.clock) < 1e-6 && (!e.purity || id === st.purity);
          return h("td", null, h("button", { type: "button", class: "pickc", "aria-pressed": String(on), "data-c": c + id, "aria-label": `${fmt(r)} ${pm}, ${belt.text}, ${e.purity ? id + " at " : "at "}${pct(c)}`, on: { click: () => { st.clock = Math.round(c * 1e8) / 1e6; if (e.purity) st.purity = id; persist(); back.edited(); build(); requestAnimationFrame(() => out.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })); } } }, h("b", { text: fmt(r) }), h("span", { class: "u", text: belt.text })));
        };
        out.replaceChildren(h("table", { class: "tbl grid3" }, h("thead", null, h("tr", null, h("th", { scope: "col", text: "Clock" }), purs.map(([, n]) => h("th", { scope: "col" }, e.purity ? n + " " : "Output ", h("span", { class: "u", text: pm }))), h("th", { scope: "col", class: "r", text: "Power, MW" }))),
          h("tbody", null, cs.map((c) => h("tr", null, h("th", { scope: "row", text: pct(c) }), purs.map(([id]) => cell(c, id)), h("td", { class: "r", text: fmt(extractor(st.kind, "normal", c).power, 1) }))))));
        fast.textContent = `One ${e.name} at ${pct(st.clock / 100)}`;
        const caps = liquid ? PIPES : BELTS;
        side.replaceChildren(facts([...(st.count > 1 ? [["Out", rate(item, x.rate)], ["Power", power(x.power)]] : []), ["Power Shards", h("b", { text: String(x.shards) })]]),
          h("div", null, h("h3", { text: `Fastest clock that fits${e.purity ? `, ${st.purity} node` : ""}` }), facts(caps.map((c) => [c.name, h("b", { text: pct(clockForCap(st.kind, st.purity, c.rate), 2) })]))), savePic(view));
        view.imageInfo = () => ({ title: `${st.count} ${many(e.name, st.count)}, ${fmt(x.total)} ${pm}`, sub: `${itemName(item)}${e.purity ? `, ${st.purity} nodes` : ""}, ${pct(st.clock / 100)}, ${fmt(x.totalPower, 1)} MW`, tables: [out.querySelector("table")] });
      }
      markStale();
    }
    const big = (n, unit, dp = 2) => h("span", null, h("b", { text: fmt(n, dp) }), h("span", { class: "u", text: unit }));
    const simple = ([head, ...rows]) => h("table", { class: "tbl" }, h("thead", null, h("tr", null, head.map((t, i) => h("th", { scope: "col", class: i ? "r" : null }, t)))), h("tbody", null, rows.map((r) => h("tr", null, r.map((t, i) => h(i ? "td" : "th", { scope: i ? null : "row", class: i ? "r" : null, text: t }))))));
    fix();
    const picks = sourcePicks();
    view.append(h("div", { class: "answer", "data-results": "" }, read), layout3(rail(plan.map((r) => { const x = planned(r.item, r.rate, picks[r.item]); return { key: r.item, name: itemName(r.item), sym: x?.by, count: x?.count, unit: x?.name, on: (st.kind === WELL ? st.wellRes : st.resource) === r.item && Math.abs(st.target - r.rate) < 1e-5, run: () => openMiner(r.item, r.rate, picks[r.item]) }; }), p), main, [fast, side]));
    build();
  },
};
