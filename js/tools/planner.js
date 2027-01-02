// The production planner: one plan, drawn as a flow sheet that's also its form. Products
// are typed at the right edge, limits and things already here at the left, and the sheet
// between them is the answer.
import { h, clear, load, save, btn, closeBtn, toggle, menu, select, num, icon, symbol, val, u, rate, power, mwParts, perMin, listed, staleTag, markStale, pickItem, dialog, say, still, nextId, WIDE, MID } from "../ui.js";
import { recipes, recipeById, itemName, fmt, pct, isConversion, D, BELTS, perMinute, machinePower, basePower } from "../lib/game.js";
import { flowOf, lineId, mainItem, shares, beltFor, extraction, extractorsFor, byBuilding, machineCount, raised, scaledDown, thriftier } from "../lib/flow.js";
import { DEFAULTS, savedPlan, storePlan, capOf, recipeSet, setRecipe, same, isExample, keepLast, lastPlan, dropLast, asked, solve, solveTook, chosenLine, chooseLine, sourcePicks, pickSource, planLink, decodePlan } from "../plan.js";
import { readPlan } from "../lib/saved.js";
import { Sheet, pannable, wideModel, tallModel, bankModel, WEIGHT, lineName, buildingName, plural } from "../sheet.js";
import { openLine, openPower, openSink, openMiner, mineable, dividing } from "../open.js";

const OBJECTIVE = [{ value: "resources", label: "raw resources" }, { value: "machines", label: "machines" }, { value: "power", label: "power" }];
const MAX_KEPT = 6;
export const recipesOn = (st) => {
  const alts = st.alts.filter((id) => recipeById[id]?.alt).length, conv = st.alts.some((id) => isConversion(recipeById[id] ?? {}));
  const bits = [alts ? `${alts} alternate${alts === 1 ? "" : "s"} on` : null, st.off.length ? `${st.off.length} standard off` : null, conv ? "converters on" : null].filter(Boolean);
  return bits.length ? bits.join(", ") : "Standard recipes";
};

export default {
  id: "planner", tab: "Planner", title: "Production planner",
  mount(view, args, params) {
    let st = savedPlan();
    if (params.get("p")) {
      try {
        const next = { ...readPlan(decodePlan(params.get("p")), DEFAULTS), tab: st.tab, fresh: true };
        if (!next.targets) throw new Error("not a plan");
        const had = !same(next, st) && keepLast(st);
        st = next;
        storePlan(st);
        say("Loaded the shared plan." + (had ? " Yours is kept." : ""), had ? { label: "Go back to yours", run: goBack } : null);
      } catch (e) { say("That plan link is damaged."); }
      history.replaceState(null, "", "#/planner");
    }
    st.targets = st.targets.filter((t) => t.item);
    const S = { chosen: chosenLine(), kept: [], step: "lines", as: load("sheet", { as: "sheet" }).as, editing: false, open: null, level: null };
    let out = null, flow = null, ui = null, timer, sayTimer;
    const cap = () => capOf(st);
    const byId = (id) => flow?.lines.get("m:" + id) ?? null;

    // ── changes ────────────────────────────────────────────────────────────
    const edited = (now = false) => {
      delete st.fresh;
      storePlan(st);
      clearTimeout(timer);
      if (solveTook() > 300 && ui) ui.busy.hidden = false;
      timer = setTimeout(run, now ? 0 : solveTook() > 300 ? 300 : 90);
      if (now) { clearTimeout(timer); run(); }
    };
    function open(p) { st = p; storePlan(st); S.kept = []; S.step = "lines"; S.level = null; build(); }
    function goBack() { const p = lastPlan(); if (!p) return; if (!keepLast(st)) dropLast(); open(p); }
    const startOver = () => { const had = keepLast(st); open(structuredClone(DEFAULTS)); if (had) say("Back to the example plan. Yours is kept.", { label: "Undo", run: goBack }); };
    function copyLink() {
      const url = planLink(st);
      const ok = () => say("Link copied. It holds the whole plan. Nothing is uploaded.");
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(ok, () => prompt("Copy this link:", url)); else prompt("Copy this link:", url);
    }
    const actions = () => [["Copy link", copyLink], ["Save picture", () => view.savePicture?.()], ...(lastPlan() ? [["Go back to your last plan", goBack]] : []), ["Start over", startOver]];

    const limitOf = (item) => st.inputs.find((i) => i.item === item);
    function setLimit(item, v) {
      const at = limitOf(item), dug = D.resources.includes(item);
      if (v == null && dug) st.inputs = st.inputs.filter((i) => i.item !== item);
      else if (at) { at.rate = v; st.inputs = st.inputs.filter((i) => i === at || i.item !== item); } else st.inputs.push({ item, rate: v });
      edited();
    }
    const addProduct = () => pickItem("Add a product", (item) => { const had = st.targets.find((t) => t.item === item); if (!had) st.targets.push({ item, rate: 5 }); edited(true); focusProduct(st.targets.findIndex((t) => t.item === item)); });
    const addInput = () => pickItem("Add what you have", (item) => { if (!limitOf(item)) st.inputs.push({ item, rate: null }); edited(true); view.querySelector(`[data-src="${item}"] input`)?.focus(); }, { kind: "all" });
    const changeProduct = (t) => pickItem("Make instead of " + itemName(t.item), (item) => { const i = st.targets.indexOf(t); st.targets[i] = { item, rate: t.rate }; edited(true); focusProduct(i); });
    function removeProduct(t) {
      const i = st.targets.indexOf(t);
      st.targets = st.targets.filter((x) => x !== t);
      edited(true);
      focusProduct(Math.min(i, st.targets.length - 1));
      say(`${itemName(t.item)} removed.`, { label: "Undo", run: () => { st.targets = [...st.targets]; st.targets.splice(i, 0, t); edited(true); focusProduct(i); } });
    }
    const focusProduct = (i) => { const el = view.querySelectorAll("[data-product] input")[i]; if (el) { el.focus(); el.select(); } else view.querySelector("[data-add]")?.focus(); };
    const rateBox = (t) => {
      const box = num(t.rate, (v) => { t.rate = v; edited(); }, { label: `${itemName(t.item)}, ${perMin(t.item)}`, onBad: () => refreshTotals() });
      box.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; e.preventDefault(); const all = [...view.querySelectorAll("[data-product] input")], n = all[(all.indexOf(box) + 1) % all.length]; n.focus(); n.select(); });
      return box;
    };
    const minerSelects = (item) => {
      const list = extractorsFor(item), pick = extraction(item, 1, sourcePicks()[item]);
      if (!pick) return [];
      const change = (p) => { pickSource(item, p); refresh(); };
      return [
        list.length > 1 ? select(list.map((k) => ({ value: k, label: D.extractors[k].name })), pick.by, (v) => change({ by: v }), { label: `${itemName(item)}: ${/Miner/.test(list[0]) ? "miner" : "extractor"}` }) : null,
        pick.usesPurity ? select([["impure", "Impure nodes"], ["normal", "Normal nodes"], ["pure", "Pure nodes"]].map(([value, label]) => ({ value, label })), pick.purity, (v) => change({ purity: v }), { label: `${itemName(item)}: node purity` }) : null,
      ];
    };
    const limitBox = (item) => num(limitOf(item)?.rate ?? null, (v) => setLimit(item, v), { optional: true, placeholder: "no limit", label: `${itemName(item)}, at most, ${perMin(item)}`, onBad: () => refreshTotals() });
    const option = (label, control) => { const id = nextId("o"); control.id = id; return h("div", { class: "opt" }, h("label", { for: id, text: label }), control); };
    const clocks = () => [...new Set([1, 1.5, 2, 2.5, st.maxClock])].sort((a, b) => a - b).map((c) => ({ value: String(c), label: pct(c, 0) }));
    const optionControls = () => [
      option("Use the least", select(OBJECTIVE, st.objective, (v) => { st.objective = v; edited(true); })),
      option("Clock up to", select(clocks(), String(st.maxClock), (v) => { st.maxClock = +v; edited(true); })),
      option("Belts up to", select(BELTS.map((b, i) => ({ value: String(i), label: b.name.replace("Belt ", "") })).reverse(), String(st.belt), (v) => { st.belt = +v; edited(true); })),
    ];

    // ── the page ───────────────────────────────────────────────────────────
    function build() {
      ui?.sheet?.destroy();
      ui?.ro?.disconnect();
      clear(view);
      const wide = WIDE.matches;
      ui = { wide, totals: h("span", { class: "totals" }), busy: h("span", { class: "u", text: "Working it out…", hidden: true }), live: h("p", { class: "vh", role: "status" }), strip: h("section", { class: "strip" }), stop: h("div", { class: "stop-at" }) };
      const answer = h("div", { class: "answer", "data-results": "" }, h("div", { class: "read" }, staleTag("Last valid plan"), ui.totals, ui.busy), ui.live);
      const plan = h("div", { class: "plan" });
      ui.recipes = btn(recipesOn(st), () => chooser(), { title: "Choose recipes" });
      ui.recipes.setAttribute("aria-haspopup", "dialog");
      if (wide) {
        ui.clear = btn("Clear highlights", () => { S.kept = []; refresh(); }, { kind: "text" });
        ui.menu = menu("Plan", actions());
        answer.append(h("div", { class: "opts" }, optionControls(), ui.recipes, ui.clear),
          h("div", { class: "ends" }, toggle([{ value: "sheet", label: "Sheet" }, { value: "list", label: "List" }], S.as, (v) => { S.as = v; save("sheet", { as: v }); S.step = "lines"; refresh(); }, { label: "Show as" }), ui.menu));
        ui.mid = h("div", { class: "mid", role: "group", id: "result", tabindex: "-1" });
        ui.srcs = h("div", { class: "blocks" }); ui.prods = h("div", { class: "blocks" });
        ui.blocks = { src: new Map(), out: new Map() };
        ui.example = h("span", { class: "exd", text: "Example plan" });
        ui.level = toggle([{ value: "overview", label: "Overview" }, { value: "lines", label: "Lines" }], "overview", (v) => { S.level = v; refresh(); if (v === "lines") openAt(); }, { label: "Detail", cls: "levels" });
        ui.key = h("div", { class: "keyat" });
        ui.box = h("div", { class: "sheet", "data-results": "" },
          h("section", { class: "edgeP in", "aria-label": "Comes in" }, btn("Add what you have", addInput, { kind: "add", cls: "top0" }), ui.srcs),
          ui.mid, ui.example, ui.key, ui.level,
          h("section", { class: "edgeP out", "aria-label": "Goes out" }, h("h2", null, "Make ", u("/min")), ui.prods, btn("Add product", addProduct, { kind: "add", data: { add: "" } })));
        ui.sheet = new Sheet(h("div", { class: "pan" }), sheetEvents);
        ui.list = h("div", { class: "listat" });
        ui.mid.append(ui.sheet.box, ui.list);
        panning(ui.sheet);
        for (const b of [ui.srcs, ui.prods]) {
          b.addEventListener("scroll", () => { if (S.as !== "list" && b.scrollTop) { ui.sheet.box.scrollTop += b.scrollTop; b.scrollTop = 0; } });
          b.addEventListener("wheel", (e) => { const p = ui.sheet.box; if (S.as !== "list" && p.scrollHeight > p.clientHeight + 1) { p.scrollTop += e.deltaY; e.preventDefault(); } }, { passive: false });
        }
        ui.sheet.box.addEventListener("scroll", follow);
        plan.append(answer, ui.stop, ui.box, ui.strip);
      } else {
        ui.change = h("div", { class: "change-at" });
        ui.vsheet = h("div", { class: "vsheet", role: "group", id: "result", tabindex: "-1", "data-results": "" });
        ui.sheet = new Sheet(ui.vsheet, sheetEvents);
        ui.key = h("div", { class: "vkey" });
        ui.clear = btn("Clear highlights", () => { S.kept = []; refresh(); }, { kind: "text" });
        plan.append(answer, ui.change, ui.stop, ui.vsheet, ui.key, ui.strip);
      }
      view.append(plan);
      ui.ro = new ResizeObserver(() => { const el = wide ? ui.mid : ui.vsheet; if (el.clientWidth === ui.w && (!wide || el.clientHeight === ui.h)) return; if (out) drawSheet(); });
      ui.ro.observe(wide ? ui.mid : ui.vsheet);
      run();
    }
    const sheetEvents = {
      choose: (id) => choose(id), keep: (id) => keep(id),
    };
    function follow() { const y = S.as === "list" ? 0 : ui.sheet.box.scrollTop; for (const b of [ui.srcs, ui.prods]) b.style.setProperty("--y", -y + "px"); }

    function run() {
      out = solve(st);
      flow = out.res ? flowOf(out.res) : null;
      if (ui.busy) ui.busy.hidden = true;
      if (flow && S.chosen && !byId(S.chosen)) { S.chosen = null; S.step = "lines"; }
      if (flow) S.kept = S.kept.filter((k) => byId(k));
      refresh();
      clearTimeout(sayTimer);
      sayTimer = setTimeout(() => { if (ui.live.isConnected) ui.live.textContent = document.querySelector("#view [data-stale]") ? "Showing the last valid plan" : out.state === "ok" ? totalsText(out.res) : ""; }, 600);
    }
    const totalsText = (res) => `${fmt(machineCount(res), 0)} ${machineCount(res) === 1 ? "machine" : "machines"}, ${mwParts(res.power).join(" ")}`;
    function refreshTotals() { clearTimeout(sayTimer); sayTimer = setTimeout(() => { ui.live.textContent = "Showing the last valid plan"; }, 600); }

    function refresh() {
      const res = out.res;
      const n = res ? machineCount(res) : 0;
      ui.totals.replaceChildren(...(!res ? [h("span", { class: "would", text: st.targets.length ? "" : "Nothing to make yet" })]
        : out.state === "ok" ? [h("span", null, h("b", { text: fmt(n, 0) }), u(n === 1 ? "machine" : "machines")), h("span", null, h("b", { text: mwParts(res.power)[0] }), u(mwParts(res.power)[1]))]
          : [h("span", { class: "would" }, (out.state === "recipe" ? "The rest takes " : "Would take ") + `${fmt(n, 0)} machine${n === 1 ? "" : "s"}, `, h("span", { class: "n" }, mwParts(res.power)[0], " ", u(mwParts(res.power)[1])))]));
      ui.recipes.textContent = recipesOn(st);
      ui.clear.hidden = !S.kept.length;
      ui.menu?.set(actions());
      drawStop();
      if (!ui.wide) drawChange();
      drawStrip();
      drawSheet();
      view.imageInfo = res ? () => ({ plan: true, st, out, stop: ui.stop.querySelector("p")?.textContent.replace(/\s+/g, " ").trim() ?? null, picks: sourcePicks(), model: ui.sheet.model, list: ui.wide && S.as === "list", flow, chosen: S.chosen, kept: S.kept, step: S.step, pick: ui.sheet.pick ?? null, cap: cap(), box: ui.sheet.box, stale: !!view.querySelector("[data-stale]") }) : null;
      markStale();
    }

    // ── can't be made ──────────────────────────────────────────────────────
    function drawStop() {
      if (out.state === "ok" || out.state === "empty") return clear(ui.stop);
      const names = (l, join) => listed(l.map(itemName), join).join("");
      let text, fix;
      if (out.state === "limit") {
        const [s, ...more] = out.short, less = scaledDown(asked(st), out.short), up = raised(out.short);
        text = [`${itemName(s.item)} is ${fmt(s.need - s.limit)} `, u(perMin(s.item)), " short.", more.length ? ` ${names(more.map((x) => x.item))} ${more.length > 1 ? "are" : "is"} short too.` : ""];
        fix = [
          btn(more.length ? `Raise ${more.length === 1 ? "both" : "all " + up.length} limits` : `Raise limit to ${fmt(up[0].rate, 4)}`, () => { for (const r of up) limitOf(r.item).rate = r.rate; edited(true); ui.blocks?.src.get(s.item)?.querySelector("input")?.focus(); }, { kind: "main" }),
          less ? btn(`Make ${fmt(Math.floor(less.share * 1000) / 10, 1)}% instead`, () => { st.targets = st.targets.map((t) => less.targets.find((x) => x.item === t.item) ? { ...t, rate: Math.floor(t.rate * less.share * 1e4 + 1e-6) / 1e4 } : t); edited(true); (view.querySelector("[data-product] input") ?? view.querySelector(".chg"))?.focus(); }) : null,
          btn("Use other recipes", () => chooser({ less: s.item })),
        ];
      } else {
        const via = out.missing.every((m) => out.stuck.includes(m)) ? "" : `, which ${names(out.stuck)} need${out.stuck.length > 1 ? "" : "s"}`;
        text = [`Nothing turned on makes ${names(out.missing, " or ")}${via}.`];
        fix = [
          ...out.suggest.map((r, i) => btn("Turn on " + r.name, () => { setRecipe(st, r.id, true); edited(true); ui.recipes.isConnected ? ui.recipes.focus() : view.querySelector(".chg")?.focus(); }, { kind: i ? "" : "main" })),
          ...out.missing.slice(0, 2).map((m) => btn(`Add ${itemName(m)} as an input`, () => { if (!limitOf(m)) st.inputs.push({ item: m, rate: null }); edited(true); (view.querySelector(`[data-src="${m}"] input`) ?? view.querySelector("#result"))?.focus(); })),
        ];
      }
      const said = text.map((t) => (t instanceof Node ? t.textContent : t)).join("");
      if (ui.stop.dataset.said === said + fix.length && ui.stop.firstChild) { ui.stop.querySelector(".fix").replaceChildren(...fix.filter(Boolean)); return; }
      ui.stop.dataset.said = said + fix.length;
      ui.stop.replaceChildren(h("div", { class: "stop", role: "alert" }, h("p", null, icon("cross"), h("span", null, h("strong", { text: "Can’t be made." }), " ", text)), h("div", { class: "fix" }, fix)));
    }

    // ── a phone's or tablet's way in: what it makes, or the whole form ─────
    function drawChange() {
      const key = JSON.stringify([S.editing, S.editing ? [st.targets.map((t) => t.item), sourceItems(), lastPlan() != null] : st.targets, isExample(st)]);
      if (ui.change.dataset.k === key) { // leave the boxes being typed in alone
        for (const el of ui.change.querySelectorAll("[data-src]")) srcWords(el);
        return;
      }
      ui.change.dataset.k = key;
      if (!S.editing) return ui.change.replaceChildren(h("div", { class: "change" },
        h("p", null, isExample(st) ? [u("Example plan"), h("br")] : null, st.targets.length ? ["Making ", listed(st.targets.map((t) => h("span", { class: "n", text: `${fmt(t.rate, 4)} ${itemName(t.item)}` })), ", "), " ", u("/min")] : "Add a product to see what it takes."),
        ui.clear, btn("Change", () => { S.editing = true; refresh(); ui.change.querySelector(".btn")?.focus(); }, { cls: "chg" })));
      const srcs = sourceItems().map((item) => h("div", { class: "esrc", data: { src: item } }, h("div", { class: "eh" }, h("h2", { text: itemName(item) }), limitOf(item) && !D.resources.includes(item) ? closeBtn("Remove " + itemName(item), () => { st.inputs = st.inputs.filter((i) => i.item !== item); edited(true); }) : null),
        h("div", { class: "og" }, (() => { const c = limitBox(item), id = nextId("l"); c.id = id; return h("div", { class: "errbox" }, h("label", { for: id }, "At most ", u(perMin(item))), c); })(), minerSelects(item))));
      ui.change.replaceChildren(h("div", { class: "editor" },
        h("div", null, h("div", { class: "eh" }, h("h2", null, "Make ", u("/min")), btn("Done", () => { S.editing = false; refresh(); ui.change.querySelector(".chg")?.focus(); }, { kind: "main" })),
          h("ul", null, st.targets.map((t) => h("li", { data: { product: t.item }, class: "errbox" }, h("button", { type: "button", class: "nameb", text: itemName(t.item), title: "Change what this is", on: { click: () => changeProduct(t) } }), rateBox(t), closeBtn("Remove " + itemName(t.item), () => removeProduct(t))))),
          btn("Add product", addProduct, { kind: "add", data: { add: "" } })),
        h("div", { class: "esrcs" }, srcs, btn("Add what you have", addInput, { kind: "add" })),
        h("div", { class: "og" }, optionControls(), ui.recipes),
        h("div", { class: "more" }, actions().map(([t, f]) => btn(t, f, { kind: "text" })))));
    }

    // ── the edges ──────────────────────────────────────────────────────────
    const sourceItems = () => [...new Set([...(out.res?.raw ?? []).map((r) => r.item), ...st.inputs.map((i) => i.item).filter(Boolean)])];
    const usedOf = (item) => out.res?.raw.find((r) => r.item === item)?.rate ?? 0;
    const srcWords = () => {};
    function sourceBlock(item, compact) {
      const el = h("div", { class: "src", data: { src: item } }), dug = extractorsFor(item).length > 0, mine = !D.resources.includes(item);
      const amount = h("span", { class: "amount" }), lim = limitBox(item), symAt = h("span", { class: "sym-at" }), id = nextId("l");
      lim.id = id;
      const limRow = h("div", { class: "errbox" }, h("div", { class: "lim" }, h("label", { for: id, text: "At most" }), lim));
      const more = h("div", { class: "below" }, minerSelects(item));
      const rm = mine ? closeBtn("Remove " + itemName(item), () => { st.inputs = st.inputs.filter((i) => i.item !== item); edited(true); view.querySelector(".top0")?.focus(); }) : null;
      if (compact) {
        const head = h("button", { type: "button", class: "cmp", "aria-expanded": "false" }, h("span", { class: "cw" }, h("b", { text: itemName(item) }), amount), symAt), body = h("div", { class: "opened" }, limRow, more, rm);
        head.addEventListener("click", () => { S.open = S.open === item ? null : item; drawSheet(); });
        el.append(head, body);
        el.open = (on) => { head.setAttribute("aria-expanded", String(on)); body.hidden = !on; };
      } else el.append(h("div", { class: "above" }, h("div", { class: "eh" }, h("h2", { text: itemName(item) }), rm), amount, limRow), symAt, more);
      el.show = () => {
        const n = usedOf(item), x = dug && n ? extraction(item, n, sourcePicks()[item]) : null, lack = out.state === "limit" && out.short.some((s) => s.item === item);
        amount.replaceChildren(n ? rate(item, n) : u("Not used"));
        symAt.replaceChildren(...(x ? [symbol(x.by, x.count, { small: compact }), h("span", { class: "vh", text: `${x.count} ${plural(x.name, x.count)}` })] : []));
        symAt.hidden = !x;
        limRow.classList.toggle("lack", lack);
        if (document.activeElement !== lim && !lim.matches('[aria-invalid="true"]')) lim.show(limitOf(item)?.rate ?? null);
        else if (document.activeElement === lim && (limitOf(item)?.rate ?? null) !== null && lack === false && Number(lim.value) !== limitOf(item)?.rate && !lim.matches('[aria-invalid="true"]')) lim.show(limitOf(item).rate);
      };
      // Where its belt leaves: level with the symbol, or with the amount when nothing digs it up.
      el.port = () => { const at = symAt.hidden || !symAt.firstChild ? (compact ? el.querySelector(".cmp") : amount) : symAt, r = at.getBoundingClientRect(), q = el.getBoundingClientRect(); return r.top - q.top + r.height * (symAt.hidden || compact ? 0.5 : 0.34); };
      return el;
    }
    function productBlock(t) {
      const box = rateBox(t), el = h("div", { class: "prod errbox", data: { product: t.item } }, h("button", { type: "button", class: "nameb", text: itemName(t.item), title: "Change what this is", on: { click: () => changeProduct(t) } }), h("div", { class: "pr" }, box, closeBtn("Remove " + itemName(t.item), () => removeProduct(t))));
      el.show = () => { el.classList.toggle("stuck", out.state === "recipe" && out.stuck.includes(t.item)); if (document.activeElement !== box && !box.matches('[aria-invalid="true"]')) box.show(t.rate); };
      el.port = () => { const r = box.getBoundingClientRect(); return r.top - el.getBoundingClientRect().top + r.height / 2; };
      return el;
    }
    /** Keep the blocks on the page in step with the plan, without touching one being typed in. */
    function syncEdges() {
      const items = sourceItems(), compact = items.length > 3, { src, out: prods } = ui.blocks;
      if (ui.compact !== compact) { for (const el of src.values()) el.remove(); src.clear(); ui.compact = compact; }
      for (const [k, el] of src) if (!items.includes(k)) { el.remove(); src.delete(k); }
      for (const item of items) { if (!src.has(item)) { const el = sourceBlock(item, compact); src.set(item, el); } const el = src.get(item); ui.srcs.append(...(el.isConnected ? [] : [el])); el.show(); el.open?.(S.open === item); }
      for (const [k, el] of prods) if (!st.targets.includes(k)) { el.remove(); prods.delete(k); }
      for (const t of st.targets) { if (!prods.has(t)) { const el = productBlock(t); prods.set(t, el); ui.prods.append(el); } prods.get(t).show(); }
      return { items };
    }
    const TOP = 44; // the edges' headings stand above their blocks
    function ends(items) {
      const size = (el) => el.getBoundingClientRect().height;
      const src = items.map((item) => { const el = ui.blocks.src.get(item); return { item, h: Math.ceil(size(el)), port: Math.round(el.port()), gap: ui.compact ? 4 : 18, els: [el] }; });
      const outs = [];
      for (const t of st.targets) { const el = ui.blocks.out.get(t), e = outs.find((o) => o.item === t.item), hh = Math.max(76, Math.ceil(size(el)) + 8); if (e) { e.els.push([el, e.h]); e.h += hh; } else outs.push({ item: t.item, h: hh, port: Math.round(el.port()), els: [[el, 0]] }); }
      return { src, out: outs };
    }
    const placeAt = (el, y) => { el.style.setProperty("top", Math.round(y - TOP) + "px"); if (!el.placed) { el.placed = true; el.classList.add("put"); requestAnimationFrame(() => el.classList.remove("put")); } };

    function drawSheet() {
      if (!ui.wide) return drawTall();
      const { items } = syncEdges(), list = S.as === "list", bank = !list && S.step === "machines" && S.chosen && flow;
      ui.box.classList.toggle("as-list", list);
      ui.list.hidden = !list; ui.sheet.box.hidden = list;
      const at0 = scrollY, foot = list ? 0 : Math.max(0, (ui.key.querySelector("details[open]")?.offsetHeight ?? 0) + 14 - 46); // an open key of more than a row
      ui.box.style.setProperty("--need", "0px");
      ui.example.hidden = list || !isExample(st) || !!bank;
      const W = ui.mid.clientWidth;
      let H = ui.mid.clientHeight - foot;
      if (!W) return;
      ui.w = W; ui.h = H + foot;
      ui.mid.setAttribute("aria-label", flow ? `Flow sheet. ${flow.lines.size} line${flow.lines.size === 1 ? "" : "s"}. Arrow keys move between them.` : "Flow sheet");
      let model = null, fits = true;
      const scale = (s) => ui.box.style.setProperty("--S", s);
      const make = (s, small, tight, only = true) => { scale(s); const E = ends(items), m = wideModel({ only, res: out.res, flow: flow ?? { lines: new Map(), nets: [], sources: [], products: [] }, W, H, S: s, small, tight, cap: cap(), ends: E }); return m && { E, m }; };
      let at = null;
      // Large if it fits, with its words on more lines if need be; then the usual size.
      if (W >= 1020 && H >= 500) for (const t of [0, 1]) { at = make(1.2, false, t); if (at?.m.fits) break; at = null; }
      for (let t = 0; !at && t < 3; t++) { at = make(1, false, t); if (!at?.m.fits) at = null; }
      fits = !!at;
      if (!fits && S.level !== "lines") for (let t = 0; t < 4; t++) { at = make(1, true, t, t < 3); if (at?.m.fits) break; }
      // A plan this size is always seen whole: the sheet gets taller than the window instead.
      if (at && !at.m.fits && at.m.W <= W + 0.5 && flow.lines.size <= 60 && !list && !bank) {
        ui.box.style.setProperty("--need", at.m.H + foot + "px");
        ui.h = ui.mid.clientHeight; H = ui.h - foot;
        at = make(1, true, 3, false);
      }
      if (!at) { H -= 46; at = make(1, false, 0, false); }
      const over = !at.m.fits && !list && !bank;
      ui.box.style.setProperty("--foot", (over ? 46 : 0) + foot + "px");
      if (scrollY !== at0) scrollTo(0, at0);
      ui.level.hidden = fits || list || !!bank;
      ui.box.classList.toggle("two", !ui.level.hidden);
      ui.level.set(S.level === "lines" ? "lines" : "overview");
      model = at.m;
      const E = at.E;
      if (list) {
        scale(1);
        const col = (l, y0, gap) => { let y = y0; for (const e of l) for (const x of e.els) { const el = Array.isArray(x) ? x[0] : x; placeAt(el, y); y += Math.max(el.getBoundingClientRect().height, gap ? 0 : 76) + (gap || 8); } };
        col(ends(items).src, TOP + 8, 14); col(ends(items).out, TOP + 8, 0);
        drawList();
      } else {
        clear(ui.list);
        for (const e of E.src) placeAt(e.els[0], model.pos.get("src:" + e.item).y);
        for (const e of E.out) for (const [el, dy] of e.els) placeAt(el, model.pos.get("out:" + e.item).y + dy);
        model.short = out.state === "limit" ? out.short : [];
        model.portOf = (i) => E.src.find((e) => e.item === i)?.port ?? 0;
        const first = !ui.sheet.model;
        if (bank) model = bankModel({ res: out.res, flow, id: "m:" + S.chosen, W, H, cap: cap(), picks: sourcePicks() });
        ui.sheet.draw(model, { chosen: S.chosen, kept: S.kept, ghost: out.state === "limit" });
        ui.srcs.classList.toggle("ghost", out.state === "limit");
        if (!fits && (first || ui.wasFit) && !bank) openAt();
        ui.wasFit = fits;
      }
      follow();
      drawKey(!list && !bank && flow ? true : false);
    }
    /** A plan too big to see whole opens at its products, where most of what makes them shows. */
    function openAt() {
      const m = ui.sheet.model, p = ui.sheet.box, vh = p.clientHeight, x0 = m.W - p.clientWidth;
      const near = m.plates.filter((q) => q.x > x0), inView = (y, a, b) => a >= y && b <= y + vh;
      const makers = flow.nets.flatMap((n) => n.to.filter((t) => t.out).map((t) => [near.find((q) => q.id === n.from), m.pos.get(t.node).y + m.ports.get(t.node)])).filter(([q]) => q);
      // First of all a product beside the line that makes it, then as many lines as will show.
      const seen = (y) => near.filter((q) => inView(y, q.y, q.y + q.sh)).length + (makers.some(([q, at]) => inView(y, q.y, q.y + q.sh) && inView(y, at, at)) ? 1000 : 0);
      const tops = [0, ...near.flatMap((q) => [q.y - 48, q.y + q.sh + 48 - vh]), ...makers.map(([, at]) => at - 60)].map((y) => Math.max(0, y)).sort((a, b) => a - b);
      p.scrollTo(p.scrollWidth, tops.reduce((a, b) => (seen(b) > seen(a) ? b : a)));
    }
    function drawTall() {
      const W = ui.vsheet.clientWidth;
      if (!W) return;
      ui.w = W;
      if (!flow) { ui.sheet.canvas.hidden = true; ui.key.replaceChildren(); return; }
      ui.sheet.canvas.hidden = false;
      const bank = S.step === "machines" && S.chosen, picks = sourcePicks();
      ui.vsheet.setAttribute("aria-label", bank ? lineName(byId(S.chosen)) + ", every machine" : "Flow sheet, top to bottom");
      ui.sheet.draw(bank ? bankModel({ res: out.res, flow, id: "m:" + S.chosen, W, H: 0, cap: cap(), picks, narrow: true }) : tallModel({ res: out.res, flow, W, cap: cap(), picks, short: out.state === "limit" ? out.short : [] }), { chosen: S.chosen, kept: S.kept, ghost: out.state === "limit" });
      drawKey(!bank);
    }

    // ── the key: only the marks this plan uses ─────────────────────────────
    function drawKey(on) {
      if (!on) return ui.key.replaceChildren();
      const marks = new Set(), nets = flow.nets; let pipe = false, loop = false, divides = false, spare = false, twice = false;
      for (const n of nets) for (const r of [n.rate, ...n.to.map((t) => t.rate)]) { const b = beltFor(n.item, r, cap()); if (b.liquid) pipe = true; else marks.add(b.mark); if (b.count > 1) twice = true; }
      for (const n of nets) { if (n.to.length > 1) divides = true; if (n.spare > 1e-4) spare = true; }
      loop = (ui.sheet.model?.segs ?? []).some((s) => s.loop);
      const line = (inner) => { const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("width", 30); svg.setAttribute("viewBox", "5 0 30 12"); svg.setAttribute("height", 12); svg.setAttribute("aria-hidden", "true"); svg.innerHTML = inner; return svg; };
      const p = (w, extra = "", c = "belt") => `<path d="M0 6H40" stroke="var(--${c})" stroke-width="${w}" ${extra}/>`;
      const li = [...[...marks].sort().map((n, i) => [p(WEIGHT[n]), (i ? "" : "Belt ") + "Mk." + n]), twice && [p(11) + p(3, "", "panel"), "Two or more belts"], pipe && [p(7) + p(3, "", "panel"), "Pipe"], divides && ui.wide && [p(2.5) + '<rect x="14" y="0" width="12" height="12" fill="var(--panel)" stroke="var(--belt)" stroke-width="2"/>', "Belt divides"], loop && [p(2.5, 'stroke-dasharray="8 5"'), "Loops back"], spare && ui.wide && ['<path d="M8 6H30M30 0V12" stroke="var(--warn)" stroke-width="2.5"/>', "Spare"]].filter(Boolean);
      const open = ui.key.querySelector("details")?.open ?? false, sig = li.map((x) => x[1]).join();
      if (ui.key.dataset.sig === sig && ui.key.firstChild) return;
      ui.key.dataset.sig = sig;
      const d = h("details", { class: "key" }, h("summary", { text: "Key" }), h("ul", null, li.map(([svg, t]) => h("li", null, line(svg), t))));
      d.open = open;
      if (ui.wide) d.addEventListener("toggle", () => { if (d.isConnected && d.open !== open) drawSheet(); });
      d.addEventListener("keydown", (e) => { if (e.key === "Escape" && d.open) { e.stopPropagation(); d.open = false; d.querySelector("summary").focus(); } });
      ui.key.replaceChildren(d);
    }

    // ── the List ───────────────────────────────────────────────────────────
    function drawList() {
      const res = out.res, was = ui.list.contains(document.activeElement) ? document.activeElement.dataset.line : null;
      if (!res) return clear(ui.list);
      const amounts = (l, bold) => l.map(([i, n], k) => [k ? ", " : "", h("span", { class: "n" }, bold ? h("b", { text: fmt(n) }) : fmt(n), perMin(i) === "/min" ? "" : " m³"), bold && k === 0 ? "" : " " + itemName(i)]);
      const th = (t, r, o) => h("th", { scope: "col", class: r ? "r" : null, ...o }, t);
      const tb = h("table", { class: "tbl list" }, h("thead", null, h("tr", null, th("Line"), th("Build", true, { colspan: 2 }), th("Clock", true), th("Power, MW", true), th("Takes, /min"), th("Makes, /min", true), th("Belt"))),
        h("tbody", null, [...flow.lines.values()].map((L, i) => {
          const on = L.recipe.id === S.chosen, spare = flow.nets.filter((n) => n.from === lineId(L) && n.spare > 1e-4), b = beltFor(mainItem(L), L.out[0][1], cap());
          return h("tr", { class: on ? "on" : null, on: { click: () => choose(on ? null : L.recipe.id) } },
            h("th", { scope: "row", class: "w" }, h("button", { type: "button", "data-line": L.recipe.id, "aria-pressed": String(on), tabindex: (S.chosen ? on : i === 0) ? "0" : "-1", text: lineName(L) })),
            h("td", { class: "r" }, h("b", { text: fmt(L.built, 0) })), h("td", { class: "bn w", text: buildingName(L) }), h("td", { class: "r", text: pct(L.clock) }), h("td", { class: "r", text: fmt(L.power, 1) }),
            h("td", { class: "w" }, amounts(L.in)), h("td", { class: "r w" }, amounts(L.out, true), spare.map((n) => h("span", { class: "w-tag", text: `${fmt(n.spare)}${perMin(n.item) === "/min" ? "" : " m³"} spare` }))), h("td", { text: b.text }));
        })));
      tb.addEventListener("keydown", (e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], bs = [...tb.querySelectorAll("[data-line]")], i = bs.indexOf(e.target);
        if (!step || i < 0) return;
        e.preventDefault();
        const n = bs[i + step];
        if (n) { bs.forEach((x) => (x.tabIndex = x === n ? 0 : -1)); n.focus(); }
      });
      ui.list.replaceChildren(tb);
      if (was) tb.querySelector(`[data-line="${was}"]`)?.focus({ preventScroll: true });
    }

    // ── choosing ───────────────────────────────────────────────────────────
    function choose(id) {
      const was = S.chosen;
      S.chosen = id;
      chooseLine(id);
      if (!id) S.step = "lines";
      refresh();
      if (id && !ui.wide) requestAnimationFrame(reveal);
      if (id && ui.wide && S.as !== "list" && S.step === "lines") { const p = ui.sheet.plateOf(id); if (p) ui.sheet.show(p); }
      return was;
    }
    const reveal = () => { const el = ui.sheet.plateOf(S.chosen); if (!el || S.step === "machines") return ui.vsheet.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }); el.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }); };
    function closeLine() {
      const was = S.chosen;
      choose(null);
      if (S.as === "list" && ui.wide) ui.list.querySelector(`[data-line="${was}"]`)?.focus(); else ui.sheet.focusLine(was);
    }
    function keep(id) {
      if (S.kept.includes(id)) S.kept = S.kept.filter((x) => x !== id);
      else if (S.kept.length < MAX_KEPT) S.kept = [...S.kept, id];
      else return say("Six is the most.");
      refresh();
    }
    function setStep(step) {
      S.step = step;
      if (S.as === "list" && step === "machines") { S.as = "sheet"; save("sheet", { as: "sheet" }); view.querySelector(".ends .lvl").set("sheet"); }
      refresh();
      view.querySelector("[data-step]")?.focus({ preventScroll: true });
      if (!ui.wide) reveal();
    }
    view.onkeydown = (e) => { if (e.key === "Escape" && S.chosen && !document.querySelector("dialog[open]") && !e.target.closest("details[open]")) { e.preventDefault(); closeLine(); } };

    // ── the strip ──────────────────────────────────────────────────────────
    function drawStrip() {
      const res = out.res, el = ui.strip, L = S.chosen ? byId(S.chosen) : null;
      const had = el.contains(document.activeElement) ? document.activeElement.dataset.act : null;
      el.dataset.results = "";
      if (!res) { el.className = "strip all"; el.removeAttribute("aria-label"); return clear(el); }
      const act = (b, k) => { b.dataset.act = k; return b; };
      if (!L) {
        el.className = "strip all";
        el.setAttribute("aria-label", "Totals by building");
        const mine = mineable(res)[0];
        const sinkable = st.targets.some((t) => t.rate > 0);
        el.replaceChildren(h("div", { class: "tots" }, byBuilding(res).map((b) => h("div", null, symbol(b.b, b.count, { small: true }), h("span", null, h("b", { text: b.name }), h("br"), power(b.power), h("span", { class: "vh", text: `, ${b.count} to build` }))))),
          h("div", { class: "take" }, h("h3", { text: "Open plan in" }), h("div", null, res.power > 0 ? act(btn("Power", () => openPower(res.power)), "power") : null, mine ? act(btn("Miner", () => openMiner(mine.item, mine.rate, sourcePicks()[mine.item])), "miner") : null, sinkable ? act(btn("Sink", () => openSink(st.targets)), "sink") : null)));
      } else {
        el.className = "strip one-line" + (ui.wide || MID.matches ? "" : " dock");
        el.setAttribute("aria-label", lineName(L));
        const item = mainItem(L), b = beltFor(item, L.out[0][1], cap()), exact = Math.abs(L.clock * 100 - Math.round(L.clock * 1e4) / 100) > 5e-5, one = perMinute(L.recipe), bank = S.step === "machines", kept = S.kept.includes(L.recipe.id);
        const div = L.out.map(([i]) => i).filter((i) => shares(res, i).length > 1);
        const made = ([i, n], k) => [k ? h("br") : "", val(n, perMin(i)), i === item && lineName(L).includes(itemName(i)) ? "" : " " + itemName(i), ", ", beltFor(i, n, cap()).name.startsWith("Pipe") ? "" : "Belt ", beltFor(i, n, cap()).text];
        const where = (i) => shares(res, i).map((x) => h("span", { class: "n", text: `${fmt(x.share * 100, 1)}% ${x.out ? "out" : x.spare ? "spare" : "to " + lineName(x.line)}` }));
        const per = ([i, n]) => h("span", { class: "n" }, h("b", { text: fmt(n * L.clock, 3) }), `${perMin(i) === "/min" ? "" : " m³"} ${itemName(i)}`);
        const more = [["Trains", () => openLine("logistics", L, res)], ["Sink", () => openLine("sink", L, res)]];
        el.replaceChildren(
          h("div", null, h("h2", null, lineName(L)), h("p", null, L.out.map(made), h("br"), power(L.power), div.map((i) => [h("br"), L.out.length > 1 ? itemName(i) + ": " : "", listed(where(i), ", ")]))),
          h("div", null, h("h3", { text: "Each " + buildingName(L) }), h("p", null, exact ? [pct(L.clock, 4) + " exactly", h("br")] : null, L.in.length ? ["In ", listed(one.in.map(per)), " ", u("/min"), h("br")] : null, "Out ", L.out.length > 1 ? listed(one.out.map(per)) : h("b", { text: fmt(one.out[0][1] * L.clock, 3) }), " ", u(L.out.length > 1 ? "/min" : perMin(item)), h("br"), power(machinePower(basePower(L.recipe), L.clock)))),
          h("div", { class: "take" }, h("h3", { text: "Open in" }),
            h("div", null, act(btn("Overclock", () => openLine("overclock", L, res), { kind: "main" }), "overclock"), dividing(L, res) ? act(btn("Splitter", () => openLine("splitters", L, res)), "splitters") : null, act(btn("Alternates", () => openLine("compare", L, res)), "compare"), act(btn("Item", () => openLine("items", L, res)), "items"),
              ui.wide ? h("div", { class: "up" }, menu("More", more)) : S.more ? more.map(([t, f]) => btn(t, f)) : null),
            h("div", { class: "here" }, (() => { const x = btn(bank ? "Show all lines" : "Show machines", () => setStep(bank ? "lines" : "machines"), { kind: "text" }); x.dataset.step = ""; return act(x, "step"); })(),
              act((() => { const full = !kept && S.kept.length >= MAX_KEPT, x = btn(kept ? "Stop highlighting" : full ? "Six is the most" : "Keep highlighted", () => keep(L.recipe.id), { kind: "text", pressed: kept }); x.disabled = full; return x; })(), "keep"),
              ui.wide || S.more ? null : btn("More", () => { S.more = true; drawStrip(); [...el.querySelectorAll(".take .btn")].at(-2).focus(); }, { kind: "text" }))),
          act(closeBtn("Close " + lineName(L), closeLine, "shut"), "close"));
      }
      if (had) el.querySelector(`[data-act="${had}"]`)?.focus({ preventScroll: true });
    }

    // ── panning and stepping the sheet ─────────────────────────────────────
    function panning(sheet) {
      const p = sheet.box;
      pannable(p, sheet);
      let last = 0;
      p.addEventListener("wheel", (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        if (performance.now() - last < 350 || Math.abs(e.deltaY) < 2) return;
        last = performance.now();
        const into = e.deltaY < 0, line = e.target.closest("[data-line]")?.dataset.line, can = !ui.level.hidden;
        if (S.step === "machines") { if (!into) { S.step = "lines"; refresh(); } return; }
        if (can && into && S.level !== "lines") {
          const r = p.getBoundingClientRect(), fx = (p.scrollLeft + e.clientX - r.left) / p.scrollWidth, fy = (p.scrollTop + e.clientY - r.top) / p.scrollHeight;
          S.level = "lines"; refresh();
          p.scrollTo(fx * p.scrollWidth - (e.clientX - r.left), fy * p.scrollHeight - (e.clientY - r.top));
        } else if (into && line) { choose(line); S.step = "machines"; refresh(); } else if (can && !into && S.level === "lines") { S.level = "overview"; refresh(); }
      }, { passive: false });
    }

    // ── recipes ────────────────────────────────────────────────────────────
    function chooser({ less } = {}) {
      const groups = new Map();
      for (const r of recipes) { const o = r.out[0][0]; (groups.get(o) ?? groups.set(o, []).get(o)).push(r); }
      const all = [...groups].filter(([, rs]) => rs.length > 1 || rs.some((r) => r.alt)).sort((a, b) => itemName(a[0]).localeCompare(itemName(b[0])));
      let only = less && out.res ? new Set(thriftier(asked(st), out.res, less)) : null;
      const body = h("div", { class: "recs" }), filter = h("input", { type: "text", placeholder: "Item or recipe", "aria-label": "Filter recipes", autocomplete: "off", spellcheck: "false" });
      const note = h("div", { class: "recnote" });
      const set = recipeSet(st), sync = () => { set.clear(); for (const id of recipeSet(st)) set.add(id); };
      const draw = () => {
        const q = filter.value.trim().toLowerCase(), used = new Set((out.res?.lines ?? []).flatMap((L) => L.out.map(([o]) => o)));
        sync();
        note.replaceChildren(...(only ? [h("p", null, only.size ? `These take less ${itemName(less)}.` : `No other recipe here takes less ${itemName(less)}.`), btn("Show all recipes", () => { only = null; draw(); filter.focus(); }, { kind: "text" })] : []));
        const hit = all.map(([it, rs]) => [it, rs, only ? rs.some((r) => only.has(r.id)) : !q || itemName(it).toLowerCase().includes(q) || rs.some((r) => r.name.toLowerCase().includes(q))]).filter((x) => x[2]);
        const group = ([it, rs]) => {
          const fs = h("fieldset", null, h("legend", { text: itemName(it) }), rs.map((r, i) => {
            const c = h("input", { type: "checkbox", tabindex: i ? "-1" : "0", "data-recipe": r.id });
            c.checked = set.has(r.id);
            c.addEventListener("change", () => { setRecipe(st, r.id, c.checked); edited(true); });
            return h("label", { class: only?.has(r.id) ? "hit" : null }, c, h("span", null, h("b", { text: r.name }), r.alt ? "" : isConversion(r) ? h("span", { class: "u", text: " converter" }) : h("span", { class: "u", text: " standard" }), h("span", { class: "rin" }, perMinute(r).in.map(([i, n], k) => [k ? ", " : "", `${fmt(n)}${perMin(i) === "/min" ? "" : " m³"} ${itemName(i)}`]), r.in.length ? [" ", u("/min")] : "nothing")));
          }));
          fs.addEventListener("keydown", (e) => { const s = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], cs = [...fs.querySelectorAll("input")], i = cs.indexOf(e.target); if (!s || i < 0) return; e.preventDefault(); const n = cs[(i + s + cs.length) % cs.length]; cs.forEach((x) => (x.tabIndex = x === n ? 0 : -1)); n.focus(); });
          return fs;
        };
        const inPlan = hit.filter(([it]) => used.has(it)), rest = hit.filter(([it]) => !used.has(it));
        body.replaceChildren(...[...(inPlan.length ? [h("h3", { text: "In this plan" }), h("div", { class: "reccols" }, inPlan.map(group))] : []), ...(rest.length ? [inPlan.length ? h("h3", { text: "Other items" }) : null, h("div", { class: "reccols" }, rest.map(group))] : [])].filter(Boolean), ...(hit.length ? [] : [h("p", { class: "none", text: only ? "" : `Nothing is called “${filter.value.trim()}”.` })]));
      };
      filter.addEventListener("input", () => { only = null; draw(); });
      const every = (on) => { st.alts = on ? recipes.filter((r) => r.alt).map((r) => r.id) : []; if (!on) st.off = []; edited(true); draw(); };
      const dlg = dialog("Recipes", [h("div", { class: "rectop" }, filter, btn("All alternates on", () => every(true)), btn("Standard recipes only", () => every(false))), note, body], { cls: "recipes" });
      draw();
      filter.focus();
      return dlg;
    }

    const relay = () => { if (!view.contains(ui.totals)) return; build(); };
    WIDE.addEventListener("change", relay);
    MID.addEventListener("change", relay);
    if (document.fonts?.status !== "loaded") document.fonts?.ready.then(() => { if (view.contains(ui.totals)) drawSheet(); });
    build();
    return () => { WIDE.removeEventListener("change", relay); MID.removeEventListener("change", relay); ui.ro.disconnect(); ui.sheet.destroy(); clearTimeout(timer); clearTimeout(sayTimer); view.onkeydown = null; };
  },
};
