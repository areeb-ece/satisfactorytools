// What each tool starts with, and what "Open in" carries to it from the plan.
import { say } from "./ui.js";
import { carry, go, bringBack, chooseLine, savedPlan, current, swapRecipe, addProduct } from "./plan.js";
import { shares, mainItem, extraction } from "./lib/flow.js";
import { items, itemName, recipeById, BELTS, D } from "./lib/game.js";

export const TOOL_DEFAULTS = {
  overclock: { item: "Motor", recipe: "Motor", target: 30, sloops: 0, clock: 100 },
  extract: { kind: "MinerMk2", resource: "OreIron", purity: "normal", clock: 100, count: 1, target: 480, well: { impure: 2, normal: 2, pure: 1 }, wellClock: 100, wellRes: "NitrogenGas" },
  power: { mode: "target", target: 1500, clock: 100, use: "GeneratorFuel|LiquidFuel", supply: 120, geo: { impure: 0, normal: 0, pure: 0 } },
  splitters: { item: "IronIngot", ins: [{ label: "Smelters A", rate: 240 }, { label: "Smelters B", rate: 135 }], outs: [{ label: "Plates", rate: 180 }, { label: "Rods", rate: 120 }, { label: "Out", rate: 75 }] },
  compare: { item: "Computer", rate: 10, base: "standard" },
  logistics: { item: "IronPlate", cars: 4, travel: 180, stops: 2, target: 2000, dItem: "Computer", km: 2, overhead: 50, batteries: null },
  sink: { list: [{ item: "ModularFrameHeavy", rate: 2 }, { item: "Computer", rate: 2.5 }], printed: 0, progress: 0 },
};
/** Floats from the solver, tidied to what a box can show. */
export const tidy = (n) => Math.round(n * 1e6) / 1e6;

/** A clock as the game takes it: four decimals, never short of what's needed. */
export const clockBox = (c) => Math.ceil(c * 1e6 - 1e-4) / 1e4;

const put = (tool, values, hash = "#/" + tool) => { carry(tool, TOOL_DEFAULTS[tool], values); go(hash); };
/** Open a tool filled in from one line of the plan. */
export const fromLine = {
  overclock: (L) => ({ item: mainItem(L), recipe: L.recipe.id, target: tidy(L.out[0][1]), sloops: 0, clock: clockBox(L.clock) }),
  compare: (L) => ({ item: mainItem(L), rate: tidy(L.out[0][1]), base: "planner" }),
  logistics: (L) => ({ item: mainItem(L), target: tidy(L.out[0][1]), dItem: mainItem(L) }),
  sink: (L) => ({ list: [{ item: mainItem(L), rate: tidy(L.out[0][1]) }] }),
  // `plan` says which line it came from, for the two stages and the single build of every machine.
  splitters: (L, res, st) => {
    const item = dividing(L, res) ?? mainItem(L), to = shares(res, item);
    return { item, ins: [{ label: L.recipe.name, rate: tidy(to.reduce((t, x) => t + x.rate, 0)) }], outs: to.map((x) => ({ label: x.line ? x.line.recipe.name : x.out ? "Goes out" : "Spare", rate: tidy(x.rate) })), belt: st.belt ?? BELTS.length - 1, plan: { item, stage: "between" } };
  },
};
/** The first thing a line makes that goes to more than one place, or null. */
export const dividing = (L, res) => L.out.map(([i]) => i).find((i) => shares(res, i).length > 1) ?? null;

export function openLine(tool, L, res) {
  chooseLine(L.recipe.id);
  if (tool === "items") return go("#/items/" + mainItem(L));
  put(tool, fromLine[tool](L, res, savedPlan()));
}
export const openPower = (mw) => put("power", { mode: "target", target: tidy(Math.ceil(mw * 10 - 1e-6) / 10) });
export const openSink = (targets) => put("sink", { list: targets.filter((t) => items[t.item].sink && !items[t.item].liquid).map((t) => ({ item: t.item, rate: t.rate })) });
export function openMiner(item, rate, pick) {
  const x = extraction(item, rate, pick);
  put("extract", x?.by === "FrackingExtractor" ? { kind: "FrackingExtractor", wellRes: item, target: tidy(rate) } : { kind: x.by, resource: item, purity: x.purity, target: tidy(rate), clock: 100 });
}
/** Resources in a plan that something digs up, most first. */
export const mineable = (res) => res.raw.filter((r) => D.resources.includes(r.item)).sort((a, b) => b.rate - a.rate);

/** Goes back to what a tool held before the plan filled it in. */
export function takeBack(tool) { bringBack(tool); dispatchEvent(new Event("reopen")); }

/** Use a recipe in the plan and no other for its item, and say so, with Undo. */
export function useRecipe(r, item, rate) {
  const undo = swapRecipe(r.id, item, rate);
  say(`Now using ${r.name}.`, { label: "Undo", run: () => { undo(); dispatchEvent(new Event("reopen")); } });
}
/** To the planner with an item: its line if the plan makes it, or added as a product. */
export function toPlanner(item, rate, recipe) {
  const { res } = current(), L = res?.lines.find((l) => l.recipe.id === recipe) ?? null, made = res?.lines.some((l) => mainItem(l) === item);
  let undo = null, text = "";
  if (!L) {
    undo = made && recipe ? swapRecipe(recipe, item, rate) : recipe && recipeById[recipe]?.alt ? swapRecipe(recipe, item, rate) : addProduct(item, rate);
    text = made ? `Now using ${recipeById[recipe].name}.` : `${itemName(item)} added to the plan.`;
  }
  chooseLine(recipe ?? res?.lines.find((l) => mainItem(l) === item)?.recipe.id);
  go("#/planner");
  if (undo) say(text, { label: "Undo", run: () => { undo(); dispatchEvent(new Event("reopen")); } });
}
