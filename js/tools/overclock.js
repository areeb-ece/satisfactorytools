// Overclock & Somersloop: the ways to reach a rate with one recipe, and one machine at a clock.
import { h, load, save, num, select, itemBox, field, btn, power, perMin, val, staleTag, markStale, symbol, recipesFor } from "../ui.js";
import { recipeById, buildings, itemName, fmt, pct, MAX_CLOCK, settable } from "../lib/game.js";
import { machineAt, layouts, fillLast } from "../lib/machines.js";
import { TOOL_DEFAULTS, tidy, clockBox, toPlanner, openLine } from "../open.js";
import { linesRail, planItems, lineOf, backs, facts, openIn, savePic, layout3 } from "../shape.js";
import { carry, go } from "../plan.js";

const KEY = "overclock";
const near = (a, b) => Math.abs(a - b) < 1e-6;
const plainName = (r) => (r.alt ? r.name : "Standard");

export default {
  id: "overclock", tab: "Overclock", title: "Overclock & Somersloop",
  mount(view) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    if (!recipeById[st.recipe]?.out.some(([o]) => o === st.item)) st.recipe = recipesFor(st.item)[0]?.id ?? null;
    const persist = () => save(KEY, st);
    const out = h("div", { class: "layouts", "data-results": "" }), one = h("div", { class: "one-in" });
    const clock = num(st.clock, (v) => { st.clock = v; persist(); run(); }, { min: 1, max: MAX_CLOCK * 100, label: "Clock, %" });
    const target = num(st.target, (v) => { st.target = v; persist(); back.edited(); run(); }, { above: 0 });
    const recipeAt = h("div", { class: "moreF" }), sloopAt = h("div", { class: "moreF" });
    const more = btn("Recipe and Somersloops", () => form.classList.add("open"), { kind: "text", cls: "moreB" });
    const planRate = () => { const L = lineOf(st.item); return L && !near(tidy(L.out[0][1]), st.target) ? tidy(L.out[0][1]) : null; };
    const back = backs(KEY, (o) => `${itemName(o.item)}, ${fmt(o.target)} ${perMin(o.item)}`, () => { const r = planRate(); return r == null ? null : { text: `Back to the plan’s ${fmt(r)} ${perMin(st.item)}`, run: () => { st.target = r; target.show(r); persist(); run(); } }; });
    const makeLabel = h("span");
    const form = h("div", { class: "form" },
      field("Product", itemBox(st.item, (id) => { st.item = id; st.recipe = (lineOf(id)?.recipe ?? recipesFor(id)[0])?.id; st.sloops = 0; persist(); back.edited(); picks(); run(); }, { kind: "machine", lead: planItems }), { cls: "wide" }),
      field("Make, /min", target), recipeAt, sloopAt, more, back);
    form.querySelector(".fl:nth-child(2) label").replaceChildren("Make, ", makeLabel);

    function picks() {
      const rs = recipesFor(st.item), r = recipeById[st.recipe], slots = r ? buildings[r.b].sloops : 0;
      st.sloops = Math.min(st.sloops, slots);
      makeLabel.textContent = perMin(st.item);
      recipeAt.replaceChildren(...(rs.length > 1 ? [field("Recipe", select(rs.map((x) => ({ value: x.id, label: plainName(x) })), st.recipe, (v) => { st.recipe = v; persist(); back.show(); picks(); run(); }))] : []));
      sloopAt.replaceChildren(...(slots ? [field("Somersloops in each", select(Array.from({ length: slots + 1 }, (_, i) => ({ value: String(i), label: i ? `${i}, makes ${fmt(1 + i / slots, 2)} times` : "0" })), String(st.sloops), (v) => { st.sloops = +v; persist(); picks(); run(); }))] : []));
      const set = [r?.alt ? r.name : null, st.sloops ? `${st.sloops} Somersloop${st.sloops > 1 ? "s" : ""}` : null].filter(Boolean);
      more.textContent = set.length ? set.join(", ") : "Recipe and Somersloops";
      more.hidden = rs.length < 2 && !slots;
    }
    function run() {
      const r = recipeById[st.recipe];
      if (!r) return;
      const b = buildings[r.b], L = lineOf(st.item, st.recipe), planned = L && near(tidy(L.out[0][1]), st.target) && !st.sloops ? L : null;
      const rows = layouts(r, st.item, st.target, { sloops: st.sloops });
      if (planned && !rows.some((x) => x.n === planned.built)) { const c = settable(planned.clock), m = machineAt(r, c, 0); rows.push({ n: planned.built, clock: c, shards: m.shards * planned.built, sloops: 0, power: m.power * planned.built, perMachine: m }); rows.sort((x, y) => x.n - y.n); }
      const most = Math.max(...rows.map((x) => x.power)), fl = fillLast(r, st.item, st.target, st.sloops);
      const was = out.contains(document.activeElement) ? document.activeElement.dataset.n : null;
      const pick = (x) => { st.clock = clockBox(x.clock); clock.show(st.clock); persist(); run(); };
      const on = (x) => Math.abs(clockBox(x.clock) - st.clock) < 1e-4;
      const th = (t, c) => h("th", { scope: "col", class: c }, t);
      const tb = h("table", { class: "octbl" }, h("thead", null, h("tr", null, th("Build"), th("Clock", "r"), th([h("span", { class: "full", text: "Power Shards" }), h("span", { class: "abbr", text: "Shards" })], "r"), st.sloops ? th([h("span", { class: "full", text: "Somersloops" }), h("span", { class: "abbr", text: "Sloops" })], "r") : null, th("Power, MW", "r"), h("td", { class: "full" }))),
        h("tbody", null, rows.map((x, i) => h("tr", { class: on(x) ? "on" : null, on: { click: () => pick(x) } },
          h("th", { scope: "row" }, h("button", { type: "button", class: "m", "data-n": x.n, "aria-pressed": String(on(x)), tabindex: (rows.some(on) ? on(x) : i === 0) ? "0" : "-1", "aria-label": `${x.n} ${b.name}${x.n > 1 ? "s" : ""}${planned?.built === x.n ? ", in plan" : ""}` }, symbol(r.b, x.n), planned?.built === x.n ? h("span", { class: "tag", text: "In plan" }) : null)),
          h("td", { class: "r v", text: pct(x.clock, 4) }), h("td", { class: "r v", text: fmt(x.shards, 0) }), st.sloops ? h("td", { class: "r v", text: fmt(x.sloops, 0) }) : null, h("td", { class: "r v", text: fmt(x.power, 1) }),
          h("td", { class: "pw full", "aria-hidden": "true" }, (() => { const i2 = h("i"); i2.style.setProperty("--w", (x.power / most) * 100 + "%"); return i2; })())))));
      tb.addEventListener("keydown", (e) => { const s = { ArrowDown: 1, ArrowUp: -1 }[e.key], bs = [...tb.querySelectorAll("[data-n]")], i = bs.indexOf(e.target); if (!s || i < 0) return; e.preventDefault(); bs[i + s]?.focus(); });
      out.replaceChildren(h("p", { class: "stl" }, staleTag("Last valid layouts")), tb,
        fl?.lastClock && fl.full ? h("p", { class: "under" }, `Or ${fmt(fl.full, 0)} at 100% and one at ${pct(fl.lastClock, 4)}, `, power(fl.power)) : "");
      if (was) out.querySelector(`[data-n="${was}"]`)?.focus({ preventScroll: true });

      const m = machineAt(r, st.clock / 100, st.sloops);
      one.replaceChildren(
        h("div", { "data-results": "" }, facts([...m.in.map(([i, n]) => [itemName(i) + " in", val(n, perMin(i), 3)]), ...m.out.map(([i, n]) => [m.out.length > 1 ? itemName(i) + " out" : "Out", val(n, perMin(i), 3)]), ["Power", r.pw ? val(m.power, "MW on average", 1) : power(m.power)], ["Power Shards", h("b", { text: String(m.shards) })]])),
        openIn([["Planner", () => toPlanner(st.item, st.target, st.recipe)], ["Alternates", () => { const l = lineOf(st.item); if (l) openLine("compare", l); else { carry("compare", TOOL_DEFAULTS.compare, { item: st.item, rate: st.target }); go("#/compare"); } }], ["Item", () => go("#/items/" + st.item)]]),
        savePic(view));
      big.replaceChildren(`One ${b.name} at`);
      view.imageInfo = () => ({ title: `${fmt(st.target)} ${itemName(st.item)} ${perMin(st.item)}`, sub: [r.alt || rsCount() > 1 ? (r.alt ? r.name : "Standard recipe") : null, st.sloops ? `${st.sloops} Somersloop${st.sloops > 1 ? "s" : ""} in each ${b.name}` : null].filter(Boolean).join(", "), tables: [out.querySelector("table")] });
      markStale();
    }
    const rsCount = () => recipesFor(st.item).length;
    const big = h("h2");
    const label = h("div", { class: "big errbox" }, big, h("span", { class: "n" }, clock, " ", h("span", { class: "u", text: "%" })));
    view.append(layout3(linesRail(KEY, { on: (L) => L.recipe.id === st.recipe && near(tidy(L.out[0][1]), st.target) }), [form, out], [label, one]));
    picks();
    run();
  },
};
