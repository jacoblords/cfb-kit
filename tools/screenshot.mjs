#!/usr/bin/env node
// Refreshes ui/demo.png, the README's picture of the demo page: `npm run demo:screenshot`.
import { chromium } from "@playwright/test";
import { serve } from "./serve.mjs";

const server = await serve(8792);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2, colorScheme: "light", timezoneId: "America/Denver", locale: "en-US" });
  await page.goto("http://127.0.0.1:8792/ui/demo.html");
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await page.waitForLoadState("networkidle");
  // the live game, scrubbed to the middle of the second quarter
  const plot = page.locator('[data-demo="2"] .cfb-wp-plot');
  const box = await plot.boundingBox();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height / 2);
  await page.locator("main").screenshot({ path: new URL("../ui/demo.png", import.meta.url).pathname, clip: undefined });
} finally {
  await browser.close();
  server.close();
}
