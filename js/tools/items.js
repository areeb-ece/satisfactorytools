// Recipes & items: every item, what makes it and what uses it. A list and its details side by
// side; on a phone, two screens.
import { h, clear, table, btn, itemLink, perMin, power, WIDE, MID } from "../ui.js";
import { items, buildings, itemName, fmt, perMinute, basePower, recipesMaking, recipesUsing, D } from "../lib/game.js";
import { useRecipe, toPlanner, TOOL_DEFAULTS } from "../open.js";
import { carry, go } from "../plan.js";
import { facts, savePic } from "../shape.js";

const ids = Object.keys(items).sort((a, b) => itemName(a).localeCompare(itemName(b)));
const kind = (id) => (recipesMaking(id).length ? null : D.resources.includes(id) ? "resource" : "gathered");
let query = "", at = 0, pageAt = 0; // kept while the page is open, so Back returns to the same place

export default {
  id: "items", tab: "Items", title: "Recipes & items",
  mount(view, args) {
    const q = h("input", { type: "text", placeholder: "Search items", "aria-label": "Search items", autocomplete: "off", spellcheck: "false", value: query });
    const list = h("div", { class: "ilist", role: "listbox", "aria-label": "Items" }), none = h("p", { class: "none", role: "status" });
    const left = h("nav", { class: "rail items", "aria-label": "Items" }, h("div", { class: "isearch" }, q), none, list);
    const detail = h("section", { class: "ocmain idetail", id: "result", tabindex: "-1" });
    const grid = h("div", { class: "ocgrid two browse" }, left, detail);
    let sel = null;
    const rows = () => [...list.children];
    const stop = (el) => { for (const b of rows()) b.tabIndex = b === el ? 0 : -1; };
    function drawList() {
      const t = query.trim().toLowerCase(), hit = ids.filter((id) => itemName(id).toLowerCase().includes(t));
      clear(list).append(...hit.map((id) => h("a", { href: "#/items/" + id, role: "option", "data-id": id, "aria-selected": String(id === sel), tabindex: "-1" }, h("span", { text: itemName(id) }), kind(id) ? h("span", { class: "u", text: kind(id) }) : null)));
      none.textContent = hit.length ? "" : `Nothing is called “${query.trim()}”.`;
      stop(list.querySelector('[aria-selected="true"]') ?? list.firstElementChild);
    }
    q.addEventListener("input", () => { query = q.value; drawList(); list.scrollTop = 0; });
    q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); list.firstElementChild?.click(); } else if (e.key === "ArrowDown") { e.preventDefault(); list.querySelector('[tabindex="0"]')?.focus(); } });
    list.addEventListener("keydown", (e) => {
      const all = rows(), i = all.indexOf(e.target), n = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1, PageDown: Math.min(all.length - 1, i + 10), PageUp: Math.max(0, i - 10) }[e.key];
      if (n == null || i < 0) return;
      e.preventDefault();
      if (n < 0) return q.focus();
      const el = all[n];
      if (el) { stop(el); el.focus(); }
    });
    list.addEventListener("scroll", () => { at = list.scrollTop; });
    const remember = () => { if (!sel && !WIDE.matches) pageAt = scrollY; };
    addEventListener("scroll", remember);

    /** #/items is the list; #/items/<item> opens the item, and Back comes back to the list. */
    this.show = (a, first = false) => {
      const id = items[a[0]] ? a[0] : null, two = MID.matches;
      const before = sel;
      sel = id ?? (two ? before ?? "IronPlate" : null);
      grid.classList.toggle("open", !!id);
      for (const b of rows()) b.setAttribute("aria-selected", String(b.dataset.id === sel));
      stop(list.querySelector('[aria-selected="true"]') ?? list.firstElementChild);
      if (sel && (sel !== before || first)) { clear(detail).append(...itemDetail(sel, view)); detail.scrollTop = 0; }
      view.imageInfo = sel ? () => ({ title: itemName(sel), sub: "Rates for one machine at 100%", tables: [...detail.querySelectorAll("table")], names: [...detail.querySelectorAll("h3.tn")].map((x) => x.textContent) }) : null;
      if (id) { if (!WIDE.matches) { if (two) detail.scrollIntoView({ block: "start" }); else scrollTo(0, 0); } detail.querySelector("h2").focus({ preventScroll: true }); }
      else if (!two) { scrollTo(0, pageAt); if (before) list.querySelector(`[data-id="${before}"]`)?.focus({ preventScroll: true }); }
    };
    view.append(grid);
    drawList();
    this.show(args, true);
    list.scrollTop = at;
    const on = list.querySelector('[aria-selected="true"]');
    if (on && WIDE.matches && (on.offsetTop < list.scrollTop || on.offsetTop > list.scrollTop + list.clientHeight - 40)) list.scrollTop = on.offsetTop - list.clientHeight / 2;
    if (!args[0]) document.activeElement?.blur?.();
    const again = () => { const m = location.hash.match(/^#\/items\/([^?]+)/); this.show(m ? [m[1]] : [], true); };
    MID.addEventListener("change", again);
    return () => { removeEventListener("scroll", remember); MID.removeEventListener("change", again); };
  },
  show() {},
};

function recipeTable(rs, item) {
  const side = (r, k) => h("ul", null, perMinute(r)[k].map(([i, n]) => h("li", { class: "n" }, h("b", { text: fmt(n) }), perMin(i) === "/min" ? " " : " m³ ", i === item ? itemName(i) : itemLink(i))));
  return table([
    { head: "Recipe", cell: (r) => [h("b", { text: r.name }), h("span", { class: "two-l", text: `${buildings[r.b].name}${r.alt ? ", alternate" : ""}` }), btn("Use in planner", () => useRecipe(r, item ?? r.out[0][0], perMinute(r).out.find(([o]) => o === (item ?? o))[1]), { kind: "text", label: `Use ${r.name} in planner` })] },
    { head: "Takes, /min", wrap: true, cell: (r) => (r.in.length ? side(r, "in") : "") },
    { head: "Makes, /min", wrap: true, cell: (r) => side(r, "out") },
    { head: "Power", n: true, cell: (r) => (r.pw ? h("span", { class: "n" }, h("b", { text: `${fmt(r.pw[0])} to ${fmt(r.pw[1])}` }), " ", h("span", { class: "u", text: "MW" })) : power(basePower(r))) },
    { head: "Cycle", n: true, cell: (r) => h("span", { class: "n" }, h("b", { text: fmt(r.time) }), " ", h("span", { class: "u", text: "s" })) },
  ], [...rs].sort((a, b) => a.alt - b.alt || a.name.localeCompare(b.name)));
}
function itemDetail(id, view) {
  const it = items[id], make = recipesMaking(id), use = recipesUsing(id);
  const per = make.length ? perMinute([...make].sort((a, b) => a.alt - b.alt)[0]).out.find(([o]) => o === id)[1] : 0;
  return [
    h("div", { class: "ihead" }, h("a", { class: "text toList", href: "#/items", text: "All items" }), h("h2", { tabindex: "-1", text: itemName(id) }),
      h("div", { class: "fix" }, make.length ? [btn("Plan it", () => toPlanner(id, per), { kind: "main" }), btn("Alternates", () => { carry("compare", TOOL_DEFAULTS.compare, { item: id }); go("#/compare"); })] : null, savePic(view))),
    facts([
      it.liquid ? null : ["Stack", h("b", { text: fmt(it.stack) })],
      ["Sink points", it.sink && !it.liquid ? h("b", { text: fmt(it.sink) }) : it.liquid ? "None as a fluid" : "Can’t be sunk"],
      it.energy ? ["Energy", h("span", { class: "n" }, h("b", { text: fmt(it.energy) }), " ", h("span", { class: "u", text: it.liquid ? "MJ per m³" : "MJ" }))] : null,
      D.resources.includes(id) ? ["Comes from", "resource nodes"] : D.gathered.includes(id) ? ["Comes from", "gathering, or power plants"] : null,
    ]),
    make.length ? [h("h3", { class: "tn", text: "Made by" }), recipeTable(make, id)] : null,
    use.length ? [h("h3", { class: "tn", text: "Used in" }), recipeTable(use, null)] : h("p", { class: "under", text: it.energy ? "No recipe uses this. It’s a fuel." : "No recipe uses this." }),
  ].flat(2).filter(Boolean);
}
