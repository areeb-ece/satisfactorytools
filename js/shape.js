// What the sizing tools share: the plan down the left, a form in one row, and the way back
// to a tool's own numbers.
import { h, btn, symbol, rove } from "./ui.js";
import { current, ownOf, dropOwn, carried } from "./plan.js";
import { mainItem, lineId, inOrder } from "./lib/flow.js";
import { lineName } from "./sheet.js";
import { openLine, takeBack } from "./open.js";
export { lineId };

/** The rail: [{ key, name, sym, count, on, run }]. Nothing without a plan to list. */
export function rail(entries, { example } = {}) {
  if (!entries?.length) return h("nav", { class: "rail", "aria-label": "Your plan" }, h("h2", { text: "Your plan" }), h("p", { class: "none", text: "Nothing here to open yet." }));
  const box = h("nav", { class: "rail", "aria-label": example ? "Example plan" : "Your plan" }, h("h2", { text: example ? "Example plan" : "Your plan" }));
  const first = Math.max(0, entries.findIndex((e) => e.on));
  entries.forEach((e, i) => box.append(h("button", { type: "button", class: "pl", "data-key": e.key, "aria-pressed": String(!!e.on), tabindex: i === first ? "0" : "-1", "aria-label": e.count != null ? `${e.name}, ${e.count} ${e.unit ?? "machines"}` : null, on: { click: () => { e.run(); requestAnimationFrame(() => document.querySelector(`.rail [data-key="${e.key}"]`)?.focus({ preventScroll: true })); } } },
    e.sym ? symbol(e.sym, e.count, { small: true }) : null, h("span", null, h("b", { text: e.name }), e.sub ?? null))));
  rove(box, ".pl");
  return box;
}
/** The plan's lines for one tool; pressing one fills the tool in from it. */
export function linesRail(tool, { on = () => false, filter = () => true } = {}) {
  const p = current();
  return rail((p.res ? inOrder(p.res) : []).filter((L) => filter(L, p.res)).map((L) => ({ key: L.recipe.id, name: lineName(L), sym: L.recipe.b, count: L.built, on: on(L), run: () => openLine(tool, L, p.res) })), p);
}
/** Items the plan makes, for the top of an item search. */
export const planItems = () => [...new Set((current().res?.lines ?? []).map(mainItem))];
export const lineOf = (item, recipe) => (current().res?.lines ?? []).find((L) => mainItem(L) === item && (!recipe || L.recipe.id === recipe)) ?? null;

/** "Back to your own: Motor, 30 /min" and "Back to the plan's 20 /min", as they apply.
 *  Call .show() after each change, and .edited() when the person types over a carried value. */
export function backs(tool, describe, planned = () => null) {
  const box = h("div", { class: "backs" });
  box.show = () => {
    const own = ownOf(tool), p = carried.has(tool) ? planned() : null;
    box.replaceChildren(...[p ? btn(p.text, () => { p.run(); box.show(); }, { kind: "text" }) : null, own ? btn("Back to your own: " + describe(own), () => takeBack(tool), { kind: "text" }) : null].filter(Boolean));
    box.hidden = !box.firstChild;
  };
  box.edited = () => { if (ownOf(tool)) dropOwn(tool); box.show(); };
  box.show();
  return box;
}
export const facts = (list) => h("dl", { class: "facts" }, list.filter(Boolean).map(([k, v]) => [h("dt", null, k), h("dd", null, v)]));
/** "Open in" and its buttons; the first leads. */
export const openIn = (list) => h("div", { class: "take" }, h("h3", { text: "Open in" }), h("div", null, list.filter(Boolean).map(([t, f], i) => btn(t, f, { kind: i ? "" : "main" }))));
export const savePic = (view) => btn("Save picture", () => view.savePicture?.(), { kind: "text", cls: "save" });
/** Three regions: the plan, the tool, and one of whatever it sizes. */
export const layout3 = (left, main, one) => h("div", { class: "ocgrid" + (one ? "" : " two") }, left, h("section", { class: "ocmain", id: "result", tabindex: "-1" }, main), one ? h("aside", { class: "one", "data-sum": "" }, one) : null);
