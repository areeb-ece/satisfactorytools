/* End-to-end check in a real browser (see site.js). Opens every tool at four widths, light
 * and dark, and asserts: no script errors, no Content Security Policy violations, no request
 * leaves the site's own files, no sideways scrolling, no writing under 12 px, touch targets
 * of 44 px, and that the planner's and splitter's numbers match the unit tests. Screenshots
 * go to test-results/screenshots/. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { ROOT, TOOLS, base, browser, close, watch } from "./site.js";

const SHOTS = path.join(ROOT, "test-results", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
let failed = false;

/** Writing smaller than 12 px as it's drawn, symbols' counts included. */
const tiny = () => [...document.querySelectorAll("#view *, .top *, .foot *, dialog *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility?.({ visibilityProperty: true })).map((e) => {
  const scale = e instanceof SVGElement && e.getScreenCTM ? Math.hypot(e.getScreenCTM().a, e.getScreenCTM().b) : 1;
  return [parseFloat(getComputedStyle(e).fontSize) * scale, e];
}).filter(([px]) => px < 11.95).map(([px, e]) => `${px.toFixed(1)}px “${e.textContent.trim().slice(0, 30)}”`);
/** Controls a finger can't hit: under 44 px high, links in a sentence aside. What counts is
 *  where a press lands, so a small mark with a larger target around it is fine. */
const small = () => [...document.querySelectorAll("button, select, summary, input, a[href]")].filter((e) => e.checkVisibility?.({ visibilityProperty: true }) && !e.closest(".foot, .vh, .skip") && !e.matches("td a, th a, li a, p a, .vh")).map((e) => {
  const box = e.matches("input[type=checkbox], input[type=radio]") ? e.closest("label") ?? e : e;
  let r = box.getBoundingClientRect();
  if (!r.width || (r.height >= 43.5 && r.width >= 23.5)) return null;
  box.scrollIntoView({ block: "center" }); r = box.getBoundingClientRect();
  const x = r.x + r.width / 2, y = r.y + r.height / 2, hit = (dx, dy) => { const t = document.elementFromPoint(x + dx, y + dy); return t && box.contains(t); };
  if (hit(0, -21.5) && hit(0, 21.5) && hit(-11.5, 0) && hit(11.5, 0)) return null;
  return `${e.tagName.toLowerCase()}.${e.className} “${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}” ${Math.round(r.width)}×${Math.round(r.height)}`;
}).filter(Boolean);

try {
  for (const [w, hgt, tag, dark] of [[1360, 900, "desktop", false], [1000, 800, "tablet", false], [390, 844, "phone", false], [320, 700, "small-phone", true]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, hasTouch: w < 1240, colorScheme: dark ? "dark" : "light", acceptDownloads: true });
    const page = await ctx.newPage(), seen = await watch(page), wide = w >= 1240;
    const fresh = async (hash) => { await page.goto(base + hash); await page.reload(); await page.waitForTimeout(250); };
    await page.goto(base);
    assert.equal(await page.getAttribute("html", "data-scheme"), dark ? "dark" : "light", "follows the system");
    for (const t of TOOLS) {
      await page.goto(base + "#/" + t);
      await page.waitForTimeout(250);
      const name = t.replace(/\//g, "-");
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(sw <= iw + 1, `${name} (${tag}) scrolls sideways: ${sw} > ${iw}`);
      assert.deepEqual(await page.evaluate(tiny), [], `${name} (${tag}) has writing under 12 px`);
      if (!wide) assert.deepEqual(await page.evaluate(small), [], `${name} (${tag}) has targets under 44 px`);
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: path.join(SHOTS, `${tag}-${name}.png`), fullPage: !wide });
    }

    // The planner's default factory: one ingot line feeding three products (see lib.test.js).
    await page.evaluate(() => localStorage.clear());
    await fresh("#/planner");
    const plates = page.locator("#result [data-line]");
    await plates.first().waitFor();
    assert.equal(await plates.count(), 7, "one symbol per line");
    assert.match(await page.textContent(".totals"), /^61\s*machines\s*358\.5\s*MW$/);
    assert.ok((await page.textContent(wide ? '[data-src="OreIron"]' : ".row.src")).includes("412.5"), "412.5 iron ore/min");
    if (wide) {
      // The sheet fills the window between its edges.
      const box = await page.locator(".sheet").boundingBox();
      assert.ok(box.width > 1300 && box.height > 500, `the sheet fills the window (${box.width}×${box.height})`);
      // Pointing at a line traces what feeds it and what it feeds; the rest steps back.
      await page.hover('[data-line="Screw"]');
      const away = await page.$$eval("#result [data-line].away", (l) => l.map((x) => x.dataset.line));
      assert.deepEqual(away, ["IronPlate"], "only Iron Plate is beside the screws");
      await page.screenshot({ path: path.join(SHOTS, "desktop-planner-traced.png") });
      // The List has the same lines, in the order they're built.
      await page.mouse.move(5, 5);
      await page.getByRole("button", { name: "List", exact: true }).click();
      const heads = await page.$$eval(".tbl.list tbody th", (b) => b.map((x) => x.textContent));
      assert.equal(heads.length, 7);
      assert.equal(heads[0], "Iron Ingot");
      assert.equal(heads.at(-1), "Modular Frame");
      assert.ok((await page.textContent(".tbl.list tbody tr")).includes("98.21%"), "14 smelters at 98.21%");
      await page.getByRole("button", { name: "Sheet", exact: true }).click();
    }
    // Every line's own machines: 61 between them.
    let machines = 0;
    for (const id of await page.$$eval("#result [data-line]", (l) => l.map((x) => x.dataset.line))) {
      await page.locator(`#result [data-line="${id}"]`).click();
      await page.getByRole("button", { name: "Show machines" }).click();
      machines += await page.locator("#result .cell").count();
      await page.getByRole("button", { name: "Show all lines" }).click();
      await page.locator(".strip .x").click();
    }
    assert.equal(machines, 61, "every machine is drawn in its line");

    // "Splitter" on the iron ingot line opens its exact build, per machine.
    await page.locator('#result [data-line="IngotIron"]').click();
    await page.locator('.strip [data-act="splitters"]').click();
    await page.locator(".stages button", { hasText: "One build for all 22" }).click();
    await page.waitForTimeout(400);
    const all = await page.textContent(".splitmain");
    assert.ok(all.includes("14 Iron Ingot") && all.includes("16 Iron Rod") && all.includes("6 Iron Plate"), "every machine in and out");
    assert.match(all, /16 Iron Rod14\.5313\s*\/min each/, "each rod constructor gets its 31/880");
    assert.match(await page.textContent(".splitmain .read"), /Exact(?! )/, "exactly");
    assert.ok(await page.locator(".jn[data-j]").count() > 10, "drawn splitter by splitter");
    await page.screenshot({ path: path.join(SHOTS, `${tag}-splitters-all.png`) });

    // A saved plan from before the redesign opens as it was.
    await page.evaluate(() => localStorage.setItem("satisfactorytools.planner", JSON.stringify({ targets: [{ item: "IronPlate", rate: 60 }], inputs: [], alts: [], off: [], objective: "resources", maxClock: 1, tab: "totals", view: "lines" })));
    await fresh("#/planner");
    assert.match(await page.textContent(".totals"), /24\s*MW/, "60 plates draw 24 MW");

    // Any ratio, exactly: 1234 : 63 : 17, from a build saved before inputs existed.
    await page.evaluate(() => localStorage.setItem("satisfactorytools.splitters", JSON.stringify({ item: "IronIngot", total: 1314, outs: [{ label: "A", rate: 1234 }, { label: "B", rate: 63 }, { label: "C", rate: 17 }] })));
    await fresh("#/splitters");
    await page.locator(".jn[data-j]").first().waitFor();
    const split = await page.textContent(".splitmain");
    assert.ok(split.includes("617/657") && split.includes("7/146") && split.includes("17/1,314"), "1234:63:17 split exactly");
    assert.match(await page.textContent(".splitmain .read"), /Exact/);
    await page.screenshot({ path: path.join(SHOTS, `${tag}-splitters-1234.png`) });

    // Several inputs of different rates, shared out exactly.
    await page.evaluate(() => localStorage.setItem("satisfactorytools.splitters", JSON.stringify({ item: "IronIngot", ins: [{ label: "North", rate: 240 }, { label: "South", rate: 135 }, { label: "Train", rate: 45 }], outs: [{ label: "Plates", rate: 180 }, { label: "Rods", rate: 120 }, { label: "Screws", rate: 120 }] })));
    await fresh("#/splitters");
    await page.locator(".jn[data-j]").first().waitFor();
    assert.equal(await page.locator(".splitmain .src .rt").count(), 3, "three inputs");
    const multi = await page.textContent(".splitmain");
    assert.ok(multi.includes("3/7, ") && multi.match(/2\/7, /g).length >= 2 && /Exact/.test(multi), "three inputs balanced exactly");
    await page.screenshot({ path: path.join(SHOTS, `${tag}-splitters-inputs.png`) });

    // The build saves as a picture (PNG and SVG), drawn in the page: nothing leaves it.
    for (const fmt of ["PNG", "SVG"]) {
      await page.locator("#view .save").first().click();
      const dlg = page.locator("dialog.picture[open]");
      await dlg.waitFor();
      await dlg.getByRole("button", { name: fmt, exact: true }).click();
      const [dl] = await Promise.all([page.waitForEvent("download"), dlg.getByRole("button", { name: "Save picture" }).click()]);
      assert.ok(dl.suggestedFilename().endsWith("." + fmt.toLowerCase()), "saved as " + fmt);
      if (wide) await dl.saveAs(path.join(SHOTS, `desktop-splitters-picture.${fmt.toLowerCase()}`));
    }

    // Milestones to the planner.
    await page.goto(base + "#/milestones");
    await page.getByRole("button", { name: "Plan these parts" }).click();
    await page.locator("#result [data-line]").first().waitFor();
    assert.equal(new URL(page.url()).hash, "#/planner");

    assert.deepEqual(await seen.csp(), [], "CSP violations");
    assert.deepEqual(seen.errors, [], "script errors");
    assert.deepEqual(seen.outside, [], "requests outside the site, /design/ included");
    await ctx.close();
    console.log(`ok ${tag}`);
  }
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await close();
}
process.exit(failed ? 1 : 0);
