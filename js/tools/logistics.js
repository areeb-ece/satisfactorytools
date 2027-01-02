// Train & drone: what each delivers a minute, and what a target needs.
import { h, load, save, num, itemBox, field, sum, staleTag, markStale, perMin } from "../ui.js";
import { itemName, fmt, isLiquid, items } from "../lib/game.js";
import { train, carsFor, drone, droneBatteries, TRANSFER } from "../lib/logistics.js";
import { TOOL_DEFAULTS, tidy } from "../open.js";
import { linesRail, planItems, lineOf, backs, facts, savePic, layout3 } from "../shape.js";

const KEY = "logistics";
const big = (n, unit, dp = 2) => h("span", null, h("b", { text: fmt(n, dp) }), h("span", { class: "u", text: unit }));
const fact = (n, unit, dp = 2) => h("span", { class: "n" }, h("b", { text: fmt(n, dp) }), " ", h("span", { class: "u", text: unit }));

export default {
  id: "logistics", tab: "Trains", title: "Train & drone",
  mount(view) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    for (const k of ["item", "dItem"]) if (!items[st[k]]) st[k] = TOOL_DEFAULTS[KEY][k];
    const persist = () => save(KEY, st);
    const tOut = h("div", { "data-results": "" }), dOut = h("div", { "data-results": "" }), tRead = h("div", { class: "read", "data-results": "" }), dRead = h("div", { class: "read", "data-results": "" }), pm = h("span"), bat = h("span", { class: "est u" });
    const target = num(st.target, (v) => { st.target = v; edit(); }, { zero: true });
    const back = backs(KEY, (o) => `${itemName(o.item)}, ${fmt(o.target)} ${perMin(o.item)}`, () => { const L = lineOf(st.item), r = L && tidy(L.out[0][1]); return L && Math.abs(r - st.target) > 1e-6 ? { text: `Back to the plan’s ${fmt(r)} ${perMin(st.item)}`, run: () => { st.target = r; target.show(r); persist(); run(); } } : null; });
    const edit = () => { persist(); back.edited(); run(); };
    function run() {
      const t = train(st), need = carsFor({ ...st, target: st.target }), u = perMin(st.item);
      pm.textContent = u;
      tRead.replaceChildren(staleTag("Last valid answer"), h("span", { class: "totals" }, big(t.rate, u)), st.target ? h("span", { class: "would" }, `${fmt(st.target)} `, h("span", { class: "u", text: u }), ` takes ${fmt(need.cars, 0)} Freight Car${need.cars === 1 ? "" : "s"}`) : "");
      tOut.replaceChildren(facts([["Round trip", fact(t.round, "s", 1)], ["Each trip", fact(t.load, isLiquid(st.item) ? "m³" : itemName(st.item))], ["Loading at each station", fact(TRANSFER, "s")]]));
      const n = st.batteries ?? droneBatteries(st.km), d = drone({ item: st.dItem, km: st.km, overhead: st.overhead, batteries: n });
      bat.textContent = st.batteries == null ? `About ${fmt(n, 1)}, by distance` : "";
      dRead.replaceChildren(staleTag("Last valid answer"), h("span", { class: "totals" }, big(d.rate, perMin(st.dItem)), big(d.batteries, "Batteries /min")));
      dOut.replaceChildren(facts([["Round trip", fact(d.round, "s", 1)], ["Each trip", fact(d.load, itemName(st.dItem))]]));
      view.imageInfo = () => ({ title: `${itemName(st.item)} by train, ${fmt(t.rate)} ${u}`, sub: `${st.cars} Freight Car${st.cars === 1 ? "" : "s"}, ${st.stops} stations, ${fmt(st.travel)} s driving`, tables: [], rows: [["Round trip", fmt(t.round, 1) + " s"], ["Each trip", fmt(t.load) + (isLiquid(st.item) ? " m³" : " " + itemName(st.item))], ...(st.target ? [[`Cars for ${fmt(st.target)} ${u}`, fmt(need.cars, 0)]] : []),
        [`${itemName(st.dItem)} by drone, ${fmt(st.km)} km`, `${fmt(d.rate)} ${perMin(st.dItem)}`], ["Batteries", `${fmt(d.batteries)} /min`]] });
      back.show();
      markStale();
    }
    const batteries = field("Batteries a trip", num(st.batteries, (v) => { st.batteries = v; persist(); run(); }, { optional: true, zero: true, placeholder: "estimate" }));
    batteries.append(bat);
    const left = sum(h("section", null, h("h2", { text: "Train" }), tRead, h("div", { class: "form" },
      field("Cargo", itemBox(st.item, (id) => { st.item = id; edit(); }, { kind: "all", lead: planItems }), { cls: "wide" }), field("Target", target),
      field("Freight Cars", num(st.cars, (v) => { st.cars = v; persist(); run(); }, { min: 1, int: true, above: null })), field("Driving, s a round trip", num(st.travel, (v) => { st.travel = v; persist(); run(); }, { zero: true })), field("Stations", num(st.stops, (v) => { st.stops = v; persist(); run(); }, { min: 1, int: true, above: null })), back), tOut));
    left.querySelector(".fl:nth-child(2) label").append(", ", pm);
    const right = sum(h("section", { class: "second" }, h("h2", { text: "Drone" }), dRead, h("div", { class: "form" },
      field("Cargo", itemBox(st.dItem, (id) => { st.dItem = id; persist(); run(); }, { kind: "all", lead: planItems }), { cls: "wide" }), field("Distance, km", num(st.km, (v) => { st.km = v; persist(); run(); }, { zero: true })),
      field("Take-off and landing, s", num(st.overhead, (v) => { st.overhead = v; persist(); run(); }, { zero: true })), batteries), dOut));
    view.append(layout3(linesRail(KEY, { on: (L) => L.recipe.out[0][0] === st.item && Math.abs(L.out[0][1] - st.target) < 1e-5 }), [left, right, savePic(view)], null));
    run();
  },
};
