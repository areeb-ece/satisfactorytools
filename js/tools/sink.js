// AWESOME Sink: points a minute, when the next coupons print, and what's worth most.
import { h, load, save, num, itemLink, table, field, btn, closeBtn, pickItem, say, staleTag, markStale } from "../ui.js";
import { items, itemName, fmt } from "../lib/game.js";
import { pointsPerMinute, schedule, couponsPerHour, ranking } from "../lib/sink.js";
import { TOOL_DEFAULTS } from "../open.js";
import { linesRail, planItems, backs, savePic, layout3 } from "../shape.js";

const KEY = "sink";
const time = (m) => (!isFinite(m) ? "never" : m < 1 ? fmt(m * 60, 0) + " s" : m < 120 ? fmt(m, 1) + " min" : fmt(m / 60, 1) + " h");
const big = (n, unit, dp = 2) => h("span", null, h("b", { text: fmt(n, dp) }), h("span", { class: "u", text: unit }));

export default {
  id: "sink", tab: "Sink", title: "AWESOME Sink",
  mount(view) {
    const st = load(KEY, TOOL_DEFAULTS[KEY]);
    st.list = st.list.filter((x) => items[x.item]);
    const persist = () => save(KEY, st), read = h("div", { class: "read" }), rows = h("ul", { class: "sinkrows" }), next = h("div", { "data-results": "" }), rank = h("div");
    const back = backs(KEY, (o) => o.list.slice(0, 2).map((x) => itemName(x.item)).join(", ") + (o.list.length > 2 ? ` and ${o.list.length - 2} more` : ""));
    const edit = () => { persist(); back.edited(); run(); };
    const add = () => pickItem("Add what goes in", (item) => { let x = st.list.find((l) => l.item === item); if (!x) { x = { item, rate: 5 }; st.list.push(x); } edit(); draw(); rows.querySelectorAll("input")[st.list.indexOf(x)]?.select(); rows.querySelectorAll("input")[st.list.indexOf(x)]?.focus(); }, { kind: "sink", lead: planItems(), leadName: "In your plan" });
    function draw() {
      rows.replaceChildren(...st.list.map((x, i) => {
        const pts = h("span", { class: "pts" }), li = h("li", { class: "errbox" }, h("span", { class: "nameb", text: itemName(x.item) }), num(x.rate, (v) => { x.rate = v; edit(); }, { label: itemName(x.item) + ", /min" }), pts,
          closeBtn("Remove " + itemName(x.item), () => { st.list = st.list.filter((l) => l !== x); edit(); draw(); (rows.querySelectorAll("input")[Math.min(i, st.list.length - 1)] ?? view.querySelector(".add")).focus(); say(itemName(x.item) + " removed.", { label: "Undo", run: () => { st.list.splice(i, 0, x); edit(); draw(); } }); }));
        li.show = () => { const p = pointsPerMinute([x]).rows[0].points; pts.textContent = p ? "" : items[x.item].liquid ? "no points, package it first" : "no points"; pts.className = p ? "pts" : "pts w-tag"; };
        li.show();
        return li;
      }));
    }
    function run() {
      const p = pointsPerMinute(st.list.filter((x) => x.rate > 0)), up = schedule(p.total, st.printed, st.progress, 6);
      read.replaceChildren(staleTag("Last valid answer"), h("span", { class: "totals" }, big(p.total, "points /min", 0), big(couponsPerHour(p.total, st.printed), "coupons an hour")), h("span", { class: "would" }, p.total ? ["Next coupon in ", h("span", { class: "n", text: time(up[0].minutes) })] : ""));
      next.replaceChildren(table([
        { head: "Coupon", cell: (r) => fmt(r.n, 0) }, { head: "Points", n: true, cell: (r) => fmt(r.cost, 0) }, { head: "Prints in", n: true, cell: (r) => h("b", { text: time(r.minutes) }) },
      ], up, { caption: "Next coupons", fold: false }));
      view.imageInfo = () => ({ title: `${fmt(p.total, 0)} points /min`, sub: st.list.filter((x) => x.rate > 0).map((x) => `${fmt(x.rate)} ${itemName(x.item)}`).join(", ") + " /min", tables: [next.querySelector("table")], names: ["Next coupons"] });
      markStale();
    }
    const q = h("input", { type: "text", placeholder: "Search items", "aria-label": "Search by points", autocomplete: "off", spellcheck: "false" });
    const drawRank = () => {
      const t = q.value.trim().toLowerCase(), hit = ranking().filter((r) => itemName(r.item).toLowerCase().includes(t)).slice(0, t ? 200 : 25);
      rank.replaceChildren(hit.length ? table([{ head: "Item", cell: (r) => itemLink(r.item) }, { head: "Points each", n: true, cell: (r) => h("b", { text: fmt(r.points, 0) }) }], hit, { caption: "Most points", fold: false }) : h("p", { class: "none", text: `Nothing that can be sunk is called “${q.value.trim()}”.` }));
    };
    q.addEventListener("input", drawRank);
    view.append(h("div", { class: "answer", "data-results": "" }, read), layout3(linesRail(KEY, { filter: (L) => items[L.recipe.out[0][0]].sink && !items[L.recipe.out[0][0]].liquid, on: (L) => st.list.length === 1 && st.list[0].item === L.recipe.out[0][0] && Math.abs(L.out[0][1] - st.list[0].rate) < 1e-5 }),
      [h("h2", null, "Goes in ", h("span", { class: "u", text: "/min" })), rows, btn("Add item", add, { kind: "add" }), back,
        h("div", { class: "form" }, field("Coupons printed so far", num(st.printed, (v) => { st.printed = v; persist(); run(); }, { zero: true, int: true })), field("Points towards the next", num(st.progress, (v) => { st.progress = v; persist(); run(); }, { zero: true }))), next, savePic(view)],
      [h("h2", { text: "Most points" }), q, rank]));
    draw();
    run();
    drawRank();
  },
};
