// A saved or shared plan, checked before the planner uses it. A link can hold anything, and
// a plan that can't be read would stop the planner opening on every later visit.
import { items, recipeById } from "./game.js";

const has = (o, k) => typeof k === "string" && Object.hasOwn(o, k);
const OBJECTIVES = ["resources", "machines", "power"];

// { item, rate } rows: known items (or none picked yet), and a rate that's a number or empty.
const rows = (list) => (Array.isArray(list) ? list : [])
  .filter((r) => r && typeof r === "object" && (r.item == null || has(items, r.item)))
  .map((r) => ({ item: r.item ?? null, rate: Number.isFinite(r.rate) ? r.rate : null }));
const ids = (list) => (Array.isArray(list) ? list : []).filter((id) => has(recipeById, id));

/**
 * @param {*} p  whatever was saved, or came in a link
 * @param {object} defaults  used for anything missing or of the wrong kind
 * @returns {object|null}  a plan that's safe to open, or null when it isn't a plan at all
 */
export function readPlan(p, defaults) {
  if (!p || typeof p !== "object" || !Array.isArray(p.targets)) return null;
  const d = structuredClone(defaults);
  return {
    ...d, ...p,
    targets: rows(p.targets),
    inputs: rows(p.inputs),
    alts: ids(p.alts),
    off: ids(p.off),
    objective: OBJECTIVES.includes(p.objective) ? p.objective : d.objective,
    maxClock: Number.isFinite(p.maxClock) && p.maxClock >= 1 && p.maxClock <= 2.5 ? p.maxClock : d.maxClock,
    belt: Number.isInteger(p.belt) && p.belt >= 0 && p.belt <= 5 ? p.belt : d.belt,
  };
}
