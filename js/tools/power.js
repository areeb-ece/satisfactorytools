// Power plant: what each generator and fuel takes to reach a target, or what a fuel makes.
import { h, load, save, num, select, toggle, field, table, mwText, power, rate, staleTag, markStale, perMin, sum } from "../ui.js";
import { items, itemName, fmt, pct } from "../lib/game.js";
import { GENERATORS, forTarget, fromSupply, geothermal } from "../lib/power.js";
import { TOOL_DEFAULTS, openPower } from "../open.js";
import { rail, backs, savePic, layout3 } from "../shape.js";
import { current } from "../plan.js";

const KEY = "power";
const short = (name) => name.replace(/-Powered Generator$| Power Plant$/, "");
const FUELS = Object.entries(GENERATORS).flatMap(([gen, g]) => g.fuel.filter((f) => items[f]?.energy).map((fuel) => ({ value: gen + "|" + fuel, label: `${itemName(fuel)}, ${short(g.name)}` })));
const PUR = [["impure", "Impure geysers"], ["normal", "Normal geysers"], ["pure", "Pure geysers"]];

export default {
  id: "power", tab: "Power", title: "Power plant",
  mount(view) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    if (!FUELS.some((f) => f.value === st.use)) st.use = TOOL_DEFAULTS[KEY].use;
    const persist = () => save(KEY, st), p = current();
    const form = h("div", { class: "form" }), out = h("div", { "data-results": "" }), geo = h("p", { class: "read geo", "data-results": "" });
    const back = backs(KEY, (o) => (o.mode === "target" ? mwText(o.target) : `${fmt(o.supply)} ${perMin(o.use.split("|")[1])} of ${itemName(o.use.split("|")[1])}`), () => (p.res && st.mode === "target" && !p.example && Math.abs(Math.ceil(p.res.power * 10 - 1e-6) / 10 - st.target) > 1e-6 ? { text: `Back to the plan’s ${mwText(p.res.power)}`, run: () => openPower(p.res.power) } : null));
    const edit = () => { persist(); back.edited(); run(); };
    function inputs() {
      const clock = field("Clock, %", num(st.clock, (v) => { st.clock = v; edit(); }, { min: 1, max: 250 }));
      form.replaceChildren(...(st.mode === "target" ? [field("Target, MW", num(st.target, (v) => { st.target = v; edit(); }))]
        : [field("Fuel and generator", select(FUELS, st.use, (v) => { st.use = v; persist(); back.edited(); inputs(); run(); })), field(`Fuel, ${perMin(st.use.split("|")[1])}`, num(st.supply, (v) => { st.supply = v; edit(); }))]), clock, back);
      markStale();
    }
    function run() {
      const c = st.clock / 100;
      let rows;
      if (st.mode === "target") rows = forTarget(st.target, c);
      else { const [gen, fuel] = st.use.split("|"), r = fromSupply(gen, fuel, st.supply, c); rows = [{ ...r, gen, fuel, clock: c, fuelRate: st.supply, exactly: r.n }]; }
      const made = st.mode === "supply" ? rows[0] : null;
      out.replaceChildren(h("p", { class: "stl" }, staleTag("Last valid answer")),
        made ? h("p", { class: "read big" }, h("span", { class: "totals" }, h("span", null, h("b", { text: mwText(made.mw).split(" ")[0] }), h("span", { class: "u", text: mwText(made.mw).split(" ")[1] })))) : "",
        table([
          { head: "Generator and fuel", cell: (o) => [h("b", { text: short(GENERATORS[o.gen].name) }), h("span", { class: "two-l", text: itemName(o.fuel) })] },
          { head: "Build", n: true, cell: (o) => h("b", { text: made ? fmt(o.exactly, 2) : fmt(o.n, 0) }) },
          { head: "Clock", n: true, cell: (o) => pct(o.clock, 2) },
          { head: "Waste, /min", n: true, cell: (o) => (o.waste ? [h("b", { text: fmt(o.waste.rate) }), h("span", { class: "two-l", text: itemName(o.waste.item) })] : "") },
          { head: "Fuel", n: true, cell: (o) => rate(o.fuel, o.fuelRate) },
          { head: ["Water, ", h("span", { class: "u", text: "m³/min" })], n: true, cell: (o) => (o.water ? fmt(o.water) : "") },
          { head: "Water Extractors", n: true, cell: (o) => (o.water ? String(o.extractors) : "") },
        ], rows, { rowClass: (o, i) => (i && rows[i - 1].gen !== o.gen ? "newg" : null) }));
      view.imageInfo = () => ({ title: made ? `${mwText(made.mw)} from ${fmt(st.supply)} ${perMin(made.fuel)} of ${itemName(made.fuel)}` : `${mwText(st.target)} from one kind of generator`, sub: `Clock ${made ? "" : "up to "}${pct(c)}`, tables: [out.querySelector("table")] });
      back.show();
      markStale();
    }
    function runGeo() {
      const g = geothermal(st.geo);
      geo.replaceChildren(staleTag("Last valid answer"), h("span", { class: "totals" }, h("span", null, h("b", { text: fmt(g.mw, 0) }), h("span", { class: "u", text: "MW on average" }))), g.mw ? h("span", null, "Swings from ", power(g.low), " to ", power(g.high)) : "");
    }
    const swap = toggle([{ value: "target", label: "From a target" }, { value: "supply", label: "From fuel I have" }], st.mode, (v) => { st.mode = v; persist(); back.edited(); inputs(); run(); }, { label: "Work out" });
    const geoBox = sum(h("section", { class: "geobox" }, h("h2", { text: "Geothermal" }), h("div", { class: "form" }, PUR.map(([k, n]) => field(n, num(st.geo[k], (v) => { st.geo[k] = v; persist(); runGeo(); markStale(); }, { zero: true, int: true })))), geo));
    view.append(layout3(rail(p.res?.power > 0 ? [{ key: "plan", name: "Whole plan", sub: power(p.res.power), on: st.mode === "target" && Math.abs(Math.ceil(p.res.power * 10 - 1e-6) / 10 - st.target) < 1e-6, run: () => openPower(p.res.power) }] : [], p),
      [sum(h("div", null, h("div", { class: "swrow" }, swap, savePic(view)), form, out)), geoBox], null));
    inputs();
    run();
    runGeo();
  },
};
