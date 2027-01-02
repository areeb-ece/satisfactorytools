// Save picture: what to draw, how, and a live preview of it.
import { h, btn, toggle, dialog, say, nextId } from "./ui.js";
import { toCanvas, toPNG, toSVG, fitScale } from "./image.js";
import { compose, choices, hasPanels, hasRates } from "./picture.js";

const TOKENS = ["enamel", "panel", "plate", "near", "ink", "ink-2", "rule", "edge", "belt", "chosen", "on-chosen", "bad", "bad-bg", "warn", "warn-bg"];
/** A scheme's colours, from css/tokens.css whichever is showing. */
function colours(scheme) {
  const root = document.documentElement, now = root.dataset.scheme;
  if (scheme !== "current") root.dataset.scheme = scheme;
  const cs = getComputedStyle(root), c = Object.fromEntries(TOKENS.map((t) => [t, cs.getPropertyValue("--" + t).trim()]));
  root.dataset.scheme = now;
  return c;
}
function saveBlob(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Kept for this visit.
const prefs = { format: "png", size: "3", scheme: "current", title: true, rates: true, panels: true };

export function openExport(tool, view) {
  const info = view.imageInfo?.();
  if (!info) return say("There’s nothing to draw yet.");
  const list = choices(info), n = (v) => Math.round(v).toLocaleString("en");
  let what = list.some((x) => x.id === "kept") ? "kept" : info.step === "machines" ? (info.pick != null ? "chain" : "machines") : list[0]?.id, spec = null, turn = 0;
  const preview = h("div", { class: "pv", role: "img", "aria-label": "Preview" }), dims = h("p", { class: "dims", role: "status" });
  const check = (key, label) => { const c = h("input", { type: "checkbox" }); c.checked = prefs[key]; c.addEventListener("change", () => { prefs[key] = c.checked; draw(); }); return h("label", { class: "ck" }, c, label); };
  const rates = check("rates", "Belt rates"), panels = check("panels", info.split ? "Build steps" : "List and totals");
  const set = (legend, ...kids) => h("fieldset", null, h("legend", { text: legend }), kids);
  const name = nextId("what");
  const size = toggle(["2", "3", "4", "6"].map((v) => ({ value: v, label: v + "×" })), prefs.size, (v) => { prefs.size = v; draw(); }, { label: "Size" });
  const sizes = set("Size", size);
  const go = btn("Save picture", run, { kind: "main" });
  const dlg = dialog("Save picture", h("div", { class: "pvbody" }, preview, h("div", { class: "pvopts" },
    list.length ? set("What", list.map((x) => { const r = h("input", { type: "radio", name, value: x.id }); r.checked = x.id === what; r.addEventListener("change", () => { what = x.id; draw(); }); return h("label", { class: "ck" }, r, x.label); })) : null,
    set("Format", toggle([{ value: "png", label: "PNG" }, { value: "svg", label: "SVG" }], prefs.format, (v) => { prefs.format = v; draw(); }, { label: "Format" })),
    sizes,
    set("Scheme", toggle([{ value: "current", label: "Current" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }], prefs.scheme, (v) => { prefs.scheme = v; draw(); }, { label: "Scheme" })),
    set("Include", check("title", "Title"), rates, panels),
    dims, go)), { cls: "picture" });

  async function draw() {
    const me = ++turn;
    rates.hidden = !hasRates(info, what); panels.hidden = !hasPanels(info, what); sizes.hidden = prefs.format === "svg";
    try {
      spec = { ...compose(info, { what, ...prefs }), colors: colours(prefs.scheme) };
      const f = fitScale(spec.width, spec.height, +prefs.size);
      dims.textContent = prefs.format === "svg" ? "" : `${n(spec.width * f)} by ${n(spec.height * f)} px${f < +prefs.size ? ". The most a browser can draw" : ""}`;
      go.disabled = false;
      const r = Math.min(2, devicePixelRatio || 1), w = Math.max(200, preview.clientWidth - 34);
      const cv = await toCanvas(spec, fitScale(spec.width, spec.height, Math.min(1, w / spec.width) * r));
      if (me !== turn || !dlg.isConnected) return;
      cv.style.setProperty("width", Math.min(w, spec.width) + "px");
      preview.replaceChildren(cv);
    } catch (e) { console.error(e); go.disabled = true; dims.textContent = e?.message || "This can’t be drawn."; }
  }
  async function run() {
    go.disabled = true;
    try {
      const file = ["satisfactorytools", tool.id, what && what !== "plan" ? what : "", new Date().toISOString().slice(0, 10)].filter(Boolean).join("-") + "." + prefs.format;
      const blob = prefs.format === "svg" ? new Blob([toSVG(spec, (await import("./font.js")).default)], { type: "image/svg+xml;charset=utf-8" }) : (await toPNG(spec, +prefs.size)).blob;
      saveBlob(blob, file);
      dlg.close();
      say(`Saved ${file}`);
    } catch (e) { dims.textContent = e?.message || String(e); go.disabled = false; }
  }
  draw();
  return dlg;
}
