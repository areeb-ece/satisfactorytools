// The shell: ten tool tabs, hash routes (#/planner, #/items/IronPlate), Go to, and the
// light and dark switch. Each tool is a module with { id, tab, title, mount(view, args, params) };
// mount may return what to do when the tool is left.
import { h, clear, load, save, searchBox, search, WIDE } from "./ui.js";
import { current, chooseLine } from "./plan.js";
import { itemName } from "./lib/game.js";
import planner from "./tools/planner.js";
import splitters from "./tools/splitters.js";
import overclock from "./tools/overclock.js";
import extract from "./tools/extract.js";
import power from "./tools/power.js";
import items from "./tools/items.js";
import compare from "./tools/compare.js";
import milestones from "./tools/milestones.js";
import logistics from "./tools/logistics.js";
import sink from "./tools/sink.js";

const TOOLS = [planner, splitters, overclock, extract, power, items, compare, milestones, logistics, sink];
const $ = (id) => document.getElementById(id);
const view = $("view"), tabs = $("tabs");

tabs.append(...TOOLS.map((t) => h("a", { href: "#/" + t.id, "data-id": t.id, text: t.tab })));

let now = null, leave = null, tool = TOOLS[0], focusLine = null; // a line Go to picked, focused once its page is up
function route(again = false) {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  let parts;
  try { parts = path.split("/").map(decodeURIComponent); } catch (e) { parts = [""]; } // a stray % in the address
  const [id, ...args] = parts;
  // No tool named (the old home page's address): the last one used, or the planner.
  const next = TOOLS.find((t) => t.id === id) ?? TOOLS.find((t) => t.id === load("tool", { id: "planner" }).id) ?? TOOLS[0];
  const key = next.id + "/" + args.join("/") + "?" + query;
  if (key === now && again !== true) return;
  const same = tool === next && now != null;
  now = key;
  if (same && next.show && again !== true) return next.show(args);
  leave?.();
  leave = null;
  tool = next;
  save("tool", { id: tool.id });
  for (const a of tabs.children) { if (a.dataset.id === tool.id) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  $("where").firstElementChild.textContent = tool.title;
  $("title").textContent = tool.title;
  document.title = tool.title + " · Satisfactory Tools";
  clear(view);
  view.className = "view t-" + tool.id;
  view.imageInfo = null;
  if (!same) scrollTo(0, 0);
  leave = tool.mount(view, args, new URLSearchParams(query)) ?? null;
  if (focusLine) { const id = focusLine; focusLine = null; requestAnimationFrame(() => view.querySelector(`[data-line="${id}"]`)?.focus()); }
}
view.savePicture = async () => { const { openExport } = await import("./export.js"); openExport(tool, view); };

// ── Go to ────────────────────────────────────────────────────────────────────
function goTo(from) {
  const open = document.querySelector("dialog.goto");
  if (open) return open.querySelector("input").select();
  const find = (t) => {
    const q = t.trim().toLowerCase(), hit = (...w) => w.join(" ").toLowerCase().includes(q), lines = current().res?.lines ?? [];
    return [
      ...(q || !WIDE.matches ? TOOLS.filter((x) => hit(x.tab, x.title)).map((x) => ({ group: "Tools", id: "#/" + x.id, label: x.title, cls: x === tool ? "here" : null })) : []),
      ...lines.filter((L) => hit(L.recipe.name)).map((L) => ({ group: "Lines in your plan", id: "#/planner", line: L.recipe.id, label: L.recipe.name })),
      ...(q ? search(t) : []).slice(0, 40).map((id) => ({ group: "Items", id: "#/items/" + id, label: itemName(id) })),
    ];
  };
  const box = searchBox(find, (hash, r) => {
    dlg.close();
    if (r.line) { chooseLine(r.line); focusLine = r.line; }
    if (location.hash === hash || (r.line && tool.id === "planner")) route(true); else location.hash = hash;
  }, { open: true, placeholder: "Tool, line or item", label: "Tool, line or item", none: (t) => `Nothing here is called “${t}”.` });
  const dlg = h("dialog", { class: "goto", "aria-label": "Go to" }, box);
  dlg.addEventListener("pointerdown", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => { dlg.remove(); from.setAttribute("aria-expanded", "false"); if (document.activeElement === document.body) from.focus(); });
  document.body.append(dlg);
  from.setAttribute("aria-expanded", "true");
  dlg.showModal();
  box.input.focus();
}
const opener = () => (WIDE.matches ? $("find") : $("where"));
for (const b of [$("find"), $("where")]) b.addEventListener("click", () => goTo(b));
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); goTo(opener()); } });

// ── light and dark ───────────────────────────────────────────────────────────
const sw = $("scheme"), showScheme = () => { const dark = window.Scheme.get() === "dark"; sw.setAttribute("aria-checked", String(dark)); sw.title = dark ? "Dark scheme is on" : "Dark scheme is off"; };
sw.addEventListener("click", () => window.Scheme.set(window.Scheme.get() === "dark" ? "light" : "dark"));
document.documentElement.addEventListener("schemechange", showScheme);
showScheme();

const offline = () => { $("offline").textContent = navigator.onLine ? "" : "Offline. Everything still works."; };
addEventListener("online", offline);
addEventListener("offline", offline);
offline();

// The skip link goes to the result without touching the address (the hash is the route).
$("skip").addEventListener("click", () => { const el = view.querySelector("#result") ?? $("main"); el.setAttribute("tabindex", "-1"); el.focus(); });
addEventListener("hashchange", () => route());
addEventListener("reopen", () => route(true));
route();
