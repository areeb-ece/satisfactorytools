/* Every feature, in a real browser, at desktop and phone width (see site.js). Each check
 * drives the page the way a player would (clicks, typing, the keyboard) and looks at what
 * changed. It prints one line per check and exits 1 if any failed.
 *   npm run test:features
 *   WIDTH=desktop npm run test:features    (or WIDTH=phone: one half, so they can run side by side) */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { TOOLS, base, browser, close, watch } from "./site.js";

const results = [];
let page, tag, desktop;
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
async function check(name, fn) {
  try { await fn(); results.push([tag, "ok", name]); console.log(`ok   ${tag.padEnd(7)} ${name}`); }
  catch (e) { results.push([tag, "FAIL", name, e.message]); console.log(`FAIL ${tag.padEnd(7)} ${name}\n       ${e.message.split("\n").slice(0, 3).join(" ")}`); }
}
const wait = (ms = 350) => page.waitForTimeout(ms);
async function go(route, { fresh = false } = {}) {
  if (fresh) { await page.goto(base); await page.evaluate(() => localStorage.clear()); }
  await page.goto(base + "#/" + route);
  await page.reload();
  await wait(300);
}
const store = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem("satisfactorytools." + k)), k);
const setStore = (k, v) => page.evaluate(([k, v]) => localStorage.setItem("satisfactorytools." + k, JSON.stringify(v)), [k, v]);
const text = (sel) => page.locator(sel).first().textContent();
const says = (t) => page.locator("#message .msg", { hasText: t }).waitFor({ timeout: 3000 });
const field = (label) => page.getByLabel(label, { exact: true });
const gone = (loc, msg) => loc.waitFor({ state: "detached", timeout: 2000 }).catch(() => ok(false, msg));
const press = (name, where = page) => where.getByRole("button", { name, exact: true }).first().click();
const hash = () => page.evaluate(() => location.hash);
const line = (id) => page.locator(`#result [data-line="${id}"]`);
const lines = () => page.locator("#result [data-line]");
const focused = (sel) => page.evaluate((s) => !!document.activeElement?.matches(s), sel);
/** What's typed in a searching box, then Enter. */
const pick = async (box, name) => { await box.fill(name); await box.press("Enter"); await wait(250); };
/** The planner's form: at the edges of the sheet, or behind "Change" on a phone. */
const form = async (on = true) => { if (desktop) return; const open = await page.locator(".editor").count() > 0; if (open !== on) await press(on ? "Change" : "Done"); };
/** The plan's own actions: in the Plan menu, or at the foot of the phone's form. */
const actions = async () => { if (desktop) { if (!(await page.locator("details.menu[open]").count())) await page.locator(".answer .menu summary").click(); return page.locator(".answer .menu"); } await form(); return page.locator(".editor .more"); };
const action = async (name) => { await press(name, await actions()); await wait(250); };
const link = (o) => "planner?p=" + Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const totals = () => text(".totals");

for (const [w, h, t] of [[1360, 900, "desktop"], [390, 844, "phone"]].filter((x) => !process.env.WIDTH || process.env.WIDTH === x[2])) {
  tag = t; desktop = t === "desktop";
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !desktop, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
  page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const seen = await watch(page);

  // ── the shell ────────────────────────────────────────────────────────────
  await check("the address with no tool opens the planner, then the last tool used", async () => {
    await go("", { fresh: true });
    ok((await page.title()) === "Production planner · Satisfactory Tools", "the planner first");
    await go("sink");
    await page.goto(base); await page.reload(); await wait(200);
    ok((await page.title()) === "AWESOME Sink · Satisfactory Tools", "then the last one used");
  });
  await check("ten tools: each opens from the tabs (or Go to, on a phone) and is marked current", async () => {
    ok((await page.locator("#tabs a").count()) === 10, "10 tools");
    for (const id of ["planner", "items", "compare", "milestones", "overclock", "extract", "power", "splitters", "logistics", "sink"]) {
      if (desktop) await page.click(`#tabs a[data-id="${id}"]`);
      else { await page.click("#where"); await page.locator("dialog.goto [role=option]").nth(await page.$$eval("#tabs a", (l, id) => l.findIndex((a) => a.dataset.id === id), id)).click(); }
      await wait(150);
      ok((await hash()) === "#/" + id, "hash for " + id);
      ok((await page.locator(`#tabs a[data-id="${id}"]`).getAttribute("aria-current")) === "page", "current " + id);
      const title = await text("h1");
      ok(title && (await page.title()).startsWith(title), "title of " + id);
      if (!desktop) ok((await text("#where span")) === title, "named at the top");
    }
  });
  await check("Go to: opens with its button and Ctrl+K, takes focus, Escape and a press outside close it", async () => {
    await go("overclock");
    const b = desktop ? "#find" : "#where", dlg = page.locator("dialog.goto");
    await page.click(b);
    ok(await dlg.isVisible(), "opens");
    ok((await page.getAttribute(b, "aria-expanded")) === "true", "aria-expanded");
    ok(await focused("dialog.goto input"), "focus moves in");
    await page.keyboard.press("Escape");
    await gone(dlg, "Escape closes");
    ok(await focused(b), "focus returns to the button");
    await page.keyboard.press("Control+k");
    ok(await dlg.isVisible(), "Ctrl+K");
    await page.mouse.click(w - 10, h - 10);
    await gone(dlg, "a press outside closes");
  });
  await check("Go to: finds a tool, an item and a line of the plan", async () => {
    await go("overclock", { fresh: true });
    const to = async (name) => { await page.keyboard.press("Control+k"); await pick(page.locator("dialog.goto input"), name); };
    await to("drone");
    ok((await hash()) === "#/logistics", "a tool");
    await to("supercomputer");
    ok((await hash()) === "#/items/ComputerSuper", "an item: " + await hash());
    await to("screw");
    ok((await hash()) === "#/planner", "a line opens the planner");
    ok((await line("Screw").getAttribute("aria-pressed")) === "true" && await focused('[data-line="Screw"]'), "with that line chosen and focused");
    await page.keyboard.press("Control+k");
    await page.locator("dialog.goto input").fill("zzzz");
    ok(await page.getByText("Nothing here is called “zzzz”.").isVisible(), "says so when nothing matches");
    await page.keyboard.press("Escape");
  });
  await check("unknown route shows a tool, not a blank page", async () => {
    await go("nonsense/route");
    ok((await text("#view")).trim().length > 0 && (await text("h1")) === "Production planner", "the last tool used");
  });
  await check("light and dark: follows a saved choice, writes only the shared entry's theme", async () => {
    await page.evaluate(() => localStorage.setItem("design.settings", JSON.stringify({ theme: "synthwave", font: "mono", sky: false })));
    await page.reload(); await wait(200);
    const scheme = () => page.getAttribute("html", "data-scheme");
    ok((await scheme()) === "dark", "an old dark theme is dark");
    ok((await page.getAttribute("#scheme", "aria-checked")) === "true", "the switch says so");
    await page.click("#scheme");
    ok((await scheme()) === "light", "switches");
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem("design.settings")));
    ok(JSON.stringify(s) === JSON.stringify({ theme: "light", font: "mono", sky: false }), "other fields are left alone: " + JSON.stringify(s));
    await page.reload(); await wait(200);
    ok((await scheme()) === "light", "remembered");
    await page.evaluate(() => localStorage.removeItem("design.settings"));
  });
  await check("skip button moves focus to the result", async () => {
    await go("overclock");
    await page.keyboard.press("Tab");
    ok(await focused("#skip"), "skip is the first stop");
    await page.keyboard.press("Enter");
    ok(await focused("#result"), "the result is focused");
    ok((await hash()) === "#/overclock", "the address is left alone");
  });
  await check("visible focus on the first 20 keyboard stops", async () => {
    for (const r of ["overclock", "planner"]) {
      await go(r);
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press("Tab");
        const v = await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return e === document.body || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none"; });
        ok(v, r + ": stop " + (i + 1) + " has no visible focus");
      }
    }
  });
  await check("item links open the item, and Back comes back", async () => {
    await go("items/Computer");
    const a = page.locator("#view table a[href^='#/items/']").first();
    const target = await a.getAttribute("href");
    await a.click();
    await wait(200);
    ok((await hash()) === target, "hash " + target);
    await page.goBack(); await wait(200);
    ok((await text(".idetail h2")) === "Computer", "Back");
  });
  await check("a number out of range: inline error, results marked and unchanged, fixed again", async () => {
    await go("overclock", { fresh: true });
    const box = field("Make, /min"), rows = () => text(".octbl tbody"), before = await rows();
    for (const bad of ["-5", "abc", ""]) {
      await box.fill(bad);
      await wait(200);
      ok(await page.locator(".err", { hasText: "Type a number above 0." }).isVisible(), "error message for “" + bad + "”");
      ok((await box.getAttribute("aria-invalid")) === "true", "aria-invalid");
      ok(await page.getByText("Last valid layouts").isVisible(), "says what's shown");
      ok((await rows()) === before, "results unchanged");
    }
    await box.fill("45");
    await wait(200);
    ok((await page.locator(".err").count()) === 0 && (await page.locator("[data-stale]").count()) === 0, "error and marks gone");
    ok((await rows()) !== before, "results follow");
  });
  await check("a wrong number marks the results it feeds, and only those", async () => {
    const stale = (sel) => page.locator(sel).first().evaluate((e) => !!e.closest("[data-stale]"));
    const only = async (what, label, bad, yes, no) => { await field(label).fill(bad); await wait(300); ok((await stale(yes)) && !(await stale(no)), what); };
    await go("logistics", { fresh: true });
    await only("the train's results, not the drone's", "Freight Cars", "-1", "section:not(.second) .totals", ".second .totals");
    await field("Freight Cars").fill("3"); await wait(300);
    ok(!(await stale("section:not(.second) .totals")), "right again");
    await go("milestones", { fresh: true });
    if (!desktop) await press("Parts to deliver (53)").catch(() => page.locator('[data-v="parts"]').click());
    await only("the parts, not the checklist", "Make them over, minutes", "-1", ".parts table", ".tiers");
    await go("power", { fresh: true });
    await only("the geysers, not the generators", "Impure geysers", "-1", ".geo", ".tbl");
    await go("extract", { fresh: true });
    await field("Clock, %").fill("-1"); await wait(300);
    ok(await stale(".answer .totals"), "the miner's answer");
    await go("compare/Computer", { fresh: true });
    await page.getByLabel(/^Make/).fill("-1"); await wait(300);
    ok(await stale(".cmpt"), "the comparison");
    await go("planner", { fresh: true });
    await form();
    await field("Rotor, /min").fill("x"); await wait(300);
    ok(await page.getByText("Last valid plan").isVisible() && /61/.test(await totals()), "the planner keeps its last valid plan");
    await go("overclock", { fresh: true });
  });
  await check("number boxes show the whole number", async () => {
    await setStore("splitters", { item: "IronIngot", belt: 5, ins: [{ label: "A", rate: 1234.5 }], outs: [{ label: "B", rate: 1 }, { label: "C", rate: 217.583 }] });
    await setStore("planner", { targets: [{ item: "Water", rate: 1234.5 }, { item: "Rotor", rate: 217.583 }] });
    for (const r of ["splitters", "planner"]) {
      await go(r);
      if (r === "planner") await form();
      const room = await page.$$eval("#view input.num", (es) => es.filter((e) => e.offsetParent).map((e) => {
        const c = getComputedStyle(e), px = (k) => parseFloat(c[k]), g = document.createElement("canvas").getContext("2d"); g.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
        return [e.value, Math.round(e.clientWidth - px("paddingLeft") - px("paddingRight") - g.measureText(e.value || e.placeholder).width), e.scrollWidth > e.clientWidth];
      }));
      ok(room.length > 1 && room.every(([, left, cut]) => left >= 0 && !cut), r + ": " + JSON.stringify(room));
    }
    await go("overclock", { fresh: true });
  });
  await check("an unknown item name: inline error, then a real one works", async () => {
    const box = field("Product");
    await box.fill("Motorr");
    await box.press("Tab");
    ok(await page.locator(".err", { hasText: "Nothing is called “Motorr”." }).isVisible(), "error message");
    await pick(box, "Rotor");
    ok((await page.locator(".err").count()) === 0, "error gone");
    ok((await store("overclock")).item === "Rotor" && (await box.inputValue()) === "Rotor", "Rotor chosen");
  });
  await check("each tool keeps its inputs after a reload", async () => {
    await go("overclock");
    await field("Make, /min").fill("37");
    await page.reload(); await wait(200);
    ok((await field("Make, /min").inputValue()) === "37", "overclock target");
    ok((await store("overclock")).target === 37, "saved under satisfactorytools.overclock");
  });

  // ── production planner ───────────────────────────────────────────────────
  await check("planner: the example (3 products, 7 lines, 61 machines, 412.5 iron ore), and it says so", async () => {
    await go("planner", { fresh: true });
    await lines().first().waitFor();
    ok((await lines().count()) === 7, "7 lines");
    ok(/61\s*machines/.test(await totals()), "61 machines");
    ok((await line("IngotIron").getAttribute("aria-label")).startsWith("Iron Ingot. 14 Smelters at 98.21%. Takes 412.5 Iron Ore."), "said in words");
    ok((await text(desktop ? '[data-src="OreIron"]' : ".row.src")).includes("412.5"), "412.5 ore");
    ok(await page.getByText("Example plan").isVisible(), "called an example");
    await form();
    ok((await page.locator("[data-product]").count()) === 3, "3 products");
  });
  await check("planner: add a product (focus goes to it), remove it, and take that back", async () => {
    await press("Add product");
    await pick(page.locator("dialog.pick input"), "Cable");
    ok((await page.locator("[data-product]").count()) === 4, "4 products");
    ok(await page.evaluate(() => document.activeElement?.closest("[data-product]")?.dataset.product === "Cable"), "focus in the new one");
    ok(!(await page.getByText("Example plan").isVisible()), "no longer the example");
    await press("Remove Cable");
    ok((await page.locator("[data-product]").count()) === 3, "back to 3");
    await page.locator("#message").getByRole("button", { name: "Undo" }).click();
    ok((await page.locator("[data-product]").count()) === 4, "Undo");
    await press("Remove Cable");
  });
  await check("planner: a new rate recalculates, and keeps the chosen line", async () => {
    await form(false);
    await line("Screw").click();
    await form();
    const before = await totals();
    await field("Modular Frame, /min").fill("20");
    await wait(500);
    ok((await totals()) !== before, "totals changed");
    ok((await store("planner")).targets[0].rate === 20, "saved");
    ok((await line("Screw").getAttribute("aria-pressed")) === "true", "Screw still chosen");
    await page.locator(".strip .x").click();
  });
  await check("planner: an item that's changed in place keeps its rate", async () => {
    await page.locator('[data-product="Rotor"] .nameb').click();
    await pick(page.locator("dialog.pick input"), "Motor");
    const s = (await store("planner")).targets;
    ok(s[1].item === "Motor" && s[1].rate === 10, "Rotor became Motor, still 10: " + JSON.stringify(s));
  });
  await check("planner: what you already have (no limit, then a limit)", async () => {
    await go("planner", { fresh: true });
    await form();
    await press("Add what you have");
    await pick(page.locator("dialog.pick input"), "Iron Ingot");
    let s = await store("planner");
    ok(s.inputs.length === 1 && s.inputs[0].item === "IronIngot" && s.inputs[0].rate == null, "saved with no limit");
    ok((await line("IngotIron").count()) === 0, "nothing smelts now");
    await field("Iron Ingot, at most, /min").fill("200"); await wait(500);
    s = await store("planner");
    ok(s.inputs[0].rate === 200 && (await line("IngotIron").count()) === 1, "the rest is smelted");
    await press("Remove Iron Ingot"); await wait(300);
    ok((await store("planner")).inputs.length === 0, "removed");
  });
  await check("planner: miner and purity change the count, not the plan or its link", async () => {
    const before = JSON.stringify(await store("planner")), count = async () => (desktop ? text('[data-src="OreIron"] .sym text') : text(".row.src .sym text"));
    ok((await count()) === "2", "2 Mk.3 miners");
    await field("Iron Ore: miner").selectOption("MinerMk1");
    await field("Iron Ore: node purity").selectOption("impure"); await wait(200);
    ok((await count()) === "14", "14 Mk.1 on impure nodes");
    ok(JSON.stringify(await store("planner")) === before && (await store("sources")).OreIron.by === "MinerMk1", "saved on its own");
    await page.reload(); await wait(300);
    ok((await count()) === "14", "remembered");
  });
  await check("planner: options (use the least, clock, belts) save and recalculate", async () => {
    await go("planner", { fresh: true });
    await form();
    await field("Use the least").selectOption({ label: "machines" });
    await field("Clock up to").selectOption("1.5"); await wait(400);
    const s = await store("planner");
    ok(s.objective === "machines" && s.maxClock === 1.5, "saved");
    const n = parseInt(await totals());
    ok(n < 61, "fewer machines: " + n);
  });
  await check("planner: the recipe panel (filter, toggle, all on, standard only, close)", async () => {
    const open = () => page.locator('button[aria-haspopup="dialog"][title="Choose recipes"]').click(), dlg = page.locator("dialog.recipes"), groups = dlg.locator("fieldset");
    await open();
    ok(await dlg.isVisible(), "opens");
    ok(await dlg.getByRole("heading", { name: "In this plan" }).isVisible(), "the plan's recipes first");
    const all = await groups.count(), filter = dlg.getByLabel("Filter recipes");
    await filter.fill("screw");
    ok((await groups.count()) < all, "filter narrows");
    await filter.fill("zzzz");
    ok(await dlg.getByText("Nothing is called “zzzz”.").isVisible(), "says nothing matches");
    await filter.fill("");
    await dlg.locator("input[type=checkbox]").first().click(); await wait(300);
    const s1 = await store("planner");
    ok(s1.alts.length + s1.off.length > 0, "toggle saved");
    await press("All alternates on", dlg);
    ok((await store("planner")).alts.length > 20, "all alternates on");
    await press("Standard recipes only", dlg);
    const s2 = await store("planner");
    ok(s2.alts.length === 0 && s2.off.length === 0, "standard only");
    await page.keyboard.press("Escape");
    await gone(dlg, "Escape closes");
    await open();
    await press("Close", dlg);
    await gone(dlg, "Close closes");
  });
  await check("planner: a recipe that's off: says what can't be made, offers it, and that fixes it", async () => {
    await setStore("planner", { targets: [{ item: "IronPlate", rate: 60 }], inputs: [], alts: [], off: ["IronPlate"], objective: "resources", maxClock: 1, tab: "factory", view: "machines" });
    await page.reload(); await wait(300);
    ok((await text(".stop")).includes("Can’t be made. Nothing turned on makes Iron Plate."), "says so: " + await text(".stop"));
    await press("Turn on Iron Plate");
    await line("IronPlate").waitFor({ timeout: 3000 });
    ok((await page.locator(".stop").count()) === 0, "fixed");
  });
  await check("planner: a limit that's too low: names the shortage, raises it, or makes less", async () => {
    const low = { targets: [{ item: "ModularFrame", rate: 10 }, { item: "Rotor", rate: 10 }, { item: "IronPlateReinforced", rate: 5 }], inputs: [{ item: "OreIron", rate: 300 }] };
    await setStore("planner", low); await page.reload(); await wait(300);
    ok((await text(".stop")).includes("Iron Ore is 112.5 /min short."), "named");
    ok((await totals()).startsWith("Would take 61 machines"), "and what it would take");
    await press("Raise limit to 412.5"); await wait(200);
    ok((await page.locator(".stop").count()) === 0 && (await store("planner")).inputs[0].rate === 412.5, "raised");
    await setStore("planner", low); await page.reload(); await wait(300);
    await press("Make 72.7% instead"); await wait(200);
    const s = await store("planner");
    ok((await page.locator(".stop").count()) === 0 && s.targets[0].rate > 7.2 && s.targets[0].rate < 7.3, "made less: " + s.targets[0].rate);
    await setStore("planner", low); await page.reload(); await wait(300);
    await press("Use other recipes");
    ok((await text("dialog.recipes")).includes("These take less Iron Ore."), "recipes that take less");
    await page.keyboard.press("Escape");
  });
  await check("planner: no products: says so, and one can be added", async () => {
    await setStore("planner", { targets: [], inputs: [], alts: [], off: [], objective: "resources", maxClock: 1, tab: "factory", view: "machines" });
    await page.reload(); await wait(300);
    ok(await page.getByText(desktop ? "Nothing to make yet" : "Add a product to see what it takes.").isVisible(), "empty state");
    await form();
    await press("Add product");
    await pick(page.locator("dialog.pick input"), "Iron Plate");
    ok((await lines().count()) === 2, "a plan");
  });
  if (desktop) await check("planner: the List has every line, its totals agree, and it's remembered", async () => {
    await go("planner", { fresh: true });
    await press("List");
    const rows = page.locator(".tbl.list tbody tr");
    ok((await rows.count()) === 7, "7 lines");
    const sum = await rows.evaluateAll((l) => l.reduce((t, r) => [t[0] + Number(r.children[1].textContent), t[1] + Number(r.children[4].textContent)], [0, 0]));
    ok(sum[0] === 61 && Math.abs(sum[1] - 358.5) < 0.5, "adds up: " + sum);
    await page.reload(); await wait(300);
    ok((await rows.count()) === 7, "remembered");
    await rows.nth(1).click();
    ok((await rows.nth(1).getAttribute("class")) === "on", "choosing works here too");
    const name = await rows.nth(1).locator("th").textContent();
    await press("Sheet");
    ok((await page.locator('.plate[aria-pressed="true"]').getAttribute("aria-label")).startsWith(name + "."), "the same line is chosen on the sheet");
    await page.keyboard.press("Escape");
    ok((await page.locator('.plate[aria-pressed="true"]').count()) === 0, "Escape lets go");
  });
  await check("planner: a chosen line: what it makes, each machine, where it goes, its machines", async () => {
    await go("planner", { fresh: true });
    await line("IngotIron").click();
    const strip = await text(".strip");
    ok(strip.includes("412.5 /min") && strip.includes("Belt Mk.4") && strip.includes("56.4% to Iron Rod") && strip.includes("43.6% to Iron Plate"), "made and shared: " + strip);
    ok(strip.includes("98.2143% exactly") && strip.includes("29.464"), "each Smelter");
    await press("Show machines");
    ok((await page.locator(".cell").count()) === 14, "14 smelters");
    await page.locator(".cell").nth(2).click();
    ok((await page.locator('.cell[aria-pressed="true"]').count()) === 1, "one machine's own belts");
    await press("Show all lines");
    ok((await lines().count()) === 7, "back to the sheet");
    await press("Close Iron Ingot");
    ok((await text(".strip")).includes("170.4 MW"), "totals by building");
    ok(await focused('[data-line="IngotIron"]'), "focus back on the line");
  });
  if (desktop) await check("sheet: pointing traces what feeds a line and what it feeds", async () => {
    await page.hover('[data-line="Screw"]');
    const away = await page.$$eval(".plate.away", (l) => l.map((x) => x.dataset.line));
    ok(away.join() === "IronPlate", "only Iron Plate steps back: " + away);
    await page.mouse.move(700, 130);
    ok((await page.locator(".plate.away").count()) === 0, "and back");
  });
  await check("sheet: keep lines highlighted, six at most, clear", async () => {
    if (desktop) await line("Screw").click({ modifiers: ["Shift"] });
    else { await line("Screw").click(); await press("Keep highlighted"); await press("Close Screw"); }
    ok((await page.locator("#result .keep").count()) === 1, "kept");
    ok((await page.locator("#result .away[data-line]").count()) === 1, "the rest steps back");
    ok((await line("Screw").getAttribute("aria-label")).endsWith("Highlighted A."), "said in words");
    await press("Clear highlights");
    ok((await page.locator("#result .keep").count()) === 0 && (await page.locator("#result .away").count()) === 0, "cleared");
  });
  if (desktop) await check("sheet: a plan too wide opens in Overview; Lines, Ctrl+scroll and dragging", async () => {
    await setStore("planner", { targets: [{ item: "SpaceElevatorPart_9", rate: 1 }] });
    await page.reload(); await wait(500);
    const levels = page.locator(".levels"), on = () => levels.locator('[aria-pressed="true"]').textContent();
    ok(await levels.isVisible() && (await on()) === "Overview", "Overview");
    const pan = page.locator(".sheet .pan");
    ok(await pan.evaluate((p) => p.scrollWidth <= p.clientWidth + 1), "all of it fits");
    await press("Lines");
    ok(await pan.evaluate((p) => p.scrollWidth > p.clientWidth + 1), "full size");
    const box = await pan.boundingBox(), at = () => pan.evaluate((p) => p.scrollLeft), s0 = await at();
    await page.mouse.move(box.x + 300, box.y + box.height - 20);
    await page.mouse.down(); await page.mouse.move(box.x + 560, box.y + box.height - 20, { steps: 5 }); await page.mouse.up();
    ok((await at()) !== s0, "dragged");
    ok((await page.locator('.plate[aria-pressed="true"]').count()) === 0, "a drag chooses nothing");
    await wait(400);
    await page.keyboard.down("Control"); await page.mouse.wheel(0, 200); await page.keyboard.up("Control");
    await wait(100);
    ok((await on()) === "Overview", "Ctrl+scroll steps out");
  });
  if (!desktop) await check("sheet on a phone: runs down the page, nothing to pan", async () => {
    await setStore("planner", { targets: [{ item: "SpaceElevatorPart_9", rate: 1 }] });
    await page.reload(); await wait(500);
    const [sw, cw] = await page.locator(".vsheet").evaluate((v) => [v.scrollWidth, v.clientWidth]);
    ok(sw <= cw && (await lines().count()) > 15, "every line, one under the other");
  });
  await check("sheet: one tab stop, arrow keys move between lines, Enter chooses, Escape lets go", async () => {
    await go("planner", { fresh: true });
    const stops = page.locator("#result button[tabindex='0']");
    ok((await stops.count()) === 1, "one line in the tab order, not " + await stops.count());
    await stops.focus();
    const now = () => page.evaluate(() => document.activeElement.dataset.line), a = await now();
    await page.keyboard.press(desktop ? "ArrowRight" : "ArrowDown");
    const b = await now();
    ok(a && b && a !== b, "moved from " + a + " to " + b);
    await page.keyboard.press("Enter");
    ok((await line(b).getAttribute("aria-pressed")) === "true", "Enter chooses");
    await page.keyboard.press("Escape");
    ok((await line(b).getAttribute("aria-pressed")) === "false" && (await now()) === b, "Escape lets go and stays there");
  });
  await check("planner: copy a link, open it, a damaged link says so", async () => {
    await go("planner", { fresh: true });
    await action("Copy link");
    await says("Link copied.");
    const url = await page.evaluate(() => navigator.clipboard.readText());
    ok(url.includes("#/planner?p="), "link in the clipboard");
    await setStore("planner", { targets: [{ item: "IronPlate", rate: 1 }] });
    await page.goto(base + "#/overclock");
    await page.goto(url);
    await says("Loaded the shared plan.");
    ok((await hash()) === "#/planner", "address cleaned");
    ok((await store("planner")).targets.length === 3, "plan restored");
    await page.goto(base + "#/overclock");
    await page.goto(base + "#/planner?p=%%%");
    await says("That plan link is damaged.");
  });
  await check("planner: a link made before the redesign still opens", async () => {
    await go("overclock");
    await page.goto(base + "#/" + link({ targets: [{ item: "Motor", rate: 7.5 }], inputs: [{ item: "Water", rate: null }], alts: ["Alternate_Motor_1"], off: [], objective: "power", maxClock: 1.5, tab: "sources", view: "lines", belt: 2 }));
    await says("Loaded the shared plan.");
    const s = await store("planner");
    ok(s.targets[0].rate === 7.5 && s.objective === "power" && s.maxClock === 1.5 && s.belt === 2, "every setting: " + JSON.stringify(s));
  });
  await check("planner: a link to a broken plan leaves yours alone, and the planner still opens", async () => {
    const mine = { targets: [{ item: "Motor", rate: 7 }], objective: "power" };
    for (const bad of [{ targets: 5 }, { targets: null }, "5", "[]"]) {
      await setStore("planner", mine);
      await page.goto(base + "#/overclock");
      await page.goto(base + "#/" + link(bad));
      await says("That plan link is damaged.");
      await lines().first().waitFor({ timeout: 3000 });
      ok((await store("planner")).targets[0].item === "Motor", "yours is still there after " + JSON.stringify(bad));
    }
    // A plan saved broken by an earlier version opens too.
    for (const bad of [{ targets: [null] }, { targets: [{ item: "Motor", rate: 5 }], inputs: null, alts: null, maxClock: 0 }]) {
      await setStore("planner", bad);
      await go("planner");
      await form();
      ok(await page.getByRole("button", { name: "Add product" }).isVisible(), "opens with " + JSON.stringify(bad));
    }
  });
  await check("an address that can't be read opens a page, not a blank one", async () => {
    for (const r of ["items/%", "%E0%A4%A"]) { await go(r); ok((await text("#view")).trim().length > 0, r + " is blank"); }
  });
  await check("planner: Start over restores the example", async () => {
    await go("planner", { fresh: true });
    await form();
    await field("Rotor, /min").fill("99"); await wait(300);
    await action("Start over");
    ok((await store("planner")).targets[1].rate === 10, "rotor back to 10");
  });
  await check("planner: a plan that gets replaced can be brought back", async () => {
    const mine = { targets: [{ item: "Motor", rate: 7 }], objective: "power" };
    const BACK = "Go back to your last plan";
    const offered = async () => { const n = await (await actions()).getByRole("button", { name: BACK }).count(); if (desktop) await page.keyboard.press("Escape"); return n; };
    const rates = async () => (await store("planner")).targets.map((t) => t.item + t.rate).join();
    await go("planner", { fresh: true });
    ok((await offered()) === 0, "nothing to go back to at first");
    await go(link({ targets: [{ item: "Wire", rate: 30 }] }));
    ok((await offered()) === 0, "the starting example isn't worth keeping");
    await setStore("planner", mine);
    await go(link({ targets: [{ item: "Cable", rate: 30 }] }));
    ok((await rates()) === "Cable30", "shared plan open");
    await go(link({ targets: [{ item: "Screw", rate: 9 }] }));
    await page.reload(); await wait(300);
    await action(BACK);
    ok((await rates()) === "Motor7" && (await store("planner")).objective === "power", "two links later, mine is back");
    ok((await offered()) === 0, "the unedited shared plan isn't kept");
    await action("Start over");
    ok((await rates()).startsWith("ModularFrame10"), "started over");
    await action(BACK);
    ok((await rates()) === "Motor7", "Start over can be taken back");
    await go("milestones");
    await press("Plan these parts");
    await lines().first().waitFor();
    await action(BACK);
    ok((await rates()) === "Motor7", "and the milestone list");
  });
  await check("planner: a very large plan still opens, one symbol per line", async () => {
    await setStore("planner", { targets: [{ item: "SpaceElevatorPart_9", rate: 10 }, { item: "Rotor", rate: 10 }] });
    await go("planner");
    await lines().first().waitFor();
    const n = parseInt((await totals()).replace(/,/g, ""));
    ok(n > 600 && (await lines().count()) < 60, `${n} machines, ${await lines().count()} lines`);
  });

  // ── tools opened from the plan ───────────────────────────────────────────
  await check("open in: tools arrive filled in from a line, and your own numbers come back", async () => {
    await go("planner", { fresh: true });
    await setStore("overclock", { item: "Motor", recipe: "Motor", target: 12, sloops: 0, clock: 100 });
    await line("IronRod").click();
    await press("Overclock", page.locator(".strip")); await wait(200);
    ok((await hash()) === "#/overclock" && (await field("Product").inputValue()) === "Iron Rod" && (await field("Make, /min").inputValue()) === "232.5", "Iron Rod, 232.5");
    ok(await page.locator(".octbl .tag", { hasText: "In plan" }).isVisible(), "the plan's own layout is marked");
    await press("Back to your own: Motor, 12 /min"); await wait(200);
    ok((await field("Product").inputValue()) === "Motor" && (await field("Make, /min").inputValue()) === "12", "mine again");
    await go("planner");
    for (const [name, key, want] of [["Alternates", "compare", (s) => s.item === "IronRod" && s.rate === 232.5 && s.base === "planner"], ["Splitter", "splitters", (s) => s.item === "IronRod" && s.outs.length === 3]]) {
      if (!(await line("IronRod").getAttribute("aria-pressed")).includes("true")) await line("IronRod").click();
      await press(name, page.locator(".strip")); await wait(300);
      ok(want(await store(key)), name + ": " + JSON.stringify(await store(key)));
      await go("planner");
    }
    if (await page.locator(".strip .x").count()) await page.locator(".strip .x").click();
    for (const [name, key, want] of [["Power", "power", (s) => s.target === 358.5], ["Miner", "extract", (s) => s.resource === "OreIron" && s.target === 412.5], ["Sink", "sink", (s) => s.list.length === 3]]) {
      await press(name, page.locator(".strip")); await wait(300);
      ok(want(await store(key)), name + ": " + JSON.stringify(await store(key)));
      await go("planner");
    }
  });
  if (desktop) await check("the plan down the side of a tool fills it in, and marks the line it's on", async () => {
    await go("overclock", { fresh: true });
    await page.locator('.rail [data-key="Rotor"]').click(); await wait(200);
    ok((await field("Make, /min").inputValue()) === "10" && (await page.locator('.rail [aria-pressed="true"]').getAttribute("data-key")) === "Rotor", "Rotor, 10");
    ok(await focused('.rail [data-key="Rotor"]'), "focus stays");
  });
  await check("planner to splitter: between lines, one line's machines, every machine, exactly", async () => {
    await go("planner", { fresh: true });
    await line("IngotIron").click();
    await press("Splitter", page.locator(".strip")); await wait(400);
    const main = () => text(".splitmain");
    ok(/31\/55, 232\.5/.test(await main()) && /24\/55, 180/.test(await main()), "two lines: " + (await main()).slice(0, 300));
    await page.locator(".stages button", { hasText: "To 16 Iron Rod machines" }).click(); await wait(400);
    ok(/14\.5313\s*\/min each/.test(await main()) && /Exact/.test(await text(".splitmain .read")), "16 equal");
    await page.locator(".stages button", { hasText: "One build for all 22" }).click(); await wait(400);
    ok((await main()).includes("14 Iron Ingot") && /Exact/.test(await text(".splitmain .read")), "all 22");
  });

  // ── recipes & items, alternates, milestones ──────────────────────────────
  await check("items: search, Enter opens the first match, facts and recipes", async () => {
    await go("items", { fresh: true });
    const q = page.getByLabel("Search items");
    await q.fill("screw");
    await q.press("Enter"); await wait(200);
    ok((await hash()) === "#/items/IronScrew" || (await text(".idetail h2")).includes("Screw"), "opened the first match");
    ok((await text(".facts")).includes("Stack"), "facts");
    ok(await page.locator("h3", { hasText: "Made by" }).isVisible() && await page.locator("h3", { hasText: "Used in" }).isVisible(), "made by / used in");
    if (!desktop) await page.getByRole("link", { name: "All items" }).click();
    await q.fill("qqqq");
    ok(await page.getByText("Nothing is called “qqqq”.").isVisible(), "no match");
    await q.fill("");
  });
  await check("items: Use in planner turns the recipe on and the item's others off, with Undo", async () => {
    await go("items/IronPlate", { fresh: true });
    await press("Use in planner: Coated Iron Plate");
    await says("Now using Coated Iron Plate.");
    const s = await store("planner");
    ok(s.alts.length === 1 && s.off.includes("IronPlate"), "the plan uses it, and only it: " + JSON.stringify([s.alts, s.off]));
    await page.locator("#message").getByRole("button", { name: "Undo" }).click(); await wait(200);
    ok((await store("planner")).alts.length === 0, "Undo");
  });
  await check("alternates: every recipe compared, least marked, rate, base, Use in planner", async () => {
    await go("compare/Computer", { fresh: true });
    const rows = page.locator(".cmpt tbody tr");
    ok((await rows.count()) >= 3 && (await page.locator(".cmpt .tag", { hasText: "least" }).count()) >= 1, "rows and marks");
    const before = await text(".cmpt tbody");
    await page.getByLabel(/^Make/).fill("20"); await wait(200);
    ok((await text(".cmpt tbody")) !== before && (await store("compare")).rate === 20, "rate used");
    await field("Everything else uses").selectOption("planner");
    ok((await store("compare")).base === "planner", "base saved");
    await page.locator(".cmpt button", { hasText: "Use in planner" }).first().click();
    await says("Now using");
    ok((await page.locator(".cmpt .tag", { hasText: "In plan" }).count()) === 1, "and marked");
    await field("Product").fill("Leaves");
    await field("Product").press("Tab");
    ok(await page.getByText("No recipe makes Leaves.").isVisible() && (await store("compare")).item === "Computer", "nothing makes leaves, so they can't be picked");
  });
  await check("milestones: tick one, tick a tier, cost, minutes, untick everything and take it back", async () => {
    await go("milestones", { fresh: true });
    const parts = async () => page.locator(".parts tbody tr").count();
    const half = async (v) => { if (!desktop) await page.locator(`.halves [data-v="${v}"]`).click(); };
    const amounts = () => text(".parts tbody"), a0 = await amounts();
    await page.locator(".tier input").first().click();
    ok((await store("milestones")).done.length === 1 && (await amounts()) !== a0, "ticked");
    const tier = page.locator(".tier").nth(1);
    if ((await tier.locator(".gh").getAttribute("aria-expanded")) !== "true") await tier.locator(".gh").click();
    await tier.getByRole("button", { name: /Tick all/ }).click();
    ok((await tier.locator("input:checked").count()) === (await tier.locator("input").count()), "tier ticked");
    const a1 = await amounts();
    await field("Space Elevator cost").selectOption("2");
    ok((await store("milestones")).cost === 2 && (await amounts()) !== a1, "cost saved and used");
    const a2 = await amounts();
    await field("Make them over, minutes").fill("120"); await wait(200);
    ok((await amounts()) !== a2 && (await store("milestones")).minutes === 120, "over 120 minutes");
    await half("parts"); ok(await page.locator(".parts table").isVisible() && (await parts()) > 10, "parts"); await half("list");
    const n = (await store("milestones")).done.length;
    await press("Untick everything");
    ok((await store("milestones")).done.length === 0, "all unticked");
    await page.locator("#message").getByRole("button", { name: "Undo" }).click();
    ok((await store("milestones")).done.length === n, "Undo ticks them again");
  });
  await check("milestones: Plan these parts sends the list", async () => {
    await press("Plan these parts");
    await says("Planning what’s left to deliver.");
    await lines().first().waitFor();
    ok((await hash()) === "#/planner", "planner open");
    ok((await store("planner")).targets.length > 3, "targets sent");
  });
  await check("milestones: everything ticked says there's nothing left", async () => {
    await go("milestones", { fresh: true });
    const ids = await page.$$eval(".tier input", (b) => b.map((x) => x.id.slice(3)));
    ok(ids.length > 30, "every milestone has a box");
    await setStore("milestones", { done: ids, skip: [], cost: 1, minutes: 60 });
    await page.reload(); await wait(300);
    if (!desktop) await page.locator('.halves [data-v="parts"]').click();
    ok(await page.getByText("Nothing left to deliver.").isVisible(), "empty state");
    ok(await page.getByRole("button", { name: "Plan these parts" }).isDisabled(), "nothing to plan");
  });

  // ── machines ─────────────────────────────────────────────────────────────
  await check("overclock: layouts, the chosen clock, recipe, Somersloops, buildings that can't take them", async () => {
    await go("overclock", { fresh: true });
    ok((await page.locator(".octbl tbody tr").count()) > 3 && (await page.locator(".octbl tr.on").count()) === 1, "layouts, one chosen");
    const open = async () => { const b = page.locator(".moreB"); if (await b.isVisible()) await b.click(); };
    await open();
    await field("Somersloops in each").selectOption("1"); await wait(200);
    ok((await store("overclock")).sloops === 1, "sloops saved");
    ok((await text(".octbl thead")).includes("Somersloops"), "sloops counted");
    await pick(field("Product"), "Iron Plate");
    await open();
    const r = field("Recipe");
    ok((await r.locator("option").count()) > 1, "alternates listed");
    await r.selectOption({ index: 1 });
    ok((await store("overclock")).recipe !== "IronPlate", "recipe saved");
    await pick(field("Product"), "Packaged Water");
    ok((await field("Somersloops in each").count()) === 0, "packagers can't take sloops");
  });
  await check("overclock: one machine at a set clock, and a layout chosen from the table", async () => {
    await go("overclock", { fresh: true });
    const clock = page.locator(".big input");
    await clock.fill("150"); await wait(200);
    ok((await text(".one")).includes("Power Shards") && (await store("overclock")).clock === 150, "saved");
    ok((await page.locator('.octbl [data-n="4"]').getAttribute("aria-pressed")) === "true", "4 at 150% is that layout");
    await page.locator('.octbl [data-n="3"]').click();
    ok((await clock.inputValue()) === "200", "3 is at 200%");
    await clock.fill("300"); await wait(150);
    ok(await page.getByText("Type a number from 1 to 250.").isVisible(), "no more than 250%");
  });
  await check("miners: building, resource, purity, clock, count, target, table, well", async () => {
    await go("extract", { fresh: true });
    const total = () => text(".answer .totals"), t0 = await total();
    await field("Nodes").selectOption("pure");
    ok((await total()) !== t0, "purity changes the total");
    await field("How many").fill("3"); await wait(150);
    ok((await total()).startsWith("720/min"), "3 Mk.2 on pure nodes: " + await total());
    await field("Clock, %").fill("200"); await wait(150);
    ok((await text(".one")).includes("Power Shards2") || /Power Shards\s*2/.test(await text(".one")), "clock: " + await text(".one"));
    ok((await text(".answer .would")).startsWith("480 /min takes 1 at"), "what a target takes: " + await text(".answer .would"));
    await page.locator('[data-c="1normal"]').click(); await wait(150);
    ok((await field("Clock, %").inputValue()) === "100" && (await store("extract")).purity === "normal", "a press in the table chooses it");
    await press("Extractor");
    await field("Extractor").selectOption("OilPump"); await wait(150);
    ok((await total()).includes("m³"), "oil in m³");
    await press("Resource well");
    const w0 = await total();
    await field("Pure nodes").fill("3"); await wait(150);
    ok((await total()) !== w0 && (await store("extract")).well.pure === 3, "well output follows and is saved");
    await field("Pure nodes").fill("1.5"); await wait(150);
    ok(await page.locator(".err").isVisible(), "no half nodes");
  });
  await check("power: from a target, from fuel, clock, geothermal", async () => {
    await go("power", { fresh: true });
    const rows = page.locator(".ocmain .tbl tbody tr");
    ok((await rows.count()) > 5, "generators for the target");
    const before = await rows.first().textContent();
    await field("Target, MW").fill("3000"); await wait(150);
    ok((await rows.first().textContent()) !== before, "follows the target");
    await press("From fuel I have");
    await field("Fuel and generator").selectOption({ index: 2 });
    ok((await store("power")).use === (await field("Fuel and generator").inputValue()), "fuel saved");
    ok((await rows.count()) === 1 && /MW|GW/.test(await text(".read.big")), "power from the supply");
    await field("Clock, %").fill("250"); await wait(150);
    ok((await store("power")).clock === 250, "clock saved");
    await field("Normal geysers").fill("2"); await wait(150);
    ok((await text(".geo")).includes("400"), "two normal geysers: 400 MW");
  });
  await check("splitter: the example, add and remove rows, split equally, merge only, item, limits", async () => {
    await go("splitters", { fresh: true });
    await page.locator(".jn[data-j]").first().waitFor();
    const main = () => text(".splitmain"), ins = page.locator(".splitmain .src .rt"), outs = page.locator(".splitmain .prod .rt");
    ok((await main()).includes("12/25") && (await main()).includes("8/25") && (await main()).includes("1/5"), "12 : 8 : 5");
    await press("Add input"); await press("Add output");
    ok((await ins.count()) === 3 && (await outs.count()) === 4, "rows added");
    ok(await outs.last().evaluate((e) => e === document.activeElement), "focus in the new one");
    await page.locator(".splitmain .prod .x").last().click();
    await press("Split equally"); await wait(300);
    ok((await page.$$eval(".splitmain .prod .got", (l) => l.filter((x) => x.textContent.startsWith("1/3, ")).length)) === 3, "split equally");
    while ((await ins.count()) > 1) { await page.locator(".splitmain .src .x:visible").last().click(); await wait(50); }
    ok((await page.locator(".splitmain .src .x:visible").count()) === 0, "the last input can't be removed");
    while ((await outs.count()) > 1) { await page.locator(".splitmain .prod .x:visible").last().click(); await wait(50); }
    await wait(300);
    ok(await page.getByText("Nothing to split or merge yet").isVisible(), "empty state");
    await press("Add input"); await wait(300);
    ok(/0\s*splitters\s*1\s*merger/.test(await text(".splitmain .read")), "merge only: " + await text(".splitmain .read"));
    await pick(field("Item"), "Water");
    ok((await store("splitters")).item === "Water" && (await text(".splitmain .read")).includes("pipe junction"), "pipes");
    await press("Limits");
    ok((await text("dialog.limits")).includes("Belt Mk.1"), "what belts and pipes carry");
    await page.keyboard.press("Escape");
  });
  await check("splitter: 1234:63:17 exactly, as steps too", async () => {
    await setStore("splitters", { item: "IronIngot", total: 1314, outs: [{ label: "A", rate: 1234 }, { label: "B", rate: 63 }, { label: "C", rate: 17 }] });
    await page.reload();
    await page.locator(".jn[data-j]").first().waitFor();
    const v = await text(".splitmain");
    ok(v.includes("617/657") && v.includes("7/146") && v.includes("17/1,314") && /Exact/.test(v), "1234:63:17");
    ok((await page.locator(".steps li").count()) === (await page.locator(".jn[data-j]").count()), "a step for each");
    await page.locator(".jn[data-j]").first().click();
    ok((await page.locator(".steps li.on").count()) === 1, "choosing one marks its step");
  });
  await check("splitter: the fastest belt you can build limits every belt", async () => {
    // 1314/min doesn't fit one Mk.6 belt (1200), so it comes in on two; on Mk.3 (270), on five.
    ok((await text(".splitmain")).includes("On 2 belts"), "over Mk.6: two belts");
    await field("Belts up to").selectOption("2"); await wait(400);
    const v = await text(".splitmain");
    ok((await store("splitters")).belt === 2, "belt saved");
    ok(v.includes("On 5 belts") && /Exact/.test(v), "on Mk.3: five belts, still exact");
    const busy = await text(".busy");
    ok(parseFloat(busy.match(/[\d.,]+/)[0]) <= 270 + 1e-9 && busy.includes("Belt Mk.3"), "no belt over 270: " + busy);
    const rates = await page.$$eval(".joints svg text", (t) => t.map((x) => parseFloat(x.textContent.replace(/,/g, ""))).filter(isFinite));
    ok(rates.length > 5 && rates.every((x) => x <= 270 + 1e-9), "as drawn too: " + Math.max(...rates));
  });
  await check("planner: the fastest belt you can build limits belts and splitter builds", async () => {
    await go("planner", { fresh: true });
    await form();
    await field("Belts up to").selectOption("2"); await wait(300);
    ok((await store("planner")).belt === 2, "belt saved");
    await form(false);
    ok((await line("IngotIron").textContent()).includes("needs 2 belts"), "412.5 a minute needs two Mk.3 belts");
    await line("IngotIron").click();
    ok((await text(".strip")).includes("2 × Mk.3"), "said in words");
    await press("Splitter", page.locator(".strip")); await wait(400);
    ok((await store("splitters")).belt === 2 && parseFloat((await text(".busy")).match(/[\d.,]+/)[0]) <= 270, "the split keeps to Mk.3");
  });

  // ── saved pictures ───────────────────────────────────────────────────────
  const savePicture = async (picks = []) => {
    if ((await hash()) === "#/planner") await action("Save picture"); else await page.locator("#view .save").first().click();
    const dlg = page.locator("dialog.picture[open]");
    await dlg.locator("canvas").waitFor();
    for (const p of picks) await dlg.locator("button, label", { hasText: new RegExp("^" + p + "$") }).first().click();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), dlg.getByRole("button", { name: "Save picture" }).click()]);
    const file = await dl.path();
    await says("Saved ");
    return { name: dl.suggestedFilename(), size: fs.statSync(file).size, body: fs.readFileSync(file) };
  };
  await check("save picture: every tool saves a PNG", async () => {
    await go("planner", { fresh: true });
    for (const r of TOOLS) {
      await go(r);
      const f = await savePicture(["2×"]);
      ok(f.name.endsWith(".png") && f.body.subarray(0, 8).toString("latin1").includes("PNG") && f.size > 5000, `${r}: ${f.name} (${f.size} bytes)`);
    }
  });
  await check("save picture: SVG with its font, highlighted lines, a line's machines, only the List", async () => {
    await go("splitters");
    let f = await savePicture(["SVG", "Light"]);
    const svg = f.body.toString();
    ok(f.name.endsWith(".svg") && svg.startsWith("<svg") && svg.includes("@font-face") && svg.includes("Splitter 1"), "SVG, font and build steps");
    ok(!/https?:\/\/(?!www\.w3\.org)/.test(svg), "nothing in it is loaded from anywhere");
    // Opened in a tab of its own, as a person would: parsed inside the page, it would be under the page's policy.
    const tab = await ctx.newPage(), file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "picture-")), f.name);
    fs.writeFileSync(file, f.body);
    await tab.goto(pathToFileURL(file).href);
    const own = await tab.evaluate(async () => { await document.fonts.ready; return { root: document.documentElement.localName, broken: !!document.querySelector("parsererror"), text: document.querySelectorAll("text").length, font: [...document.fonts].map((x) => x.status).join() }; });
    await tab.close();
    ok(own.root === "svg" && !own.broken && own.text > 10 && own.font === "loaded", `opens on its own, in its own font: ${JSON.stringify(own)}`);
    await go("planner");
    f = await savePicture(["SVG", "Whole plan"]);
    ok(f.body.toString().includes("61 machines") && f.body.toString().includes("Constructor"), "the plan, its totals and List");
    await line("IronPlate").click();
    await press("Keep highlighted");
    f = await savePicture();
    ok(f.name.includes("-kept-"), "highlighted lines are the default once one is kept: " + f.name);
    await form(false);
    await press("Clear highlights");
    await press("Show machines");
    f = await savePicture();
    ok(f.name.includes("-machines-"), "with a line's machines open, they are: " + f.name);
    f = await savePicture(["Only the List"]);
    ok(f.name.includes("-list-"), "only the List: " + f.name);
  });

  // ── logistics ────────────────────────────────────────────────────────────
  await check("trains: cars, stations, driving time, target, fluid cargo", async () => {
    await go("logistics", { fresh: true });
    const train = page.locator("section", { has: page.locator("h2", { hasText: /^Train$/ }) }).last(), read = () => train.locator(".read").textContent(), s0 = await read();
    await field("Freight Cars").fill("8"); await wait(150);
    ok((await read()) !== s0, "cars change it");
    await field("Stations").fill("3");
    await field("Driving, s a round trip").fill("240");
    await page.getByLabel(/^Target/).fill("4000"); await wait(150);
    ok((await read()).includes("4,000 /min takes"), "target: " + await read());
    await pick(train.getByLabel("Cargo"), "Water");
    ok((await train.locator(".facts").textContent()).includes("m³"), "fluid in m³");
    const s = await store("logistics");
    ok(s.cars === 8 && s.stops === 3 && s.travel === 240 && s.item === "Water", "saved");
  });
  await check("drones: distance, take-off time, batteries typed or estimated", async () => {
    const read = () => text(".second .read");
    await field("Distance, km").fill("5"); await wait(150);
    const est = await read();
    ok(await page.locator(".est", { hasText: "by distance" }).isVisible(), "says it's an estimate");
    await field("Batteries a trip").fill("20"); await wait(150);
    ok((await read()) !== est, "typed batteries");
    await field("Batteries a trip").fill(""); await wait(150);
    ok((await read()) === est, "empty goes back to the estimate");
    await field("Take-off and landing, s").fill("80");
    ok((await store("logistics")).overhead === 80, "saved");
  });
  await check("sink: points, coupons, next prints, items that score nothing, search by points", async () => {
    await go("sink", { fresh: true });
    const read = () => text(".answer .read"), p0 = await read();
    await field("Computer, /min").fill("10"); await wait(150);
    ok((await read()) !== p0, "points follow the rate");
    await field("Coupons printed so far").fill("5"); await wait(150);
    ok((await page.locator("#result .tbl tbody th").first().textContent()) === "6", "schedule from coupon 6");
    const last = () => page.locator("#result .tbl tbody tr").last().textContent(), before = await last();
    await field("Points towards the next").fill("1000"); await wait(150);
    ok((await last()) !== before, "points so far bring it nearer");
    ok((await store("sink")).progress === 1000, "and are saved");
    await press("Add item");
    await page.locator("dialog.pick input").fill("Water");
    ok((await page.locator("dialog.pick [role=option]", { hasText: /^Water$/ }).count()) === 0, "a fluid can't go in");
    await pick(page.locator("dialog.pick input"), "Cable");
    ok((await store("sink")).list.length === 3, "Cable added");
    await setStore("sink", { list: [{ item: "Water", rate: 5 }], printed: 0, progress: 0 });
    await page.reload(); await wait(300);
    ok(await page.getByText("no points, package it first").isVisible(), "a fluid saved before says why it scores nothing");
    const rows = page.locator(".one .tbl tbody tr"), r0 = await rows.count();
    await page.getByLabel("Search by points").fill("computer");
    const r1 = await rows.count();
    ok(r0 === 25 && r1 > 0 && r1 < r0, `search ${r0} to ${r1}`);
  });
  await check("a big plan: the recipe panel, the List, the sheet and the key all fit, rates stand apart", async () => {
    await go("planner", { fresh: true });
    await setStore("planner", { targets: [{ item: "SpaceElevatorPart_9", rate: 1 }] });
    await go("planner");
    const fits = (sel) => page.$eval(sel, (e) => e.scrollWidth <= e.clientWidth + 1);
    await form();
    await press("Standard recipes");
    ok(await fits("dialog .recs"), "recipes only scroll down");
    await page.keyboard.press("Escape");
    await form(false);
    if (!desktop) {
      const r = await page.$$eval("#result svg text[text-anchor=end]", (l) => l.map((x) => +x.getAttribute("y")).sort((a, b) => a - b));
      ok(r.length > 30 && r.every((y, i) => !i || y - r[i - 1] >= 12), "a rate never touches the next");
      return;
    }
    for (const [vw, vh] of [[1360, 900], [1240, 800]]) {
      await page.setViewportSize({ width: vw, height: vh }); await wait();
      ok(await page.$eval(".pan", (p) => p.scrollWidth <= p.clientWidth + 1 && p.scrollHeight <= p.clientHeight + 1), `Overview shows all of it at ${vw}`);
      await page.click(".key summary"); await wait(200);
      const clear = await page.evaluate(() => { const k = document.querySelector(".key").getBoundingClientRect(), hit = (e) => { const r = e.getBoundingClientRect(); return r.right > k.left && r.left < k.right && r.bottom > k.top && r.top < k.bottom; }; return ![...document.querySelectorAll(".plate, .levels")].some(hit); });
      ok(clear, `the open key covers nothing at ${vw}`);
      await page.click(".key summary");
      await press("List"); await wait(150);
      ok(await fits(".listat"), `the List fits at ${vw}`);
      await press("Sheet");
    }
    await page.setViewportSize({ width: w, height: h }); await wait();
    await press("Lines"); await wait(150);
    ok(await page.evaluate(() => { const p = document.querySelector(".pan").getBoundingClientRect(), r = document.querySelector('[data-line="SpaceElevatorPart_9"]').getBoundingClientRect(); return r.top >= p.top && r.bottom <= p.bottom && r.right <= p.right; }), "Lines opens at the product");
  });
  await check("focus isn't lost: after Save picture from a menu, and after a fix in the red bar", async () => {
    await setStore("planner", { targets: [{ item: "ModularFrame", rate: 10 }], inputs: [{ item: "OreIron", rate: 200 }] });
    await go("planner");
    const lost = () => page.evaluate(() => document.activeElement === document.body);
    await action("Save picture");
    await page.keyboard.press("Escape"); await wait(150);
    ok(!(await lost()), "after Save picture");
    await form(false);
    await page.locator(".fix .btn", { hasText: /^Make .* instead$/ }).click(); await wait(200);
    ok(!(await lost()), "after Make less");
  });
  await check("a clock from the plan has the game's four decimals, and the picture has every count", async () => {
    await go("planner", { fresh: true });
    await line("Screw").click();
    await press("Overclock"); await wait(200);
    ok((await page.locator(".one .big input").inputValue()) === "94.2308", "the clock box: " + await page.locator(".one .big input").inputValue());
    ok((await page.locator('.octbl tr.on [data-n="13"]').count()) === 1, "the plan's 13 are the chosen ones");
    const svg = (await savePicture(["SVG"])).body.toString();
    for (const n of await page.$$eval(".octbl [data-n]", (l) => l.map((x) => x.dataset.n))) ok(svg.includes(`>${n}</text>`), n + " machines in the picture");
  });
  await check("forced colours: what's chosen still stands out", async () => {
    await page.emulateMedia({ forcedColors: "active" });
    await go("overclock", { fresh: true });
    const look = (sel) => page.$eval(sel, (e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.color]; });
    const [[bg, ink], [off]] = [await look(".octbl tr.on"), await look(".octbl tbody tr:not(.on)")];
    ok(bg !== off && bg !== ink, `chosen row ${bg} on ${off}, text ${ink}`);
    await go("extract");
    ok((await look('.pickc[aria-pressed="true"]'))[0] !== (await look('.pickc[aria-pressed="false"]'))[0], "the chosen cell");
    await page.emulateMedia({ forcedColors: "none" });
  });
  await check("no sideways scrolling on any tool", async () => {
    for (const r of TOOLS) {
      await go(r);
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      ok(sw <= iw + 1, `${r} scrolls sideways (${sw} > ${iw})`);
      if (desktop) continue;
      for (const vw of [360, 700, 701, 720]) {
        await page.setViewportSize({ width: vw, height: h }); await wait(80);
        ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${r} scrolls sideways at ${vw}`);
      }
      await page.setViewportSize({ width: w, height: h });
    }
  });
  await check("no script errors, policy violations or outside requests", async () => { const csp = await seen.csp(); ok(!seen.errors.length && !seen.outside.length && !csp.length, [...seen.errors, ...seen.outside, ...csp].join(" | ")); });
  await ctx.close();
}

await close();
const failed = results.filter((r) => r[1] === "FAIL");
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
