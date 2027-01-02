// Alternate recipes: every recipe for an item, each planned back to raw resources.
import { h, load, save, num, select, itemBox, itemLink, table, field, btn, perMin, staleTag, markStale } from "../ui.js";
import { itemName, buildings, fmt, defaultRecipes, recipesMaking, items } from "../lib/game.js";
import { compare } from "../lib/compare.js";
import { machineCount } from "../lib/flow.js";
import { TOOL_DEFAULTS, tidy, useRecipe } from "../open.js";
import { linesRail, planItems, lineOf, backs, savePic, layout3 } from "../shape.js";
import { recipeSet, savedPlan } from "../plan.js";

const KEY = "compare", MANY = 6;

export default {
  id: "compare", tab: "Alternates", title: "Alternate recipes",
  mount(view, args) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    if (items[args[0]]) st.item = args[0];
    if (!recipesMaking(st.item).length) st.item = TOOL_DEFAULTS[KEY].item;
    const persist = () => save(KEY, st), out = h("div", { "data-results": "" }), pm = h("span");
    const target = num(st.rate, (v) => { st.rate = v; persist(); back.edited(); run(); });
    const back = backs(KEY, (o) => `${itemName(o.item)}, ${fmt(o.rate)} ${perMin(o.item)}`, () => { const L = lineOf(st.item), r = L && tidy(L.out[0][1]); return L && Math.abs(r - st.rate) > 1e-6 ? { text: `Back to the plan’s ${fmt(r)} ${perMin(st.item)}`, run: () => { st.rate = r; target.show(r); persist(); run(); } } : null; });
    const form = h("div", { class: "form" },
      field("Product", itemBox(st.item, (id) => { st.item = id; persist(); back.edited(); run(); }, { kind: "made", lead: planItems }), { cls: "wide" }), field("Make", target),
      field("Everything else uses", select([{ value: "standard", label: "Standard recipes" }, { value: "planner", label: "The plan’s recipes" }], st.base, (v) => { st.base = v; persist(); run(); })), savePic(view), back);
    form.querySelector(".fl:nth-child(2) label").append(", ", pm);
    function run() {
      pm.textContent = perMin(st.item);
      const per = perMin(st.item) === "/min" ? "each" : "per m³";
      const rows = compare(st.item, st.base === "planner" ? recipeSet(savedPlan()) : defaultRecipes(), st.rate).map((r) => (r.ok ? { ...r, build: machineCount(r.result) } : r)).sort((a, b) => (a.ok === b.ok ? (a.rawTotal ?? 0) - (b.rawTotal ?? 0) : a.ok ? -1 : 1));
      const ok = rows.filter((r) => r.ok), least = (k, r, dp) => { const min = Math.min(...ok.map((x) => x[k])), t = fmt(r[k], dp); return ok.length > 1 && r[k] <= min * (1 + 1e-9) ? [h("span", { class: "tag", text: "least" }), " ", h("b", { text: t })] : t; };
      const raws = [...new Set(ok.flatMap((r) => Object.keys(r.raw)))].filter((k) => k !== "Water").sort((a, b) => Math.max(...ok.map((r) => r.raw[b] ?? 0)) - Math.max(...ok.map((r) => r.raw[a] ?? 0)));
      const col = (head, cell, o) => ({ head, n: true, cell: (r) => (r.ok ? cell(r) : ""), ...o });
      const L = lineOf(st.item), now = new Set(L ? [L.recipe.id] : []);
      out.replaceChildren(h("p", { class: "stl" }, staleTag("Last valid comparison")), table([
        { head: "Recipe", wrap: true, cell: (r) => [h("b", { text: r.recipe.name }), h("span", { class: "two-l", text: `${buildings[r.recipe.b].name}${r.recipe.alt ? "" : ", standard"}` }), now.has(r.recipe.id) ? h("span", { class: "tag", text: "In plan" }) : r.ok ? btn("Use in planner", () => { useRecipe(r.recipe, st.item, st.rate); run(); }, { kind: "text", label: `Use in planner: ${r.recipe.name}` }) : null, r.ok ? null : h("span", { class: "err", text: r.message })] },
        col(`Raw ${per}`, (r) => least("rawTotal", r, 3)), col("Power, MW", (r) => least("power", r, 1)), col("Machines", (r) => least("build", r, 0)),
        ...(ok.some((r) => r.water) ? [col(["Water ", h("span", { class: "u", text: "m³ " + per })], (r) => (r.water ? fmt(r.water, 2) : ""))] : []),
        ...(ok.some((r) => r.byproducts.length) ? [col(["Left over, ", h("span", { class: "u", text: "/min" })], (r) => (r.byproducts.length ? h("ul", null, r.byproducts.map((b) => h("li", null, fmt(b.rate, 1) + (perMin(b.item) === "/min" ? " " : " m³ "), itemLink(b.item)))) : ""))] : []),
        ...(raws.length > MANY ? [{ head: `Raw materials ${per}`, wrap: true, cell: (r) => (r.ok ? Object.entries(r.raw).filter(([k]) => k !== "Water").sort((a, b) => b[1] - a[1]).map(([k, n], i) => [i ? ", " : "", h("span", { class: "n" }, `${fmt(n, 3)} ${itemName(k)}`)]) : "") }]
          : raws.map((k) => col([itemName(k) + " ", h("span", { class: "u", text: per })], (r) => (r.raw[k] ? fmt(r.raw[k], 3) : "")))),
      ], rows, { cls: "cmpt" }));
      view.imageInfo = () => ({ title: `${itemName(st.item)}, ${fmt(st.rate)} ${perMin(st.item)}`, sub: st.base === "planner" ? "Everything else uses the plan’s recipes" : "Everything else uses standard recipes", tables: [out.querySelector("table")] });
      back.show();
      markStale();
    }
    view.append(layout3(linesRail(KEY, { on: (L) => L.recipe.out[0][0] === st.item && Math.abs(L.out[0][1] - st.rate) < 1e-5 }), [form, out], null));
    run();
  },
};
