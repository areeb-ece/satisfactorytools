// The one plan every tool reads. It lives in this browser (`satisfactorytools.planner`, the
// same entry and share-link format as always); beside it are the chosen line, the miners
// picked at the left edge, and each tool's own inputs while the plan's are in their place.
import { load, save, drop } from "./ui.js";
import { recipeById, recipesMaking, defaultRecipes, BELTS } from "./lib/game.js";
import { evaluate } from "./lib/flow.js";
import { readPlan } from "./lib/saved.js";

const KEY = "planner", LAST = "planner.last";
export const DEFAULTS = {
  targets: [{ item: "ModularFrame", rate: 10 }, { item: "Rotor", rate: 10 }, { item: "IronPlateReinforced", rate: 5 }],
  inputs: [],
  alts: [], // recipes turned on beyond the defaults
  off: [], // default recipes turned off
  objective: "resources",
  maxClock: 1,
  tab: "factory", // kept for links and plans saved by earlier versions
  view: "machines",
  belt: BELTS.length - 1, // the fastest belt you can build (index into BELTS)
};
/** The fastest belt a plan may use, per minute. */
export const capOf = (st) => BELTS[st.belt >= 0 && st.belt < BELTS.length ? st.belt : BELTS.length - 1].rate;

/** The plan saved in this browser, or the starting example. */
export const savedPlan = () => readPlan(load(KEY, DEFAULTS), DEFAULTS) ?? structuredClone(DEFAULTS);
export const storePlan = (st) => save(KEY, st);

/** The recipe set a saved plan uses. */
export function recipeSet(st) {
  const set = defaultRecipes();
  for (const id of st.off) set.delete(id);
  for (const id of st.alts) if (recipeById[id]) set.add(id);
  return set;
}
/** Turn one recipe on or off in a plan. */
export function setRecipe(st, id, on) {
  const std = defaultRecipes().has(id), list = std ? "off" : "alts";
  st[list] = st[list].filter((x) => x !== id);
  if (on !== std) st[list].push(id);
}

// The plan that was open before a link, the milestone list or Start over replaced it, so it
// can be brought back. `fresh` marks a plan that arrived that way and hasn't been edited:
// it, and the starting example, are never kept in place of your own.
const bare = (p) => JSON.stringify(Object.keys(DEFAULTS).filter((k) => k !== "tab" && k !== "view").map((k) => p[k]));
export const same = (a, b) => bare(a) === bare(b);
export const isExample = (st) => same(st, DEFAULTS);
export function keepLast(st) {
  if (st.fresh || !st.targets?.length || isExample(st)) return false;
  save(LAST, st);
  return true;
}
export const lastPlan = () => readPlan(load(LAST, {}), DEFAULTS);
export const dropLast = () => drop(LAST);

/** Replace the planner's products (used by the milestone list). */
export function setTargets(targets) {
  const st = savedPlan();
  keepLast(st);
  st.targets = targets;
  st.fresh = true;
  storePlan(st);
}
/** Add a product, or leave it be if the plan already makes it. */
export function addProduct(item, rate) {
  const st = savedPlan(), before = structuredClone(st);
  if (!st.targets.some((t) => t.item === item)) st.targets.push({ item, rate });
  delete st.fresh;
  storePlan(st);
  return () => storePlan(before);
}
/** Make `item` with this recipe and no other, adding the item if nothing in the plan makes it.
 *  Returns what puts the plan back. */
export function swapRecipe(id, item, rate) {
  const st = savedPlan(), before = structuredClone(st), now = current();
  for (const r of recipesMaking(item)) if (r.id !== id && r.out[0][0] === item) setRecipe(st, r.id, false);
  setRecipe(st, id, true);
  if (!st.targets.some((t) => t.item === item) && !now.res?.balance.has(item)) st.targets.push({ item, rate });
  delete st.fresh;
  storePlan(st);
  return () => storePlan(before);
}

// ── the plan, worked out ─────────────────────────────────────────────────────
export const asked = (st) => ({
  targets: st.targets.filter((t) => t.item && t.rate > 0), inputs: st.inputs.filter((t) => t.item),
  recipes: recipeSet(st), objective: st.objective, maxClock: st.maxClock,
});
let memo = { key: null, out: null, took: 0 };
export const solve = (st) => {
  const key = bare(st);
  if (memo.key !== key) { const t = performance.now(), out = evaluate(asked(st)); memo = { key, out, took: performance.now() - t }; }
  return memo.out;
};
export const solveTook = () => memo.took;
/** The saved plan and its result, for the other tools: { st, res, state, example }. */
export const current = () => { const st = savedPlan(), out = solve(st); return { st, ...out, example: isExample(st) }; };

// ── the chosen line, by recipe ───────────────────────────────────────────────
export const chosenLine = () => { const id = load("line", { recipe: null }).recipe; return recipeById[id] ? id : null; };
export const chooseLine = (recipe) => (recipe ? save("line", { recipe }) : drop("line"));

// ── miners and purity, by resource: they change a count, never the plan ──────
export const sourcePicks = () => load("sources", {});
export const pickSource = (item, pick) => save("sources", { ...sourcePicks(), [item]: { ...sourcePicks()[item], ...pick } });

// ── a tool opened from the plan ──────────────────────────────────────────────
// Carried inputs take the place of the tool's own, which are kept once until they're
// brought back or the carried ones are edited.
const ownKey = (tool) => tool + ".own";
export function carry(tool, defaults, values) {
  const now = load(tool, defaults);
  carried.add(tool);
  if (!ownOf(tool)) save(ownKey(tool), now);
  const next = { ...now, ...values };
  save(tool, next);
  return next;
}
export const carried = new Set(); // tools the plan has filled in while this page has been open
export const ownOf = (tool) => { const v = load(ownKey(tool), {}); return Object.keys(v).length ? v : null; };
export const dropOwn = (tool) => drop(ownKey(tool));
export function bringBack(tool) { const v = ownOf(tool); if (v) { save(tool, v); dropOwn(tool); carried.delete(tool); } return v; }

/** Go to a tool's page, or open it again if it's the one on screen. */
export function go(hash) {
  if (location.hash === hash) dispatchEvent(new Event("reopen")); else location.hash = hash;
}

const encode = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const decodePlan = (t) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
export function planLink(st) {
  const { tab, fresh, ...p } = st;
  return location.href.split("#")[0] + "#/planner?p=" + encode(p);
}
