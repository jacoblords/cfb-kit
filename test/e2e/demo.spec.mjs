// The demo page in a real browser: it renders every demo game without errors, the charts scrub
// by pointer and keyboard, both themes work, nothing overflows a phone, and axe finds no
// accessibility violations. Screenshots of each theme are kept as test artifacts.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const errors = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  // Logos come from ESPN's CDN; keep the tests offline and deterministic.
  await page.route(/espncdn\.com/, (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#888"/></svg>' }));
  await page.goto("/ui/demo.html");
});
test.afterEach(() => expect(errors, "page errors").toEqual([]));

test("renders every demo game", async ({ page }) => {
  const n = await page.evaluate(() => window.CFB_DEMO_GAMES.length);
  await expect(page.locator(".cfb-card")).toHaveCount(n);
  await expect(page.locator(".cfb-wp")).toHaveCount(await page.evaluate(() => window.CFB_DEMO_GAMES.filter((d) => window.CfbUI.chart(d.game)).length));
});

test("scrubbing a chart with the pointer shows that moment", async ({ page, isMobile }) => {
  const card = page.locator('[data-demo="2"] .cfb-card');
  const plot = card.locator(".cfb-wp-plot");
  await plot.scrollIntoViewIfNeeded();
  const box = await plot.boundingBox();
  const x = box.x + (1629 / 3600) * box.width + 0.5; // 2nd 2:51
  if (isMobile) await page.touchscreen.tap(x, box.y + box.height / 2);
  else await page.mouse.move(x, box.y + box.height / 2);
  await expect(card.locator(".cfb-wp-t")).toHaveText("2nd 2:51");
  await expect(card.locator(".cfb-wp-lab b")).toHaveText(["30%", "70%"]);
  await expect(card.locator(".cfb-wp-s")).toHaveText(["13", "14"]);
  // a mouse leaving clears it; a finger lifting leaves it up until a touch elsewhere
  if (isMobile) {
    await expect(card.locator(".cfb-wp-hl")).toBeVisible();
    await page.touchscreen.tap(5, 5);
  } else await page.mouse.move(5, 5);
  await expect(card.locator(".cfb-wp-hl")).toBeHidden();
});

test("scrubbing with the keyboard", async ({ page }) => {
  const card = page.locator('[data-demo="0"] .cfb-card');
  const plot = card.locator(".cfb-wp-plot");
  await plot.focus();
  await page.keyboard.press("Home");
  await expect(card.locator(".cfb-wp-t")).toHaveText(/^1st /);
  await page.keyboard.press("End");
  await expect(card.locator(".cfb-wp-t")).toHaveText("Final");
  await expect(plot).toHaveAttribute("aria-valuetext", /^Final: WASH 100%, ORE 0%, score 33-27$/);
  await page.keyboard.press("Escape");
  await expect(card.locator(".cfb-wp-hl")).toBeHidden();
});

for (const theme of ["light", "dark"]) {
  test(`${theme} theme: logos and colors follow it, no axe violations`, async ({ page }, info) => {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const light = page.locator('[data-demo="0"] .cfb-logo.cfb-light').first();
    const dark = page.locator('[data-demo="0"] .cfb-logo.cfb-dark').first();
    await expect(theme === "dark" ? dark : light).toBeVisible();
    await expect(theme === "dark" ? light : dark).toBeHidden();
    const bg = await page.locator(".cfb-card").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe(theme === "dark" ? "rgb(21, 26, 34)" : "rgb(255, 255, 255)");
    // the two dark teams' shading: their own colors on a light page, their lighter ones on a dark one
    const n = await page.evaluate(() => window.CFB_DEMO_GAMES.findIndex((d) => d.title.startsWith("Live, made up: two dark")));
    const fills = await page.locator(`[data-demo="${n}"] .cfb-f`).evaluateAll((els) => els.map((e) => getComputedStyle(e).fill));
    expect(fills).toEqual(theme === "dark" ? ["rgb(211, 188, 141)", "rgb(181, 166, 124)"] : ["rgb(0, 0, 0)", "rgb(0, 34, 91)"]);
    const axe = await new AxeBuilder({ page }).include(".cfb-card").analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    await info.attach(`${theme}.png`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  });
}

test("nothing overflows its card", async ({ page }) => {
  const over = await page.locator(".cfb-card").evaluateAll((cards) => cards.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.dataset.gid));
  expect(over).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
