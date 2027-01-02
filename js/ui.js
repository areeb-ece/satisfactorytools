// DOM helpers and the controls every tool shares. The page's security policy forbids style
// attributes, so nothing here writes one: sizes and places go through classes or
// el.style.setProperty (CSSOM), which the policy allows.
import { items, recipes, itemName, fmt, recipesMaking } from "./lib/game.js";
import { symbolOf, countSize } from "./lib/symbols.js";

const SVGNS = "http://www.w3.org/2000/svg";

function put(el, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.setAttribute("class", v);
    else if (k === "text") el.textContent = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === "vars") for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k === "data") Object.assign(el.dataset, v);
    else if (k in el && !k.includes("-") && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
}
function kids(el, list) {
  for (const c of list.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
/** h("div", { class: "x", on: { click } }, child, "text", [more]) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  put(el, props);
  return kids(el, children);
}
export function s(tag, props, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(props || {})) if (v != null) el.setAttribute(k, v);
  return kids(el, children);
}
export const clear = (el) => { el.replaceChildren(); return el; };
let uid = 0;
export const nextId = (p) => p + "-" + ++uid;

// ── marks ────────────────────────────────────────────────────────────────────
const ICONS = {
  x: [14, "M2 2l10 10M12 2 2 12", 2.2], plus: [12, "M6 1v10M1 6h10", 2], chevron: [12, "M1 3.5l5 5 5-5", 2],
  cross: [20, "M3 3l14 14M17 3 3 17", 3.5], tick: [12, "M1.5 6.5l3 3 6-7", 2.4],
  clock: [16, "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M8 4.5V8l2.5 1.8", 1.8],
  sun: [16, "M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M8 .8v1.6M8 13.6v1.6M.8 8h1.6M13.6 8h1.6M2.9 2.9l1.2 1.2M11.9 11.9l1.2 1.2M13.1 2.9l-1.2 1.2M4.1 11.9l-1.2 1.2", 1.5],
  moon: [16, "M13.5 10A6 6 0 0 1 6 2.5a6 6 0 1 0 7.5 7.5Z", 1.5],
};
export function icon(name) {
  const [size, d, w] = ICONS[name];
  return s("svg", { class: "ico", width: size, height: size, viewBox: `0 0 ${size} ${size}`, fill: name === "moon" ? "currentColor" : "none", stroke: "currentColor", "stroke-width": w, "aria-hidden": "true", focusable: "false" }, s("path", { d }));
}
/** A piece of equipment with a count inside. `small` leaves out detail that wouldn't read. */
export function symbol(key, count = "", { small = false } = {}) {
  const S = symbolOf(key), t = typeof count === "number" ? fmt(count, 0) : count;
  return s("svg", { class: "sym", "data-sym": key, viewBox: "0 0 96 60", "aria-hidden": "true", focusable: "false" },
    s("path", { d: S.d }), S.inner && !small ? s("path", { class: "in2", d: S.inner }) : null,
    s("text", { x: S.cx, y: S.cy, "dominant-baseline": "central", class: "c" + countSize(t) }, t));
}

// ── words and numbers ────────────────────────────────────────────────────────
export const u = (text) => h("span", { class: "u", text });
/** A number and its unit, which never break apart: val(412.5, "/min"). */
export const val = (n, unit, dp = 2) => {
  const t = typeof n === "number" ? fmt(n, dp) : n;
  return h("span", { class: "n", title: typeof n === "number" && Math.abs(n - Number(t.replace(/,/g, ""))) > 1e-9 ? fmt(n, 6) : null }, h("b", { text: t }), " ", u(unit));
};
export const perMin = (id) => (items[id]?.liquid ? "m³/min" : "/min");
export const rate = (id, n, dp = 2) => val(n, perMin(id), dp);
/** Power as [number, unit]: one decimal in MW, and GW from 10,000 MW. */
export const mwParts = (n) => (Math.abs(n) >= 10000 ? [fmt(n / 1000, 2), "GW"] : [fmt(n, 1), "MW"]);
export const power = (n) => val(...mwParts(n));
export const mwText = (n) => mwParts(n).join(" ");
export const itemLink = (id) => h("a", { href: "#/items/" + id, text: itemName(id) });
/** A list in words: a, b and c. */
export const listed = (l, join = " and ") => l.flatMap((x, i) => (i ? [i === l.length - 1 ? join : ", ", x] : [x]));

// ── saved state (per tool, in this browser only) ─────────────────────────────
const PREFIX = "satisfactorytools.";
export function load(key, defaults) {
  try {
    const v = JSON.parse(localStorage.getItem(PREFIX + key));
    if (v && typeof v === "object") return { ...structuredClone(defaults), ...v };
  } catch (e) { /* storage blocked or corrupt: start fresh */ }
  return structuredClone(defaults);
}
export function save(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* this visit only */ }
}
export function drop(key) {
  try { localStorage.removeItem(PREFIX + key); } catch (e) { /* storage blocked */ }
}

// ── layout ───────────────────────────────────────────────────────────────────
// Page widths in rem, so 200% text zoom gives the layout of half the width (css matches).
export const WIDE = matchMedia("(min-width: 77.5rem)"), MID = matchMedia("(min-width: 43.75rem)");
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── buttons ──────────────────────────────────────────────────────────────────
/** kind: "" a button, "main" the one that leads its group, "text" an underlined word, "add" a plus and words. */
export function btn(text, onClick, { kind = "", ico, cls = "", title, label, pressed, data } = {}) {
  const c = [kind === "text" ? "text" : kind === "add" ? "add" : "btn", kind === "main" && "main", cls].filter(Boolean).join(" ");
  return h("button", { class: c, type: "button", title, "aria-label": label, "aria-pressed": pressed == null ? null : String(pressed), data, on: { click: onClick } }, ico || kind === "add" ? icon(ico ?? "plus") : null, text || null);
}
export const closeBtn = (label, onClick, cls = "") => h("button", { class: "x " + cls, type: "button", "aria-label": label, title: label, on: { click: onClick } }, icon("x"));
/** Joined buttons, one pressed: Sheet and List. */
export function toggle(options, value, onChange, { label, cls = "" } = {}) {
  const box = h("div", { class: "lvl " + cls, role: "group", "aria-label": label });
  box.set = (v) => { for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.v === String(v))); };
  for (const o of options) box.append(h("button", { type: "button", "data-v": o.value, text: o.label, on: { click: () => { box.set(o.value); onChange(o.value); } } }));
  box.set(value);
  return box;
}
/** A word and a chevron that open a panel of actions: [[label, run], …]. */
export function menu(word, list) {
  const d = h("details", { class: "menu" }, h("summary", null, word, icon("chevron")));
  const panel = h("div", null);
  d.append(panel);
  d.set = (l) => panel.replaceChildren(...l.map(([t, run]) => h("button", { type: "button", text: t, on: { click: () => { d.open = false; d.querySelector("summary").focus(); run(); } } })));
  d.set(list);
  d.addEventListener("keydown", (e) => { if (e.key === "Escape" && d.open) { e.stopPropagation(); d.open = false; d.querySelector("summary").focus(); } });
  const out = (e) => { if (!d.isConnected) return document.removeEventListener("pointerdown", out); if (d.open && !d.contains(e.target)) d.open = false; };
  document.addEventListener("pointerdown", out);
  d.addEventListener("focusout", (e) => { if (e.relatedTarget && !d.contains(e.relatedTarget)) d.open = false; });
  return d;
}

// ── fields ───────────────────────────────────────────────────────────────────
/** Mark a control as wrong, with a sentence under it saying why (or clear it with null). */
export function flag(input, msg) {
  const box = input.closest(".errbox") ?? input.parentElement;
  let err = box.querySelector(":scope > .err");
  if (msg) {
    if (!err) { err = h("p", { class: "err", id: nextId("err"), role: "alert" }); box.append(err); }
    if (err.textContent !== msg) err.textContent = msg;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", err.id);
  } else {
    err?.remove();
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  markStale(input);
}
/** While a field is wrong, the results it feeds still show the last valid input: they're
 *  hatched and say so. A tool marks results with data-results; where one page holds several
 *  sums, data-sum around a field and its results keeps them apart. */
export function markStale() {
  const view = document.getElementById("view");
  if (!view) return;
  const scope = (el) => el.closest("[data-sum]");
  const wrong = new Set([...view.querySelectorAll('[aria-invalid="true"]')].map(scope));
  for (const el of view.querySelectorAll("[data-results]")) el.toggleAttribute("data-stale", wrong.has(scope(el)));
}
/** Marks a part of the page as one sum with its own fields and results (see markStale). */
export const sum = (el) => { el.dataset.sum = ""; return el; };
/** Shown only while the results around it are stale. */
export const staleTag = (text) => h("span", { class: "state old" }, icon("clock"), " " + text);

/** A label over its control. */
export function field(label, control, { cls = "" } = {}) {
  const target = control.matches?.("input, select") ? control : control.querySelector?.("input, select");
  if (target && !target.id) target.id = nextId("f");
  target?.removeAttribute("aria-label"); // the visible label names it
  return h("div", { class: "fl errbox " + cls }, h("label", { for: target?.id, text: label }), control);
}

/** What was typed: a number, null for nothing, NaN for anything else. */
export const parse = (t) => { const x = String(t).trim().replace(/,(?=\d{3})/g, ""); return x === "" ? null : /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(x) ? Number(x) : NaN; };
const plain = (v) => (v == null ? "" : String(Math.round(v * 1e6) / 1e6));

/** A number box. Nothing typed is an error unless `optional`. Up and Down change it by 1,
 *  with Shift by 10. `onChange` hears only numbers that are right; `onBad` the rest. */
export function num(value, onChange, { min = 0, max, above = min === 0 ? 0 : null, zero = false, int = false, optional = false, placeholder, label, cls = "", onBad, id } = {}) {
  const input = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", spellcheck: "false", class: "num " + cls, placeholder, value: plain(value), "aria-label": label, id });
  const says = max != null ? `Type a number from ${fmt(min)} to ${fmt(max)}.` : zero ? "Type 0 or more." : above === 0 && !int ? "Type a number above 0." : `Type ${int ? "a whole number, " : ""}${fmt(min)} or more.`;
  const wrong = (v) => (v == null ? !optional : !isFinite(v) || v < min || (max != null && v > max) || (above === 0 && !zero && v === 0) || (int && !Number.isInteger(v)));
  const read = () => { const v = parse(input.value), bad = wrong(v); flag(input, bad ? says : null); if (bad) onBad?.(); else onChange(v); };
  input.addEventListener("input", read);
  input.addEventListener("keydown", (e) => {
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const v = parse(input.value);
    let next = (isFinite(v) && v != null ? v : 0) + step * (e.shiftKey ? 10 : 1);
    next = Math.max(min, max != null ? Math.min(max, next) : next);
    if (above === 0 && !zero && next <= 0) return;
    input.value = plain(next);
    read();
  });
  /** Show a value set elsewhere, without saying it changed. */
  input.show = (v) => { const t = plain(v); if (parse(input.value) !== v || input.getAttribute("aria-invalid")) { input.value = t; flag(input, null); } };
  input.check = () => { const bad = wrong(parse(input.value)); flag(input, bad ? says : null); return !bad; };
  return input;
}

export function select(options, value, onChange, { label, cls } = {}) {
  const opt = (o) => h("option", { value: o.value, text: o.label });
  const sel = h("select", { class: cls, "aria-label": label, on: { change: () => onChange(sel.value) } },
    options.map((o) => (o.group ? h("optgroup", { label: o.group }, o.options.map(opt)) : opt(o))));
  sel.value = value;
  return sel;
}

// ── finding an item ──────────────────────────────────────────────────────────
const made = new Set(recipes.flatMap((r) => r.out.map(([o]) => o)));
const KINDS = {
  all: () => true, made: (id) => made.has(id), machine: (id) => recipesMaking(id).length > 0,
  sink: (id) => items[id].sink && !items[id].liquid,
};
const sorted = Object.keys(items).sort((a, b) => itemName(a).localeCompare(itemName(b)));
/** Items whose name holds the words typed, those starting with them first. */
export function search(text, kind = "all") {
  const t = text.trim().toLowerCase();
  const hit = sorted.filter((id) => KINDS[kind](id) && itemName(id).toLowerCase().includes(t));
  return t ? hit.sort((a, b) => itemName(b).toLowerCase().startsWith(t) - itemName(a).toLowerCase().startsWith(t)) : hit;
}
const byName = (name) => { const t = name.trim().toLowerCase(); return sorted.find((id) => itemName(id).toLowerCase() === t) ?? null; };
const UNFIT = { made: (n) => `No recipe makes ${n}.`, machine: (n) => `No recipe makes ${n}.`, sink: (n) => `${n} can’t be sunk.` };

/** A search box with its matches listed under it: arrows move, Enter picks, Escape closes.
 *  @param {(text) => {group?: string, id: string, label: string}[]} find */
export function searchBox(find, onPick, { value = "", placeholder, label, open = false, none = (t) => `Nothing is called “${t}”.`, cls = "" } = {}) {
  const id = nextId("list");
  const input = h("input", { type: "text", role: "combobox", autocomplete: "off", spellcheck: "false", placeholder, "aria-label": label, "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list", value, class: cls });
  const list = h("div", { class: "opts-list", role: "listbox", id, "aria-label": label || "Matches", hidden: !open });
  const count = h("span", { class: "vh", role: "status" });
  const box = h("div", { class: "combo" + (open ? " open" : "") }, input, list, count);
  let rows = [], at = -1;
  const mark = (i) => {
    at = i;
    rows.forEach((r, k) => r.el.setAttribute("aria-selected", String(k === i)));
    if (rows[i]) { input.setAttribute("aria-activedescendant", rows[i].el.id); rows[i].el.scrollIntoView({ block: "nearest" }); } else input.removeAttribute("aria-activedescendant");
  };
  const show = (on) => { list.hidden = !open && !on; input.setAttribute("aria-expanded", String(!list.hidden)); };
  const draw = (text) => {
    clear(list);
    rows = [];
    let group = null;
    for (const r of find(text)) {
      if (r.group && r.group !== group) list.append(h("h3", { text: (group = r.group), role: "presentation" }));
      const el = h("div", { role: "option", id: nextId("o"), "aria-selected": "false", class: r.cls, text: r.label });
      el.addEventListener("pointerdown", (e) => e.preventDefault());
      el.addEventListener("click", () => pick(r));
      list.append(el);
      rows.push({ ...r, el });
    }
    if (!rows.length) list.append(h("p", { class: "none", text: none(text.trim()) }));
    count.textContent = rows.length ? `${rows.length} match${rows.length === 1 ? "" : "es"}` : "";
    mark(text.trim() && rows.length ? 0 : -1);
  };
  const pick = (r) => { show(false); onPick(r.id, r, box); };
  input.addEventListener("input", () => { draw(input.value); show(true); });
  input.addEventListener("focus", () => { input.select(); });
  input.addEventListener("click", () => { if (list.hidden) { draw(""); show(true); const i = rows.findIndex((r) => r.label === input.value); if (i >= 0) mark(i); } });
  input.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      if (list.hidden) { draw(""); show(true); mark(Math.max(0, rows.findIndex((r) => r.label === input.value))); } else if (rows.length) mark((at + step + rows.length) % rows.length);
    } else if (e.key === "Enter" && !list.hidden && rows.length) { e.preventDefault(); pick(rows[Math.max(0, at)]); }
    else if (e.key === "Escape" && !list.hidden && !open) { e.preventDefault(); e.stopPropagation(); show(false); }
  });
  box.input = input;
  box.close = () => show(false);
  box.redraw = () => draw(input.value);
  draw(open ? value : "");
  if (!open) show(false);
  return box;
}
/** One item, chosen by name. `lead` are ids listed first, under `leadName`. */
export function itemBox(value, onChange, { kind = "made", lead = () => [], leadName = "In your plan", label, placeholder = "Search items" } = {}) {
  let now = value;
  const find = (t) => {
    const hit = search(t, kind), first = lead().filter((id) => hit.includes(id));
    return [...first.map((id) => ({ id, label: itemName(id), group: leadName })), ...hit.filter((id) => !first.includes(id)).map((id) => ({ id, label: itemName(id), group: first.length ? "Other items" : null }))];
  };
  const box = searchBox(find, (id) => { now = id; box.input.value = itemName(id); flag(box.input, null); onChange(id); }, { value: value ? itemName(value) : "", label, placeholder });
  box.classList.add("errbox");
  box.input.addEventListener("change", commit);
  function commit() {
    const t = box.input.value, id = byName(t);
    if (id && !KINDS[kind](id)) return flag(box.input, UNFIT[kind](itemName(id)));
    if (id && id !== now) { now = id; flag(box.input, null); onChange(id); } else if (id) flag(box.input, null);
    else flag(box.input, t.trim() ? `Nothing is called “${t.trim()}”.` : "Pick an item.");
  }
  box.input.addEventListener("blur", () => { box.close(); });
  box.show = (id) => { now = id; box.input.value = id ? itemName(id) : ""; flag(box.input, null); };
  return box;
}
export const recipesFor = (item) => (item ? recipesMaking(item).sort((a, b) => a.alt - b.alt || a.name.localeCompare(b.name)) : []);

// ── panels over the page ─────────────────────────────────────────────────────
/** A dialog: Escape and a press outside close it, and focus goes back where it was. */
export function dialog(name, children, { cls = "", heading = true } = {}) {
  const id = nextId("dlg"), back = document.activeElement;
  const dlg = h("dialog", { class: cls, "aria-label": heading ? null : name, "aria-labelledby": heading ? id : null },
    heading ? h("div", { class: "dlg-h" }, h("h2", { id, text: name }), closeBtn("Close", () => dlg.close())) : null, children);
  dlg.addEventListener("pointerdown", (e) => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); } });
  dlg.addEventListener("close", () => { dlg.remove(); if (document.activeElement?.matches("input, select, [data-line]")) return; const at = back?.checkVisibility?.() === false ? back.closest("details")?.querySelector("summary") : back; if (at?.isConnected) at.focus({ preventScroll: true }); }); // opened from a menu that has shut: its name
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
/** The item search as a panel, for adding or changing one. */
export function pickItem(name, onPick, { kind = "made", lead, leadName } = {}) {
  const box = searchBox((t) => { const hit = search(t, kind), first = (lead ?? []).filter((id) => hit.includes(id)); return [...first.map((id) => ({ id, label: itemName(id), group: leadName })), ...hit.filter((id) => !first.includes(id)).map((id) => ({ id, label: itemName(id), group: first.length ? "Other items" : null }))]; },
    (id) => { dlg.close(); onPick(id); }, { open: true, placeholder: "Search items", label: "Search items" });
  const dlg = dialog(name, box, { cls: "pick" });
  box.input.focus();
  return dlg;
}

let msgTimer;
/** A message along the bottom; with an action ({ label, run }) it stays 10 seconds. */
export function say(text, action) {
  const bar = document.getElementById("message");
  clearTimeout(msgTimer);
  const close = () => bar.replaceChildren();
  bar.replaceChildren(h("div", { class: "msg" }, h("span", { text }), action ? h("button", { type: "button", text: action.label, on: { click: () => { close(); action.run(); } } }) : null));
  msgTimer = setTimeout(close, action ? 10000 : 4000);
}

// ── tables ───────────────────────────────────────────────────────────────────
/** A table from column specs: { head, cell(row) → node|string, n (numeric), wrap, name }. The
 *  first is the row's name. On a narrow screen the columns that don't fit go into the row:
 *  a line above says how many, and a chevron opens them. */
export function table(cols, rows, { rowClass, onRow, pressed, caption, cls = "", fold = true } = {}) {
  const th = (c) => h("th", { class: [c.n && "r", c.cls].filter(Boolean).join(" ") || null, title: c.title, scope: "col" }, c.head ?? "");
  const body = h("tbody", null, rows.map((r, i) => {
    const cells = cols.map((c, k) => {
      const inner = c.cell(r, i);
      const el = h(k ? "td" : "th", { scope: k ? null : "row", class: [c.n && "r", c.wrap && "w", c.cls].filter(Boolean).join(" ") || null }, inner === "" || inner == null ? h("span", { class: "vh", text: "none" }) : inner);
      return el;
    });
    const tr = h("tr", { class: rowClass?.(r, i) }, cells);
    if (onRow) { tr.classList.add("go"); tr.addEventListener("click", (e) => { if (!e.target.closest("a, button, input, select, .more-c")) onRow(r, i); }); }
    if (pressed) tr.dataset.on = String(!!pressed(r, i));
    return tr;
  }));
  const el = h("table", { class: "tbl " + cls }, caption ? h("caption", { class: "vh", text: caption }) : null, h("thead", null, h("tr", null, cols.map(th))), body);
  const note = h("p", { class: "more-n", hidden: true });
  const box = h("div", { class: "tw" }, note, el);
  if (fold) foldColumns(box, el, note, cols);
  return box;
}
function foldColumns(box, el, note, cols) {
  let last = -1, hidden = 0;
  const trs = [...el.querySelectorAll("thead tr, tbody tr")];
  const cellsOf = (tr) => [...tr.children].filter((c) => !c.matches(".more-c"));
  const fit = () => {
    const W = box.clientWidth;
    if (!W || W === last) return;
    last = W;
    el.querySelectorAll(".more-r").forEach((x) => x.remove());
    el.querySelectorAll(".more-c").forEach((x) => x.remove());
    trs.forEach((tr) => cellsOf(tr).forEach((c) => (c.hidden = false)));
    hidden = 0;
    if (el.scrollWidth <= W + 1) { note.hidden = true; return; }
    trs.forEach((tr) => tr.append(tr.closest("thead") ? h("td", { class: "more-c" }) : h("td", { class: "more-c" }, h("button", { type: "button", class: "x", "aria-expanded": "false", "aria-label": "More about " + (tr.querySelector("th")?.textContent ?? "this row"), on: { click: (e) => openRow(tr, e.currentTarget) } }, icon("chevron")))));
    for (let k = cols.length - 1; k > 0 && el.scrollWidth > W + 1; k--) { trs.forEach((tr) => (cellsOf(tr)[k].hidden = true)); hidden++; }
    note.hidden = false;
    note.textContent = `${hidden} more column${hidden === 1 ? "" : "s"} in each row`;
  };
  const openRow = (tr, b) => {
    const on = b.getAttribute("aria-expanded") === "true";
    b.setAttribute("aria-expanded", String(!on));
    if (on) return tr.nextElementSibling.remove();
    const cells = cellsOf(tr);
    tr.after(h("tr", { class: "more-r" }, h("td", { colspan: cols.length - hidden + 1 }, h("dl", null, cols.map((c, k) => (cells[k].hidden ? [h("dt", null, typeof c.head === "string" ? c.head : c.head?.cloneNode(true)), h("dd", null, [...cells[k].childNodes].map((n) => n.cloneNode(true)))] : null))))));
  };
  new ResizeObserver(fit).observe(box);
}

/** One Tab stop for a list of buttons; the arrow keys move between them by where they are. */
export function rove(box, sel, { onMove } = {}) {
  box.addEventListener("keydown", (e) => {
    const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    const el = e.target.closest(sel);
    if (!d || !el || e.ctrlKey || e.metaKey || e.altKey) return;
    const all = [...box.querySelectorAll(sel)].filter((x) => x.offsetParent);
    const c = (x) => { const r = x.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const [x0, y0] = c(el);
    let best = null, score = Infinity;
    for (const o of all) {
      if (o === el) continue;
      const [x, y] = c(o), along = (x - x0) * d[0] + (y - y0) * d[1], off = Math.abs((x - x0) * d[1]) + Math.abs((y - y0) * d[0]);
      if (along <= 4) continue;
      const v = along + off * (d[0] ? 0.9 : 2.5);
      if (v < score) { score = v; best = o; }
    }
    e.preventDefault();
    if (!best) return;
    for (const o of all) o.tabIndex = o === best ? 0 : -1;
    best.focus({ preventScroll: !!onMove });
    onMove?.(best);
  });
}
