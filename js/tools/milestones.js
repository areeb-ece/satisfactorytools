// Milestone shopping list: tick off what's done, see the parts still to deliver.
import { h, clear, load, save, num, select, itemLink, table, btn, field, say, toggle, staleTag, markStale, icon } from "../ui.js";
import { itemName, fmt, recipesMaking } from "../lib/game.js";
import { MILESTONES, ELEVATOR, ELEVATOR_COST, totals } from "../lib/milestones.js";
import { setTargets, keepLast, savedPlan, go } from "../plan.js";

const KEY = "milestones";
const GROUPS = [...[...new Set(MILESTONES.map((m) => m.tier))].map((t) => ({ id: "t" + t, name: t ? "Tier " + t : "Onboarding", list: MILESTONES.filter((m) => m.tier === t).map((m) => ({ id: m.id, name: m.name, cost: m.cost })) })),
  { id: "e", name: "Space Elevator", scaled: true, list: ELEVATOR.map((p) => ({ id: "phase:" + p.phase, name: `Phase ${p.phase}, ${p.name}`, note: `unlocks ${p.unlocks}`, cost: p.cost })) }];

export default {
  id: "milestones", tab: "Milestones", title: "Milestone shopping list",
  mount(view) {
    const st = load(KEY, { done: [], skip: [], cost: 1, minutes: 60 });
    const done = new Set(st.done), skip = new Set(st.skip), half = load("milestones.view", { as: "list", open: null });
    const persist = () => { st.done = [...done]; st.skip = [...skip]; save(KEY, st); };
    const todo = () => new Set(GROUPS.flatMap((g) => g.list.map((m) => m.id)).filter((id) => !done.has(id) && !skip.has(id)));
    const firstLeft = GROUPS.find((g) => g.list.some((m) => !done.has(m.id)))?.id;
    const open = new Set(half.open ?? (firstLeft ? [firstLeft] : []));
    const tiers = h("div", { class: "tiers" }), out = h("div", { "data-results": "" });
    const sayTab = (n) => { const b = swap.querySelector('[data-v="parts"]'); b.textContent = n ? `Parts to deliver (${n})` : "Parts to deliver"; };

    const set = (ids, on) => { for (const id of ids) if (on) done.add(id); else done.delete(id); persist(); drawTiers(); draw(); };
    const untick = (ids, msg) => { if (!ids.length) return; set(ids, false); say(msg, { label: "Undo", run: () => set(ids, true) }); };
    const costText = (g, m) => m.cost.map(([i, n], k) => [k ? ", " : "", h("span", { class: "n", text: `${fmt(Math.ceil(n * (g.scaled ? st.cost : 1)), 0)} ${itemName(i)}` })]);
    function drawTiers() {
      const was = tiers.contains(document.activeElement) ? document.activeElement.id || document.activeElement.dataset.f : null, y = tiers.scrollTop;
      clear(tiers);
      for (const g of GROUPS) {
        const count = h("span", { class: "u" }), body = h("ul", { id: "g-" + g.id, hidden: !open.has(g.id) });
        const tick = () => { const n = g.list.filter((m) => done.has(m.id)).length; count.textContent = `${n} of ${g.list.length} done`; all.textContent = n === g.list.length ? "Untick all" : "Tick all"; all.setAttribute("aria-label", all.textContent + " in " + g.name); return n === g.list.length; };
        const head = h("button", { type: "button", class: "gh", "data-f": "h" + g.id, "aria-expanded": String(open.has(g.id)), "aria-controls": "g-" + g.id, on: { click: () => { const on = !open.has(g.id); if (on) open.add(g.id); else open.delete(g.id); head.setAttribute("aria-expanded", String(on)); body.hidden = !on; all.hidden = !on; half.open = [...open]; save("milestones.view", half); } } }, icon("chevron"), h("b", { text: g.name }), count);
        const all = btn("Tick all", () => { const ids = g.list.map((m) => m.id); if (ids.every((id) => done.has(id))) untick(ids, `Unticked ${g.name}.`); else set(ids.filter((id) => !done.has(id)), true); }, { kind: "text", data: { f: "a" + g.id } });
        all.hidden = !open.has(g.id);
        body.append(...g.list.map((m) => {
          const box = h("input", { type: "checkbox", id: "ms-" + m.id });
          box.checked = done.has(m.id);
          box.addEventListener("change", () => { if (box.checked) done.add(m.id); else done.delete(m.id); persist(); tick(); draw(); });
          return h("li", null, h("label", null, box, h("span", null, h("b", { text: m.name }), m.note ? h("span", { class: "u", text: " " + m.note }) : null, h("span", { class: "two-l" }, costText(g, m)))));
        }));
        tick();
        tiers.append(h("section", { class: "tier" }, h("h2", null, head), all, body));
      }
      tiers.scrollTop = y;
      if (was) (document.getElementById(was) ?? tiers.querySelector(`[data-f="${was}"]`))?.focus({ preventScroll: true });
    }
    function draw() {
      const list = totals(todo(), st.cost);
      sayTab(list.length);
      send.disabled = !list.some((r) => recipesMaking(r.item).length);
      if (!list.length) { out.replaceChildren(h("p", { class: "none", text: "Nothing left to deliver." })); view.imageInfo = null; return; }
      out.replaceChildren(h("p", { class: "stl" }, staleTag("Last valid rates")), table([
        { head: "Part", cell: (r) => itemLink(r.item) },
        { head: "Deliver", n: true, cell: (r) => h("b", { text: fmt(r.amount, 0) }) },
        { head: ["Make ", h("span", { class: "u", text: "/min" })], n: true, cell: (r) => fmt(r.amount / st.minutes, 2) },
      ], list, { caption: "Parts to deliver", fold: false }));
      view.imageInfo = () => ({ title: "Parts to deliver", sub: `Made over ${fmt(st.minutes)} minutes${st.cost !== 1 ? `, Space Elevator cost ${st.cost} times` : ""}`, tables: [out.querySelector("table")] });
      markStale();
    }
    const send = btn("Plan these parts", () => {
      const had = keepLast(savedPlan());
      setTargets(totals(todo(), st.cost).filter((r) => recipesMaking(r.item).length).map((r) => ({ item: r.item, rate: Math.round((r.amount / st.minutes) * 1000) / 1000 })));
      go("#/planner");
      say("Planning what’s left to deliver." + (had ? " Your last plan is kept in the Plan menu." : ""));
    }, { kind: "main" });
    const swap = toggle([{ value: "list", label: "Milestones" }, { value: "parts", label: "Parts to deliver" }], half.as, (v) => { half.as = v; save("milestones.view", half); grid.dataset.as = v; }, { label: "Show", cls: "halves" });
    const grid = h("div", { class: "msgrid", "data-as": half.as },
      h("section", { class: "mslist", "aria-label": "Milestones" }, tiers, btn("Untick everything", () => untick([...done], "Unticked everything."), { kind: "text", cls: "everything" })),
      h("section", { class: "parts", "aria-label": "Parts to deliver", id: "result", tabindex: "-1" }, out));
    view.append(h("div", { class: "answer form" },
      field("Make them over, minutes", num(st.minutes, (v) => { st.minutes = v; persist(); draw(); })),
      field("Space Elevator cost", select(ELEVATOR_COST.map((c) => ({ value: String(c), label: c === 1 ? "Standard" : `${c} times` })), String(st.cost), (v) => { st.cost = +v; persist(); drawTiers(); draw(); })),
      send, btn("Save picture", () => view.savePicture?.(), { kind: "text", cls: "save" })), swap, grid);
    drawTiers();
    draw();
  },
};
