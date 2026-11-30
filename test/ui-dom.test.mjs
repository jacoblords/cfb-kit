// cfb-ui's chart scrubbing in a DOM (happy-dom): pointer, keyboard, focus, redraws, detach.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Window } from "happy-dom";

const require = createRequire(import.meta.url);
const UI = require("../ui/cfb-ui.js");
const DEMO = require("../ui/demo-games.js");
const liveGame = () => structuredClone(DEMO.find((d) => d.title.startsWith("Live, fourth")).game);
const finalGame = () => structuredClone(DEMO.find((d) => d.title.startsWith("Final, an upset")).game);

let win, doc, detach;
beforeEach(() => {
  win = new Window({ url: "http://localhost/" });
  doc = win.document;
  detach = UI.attach(doc);
});
afterEach(async () => {
  detach();
  await win.happyDOM.close();
});

function draw(game) {
  doc.body.innerHTML = UI.card(game);
  const plot = doc.querySelector(".cfb-wp-plot");
  // happy-dom doesn't lay out: give the plot a 300px box at x = 100
  plot.getBoundingClientRect = () => ({ left: 100, top: 0, width: 300, height: 64, right: 400, bottom: 64 });
  return plot;
}
const labels = () => [...doc.querySelectorAll(".cfb-wp-lab")].map((l) => [l.querySelector(".cfb-wp-s").textContent, l.querySelector("b").textContent]);
const pointer = (el, type, x) => el.dispatchEvent(new win.PointerEvent(type, { bubbles: true, clientX: x }));
const key = (el, k) => { const e = new win.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e; };

test("pointer: the moment under it, with clock, odds and score; leaving resets", () => {
  const g = liveGame(), plot = draw(g);
  const now = labels();
  assert.deepEqual(now.map((l) => l[0]), ["", ""], "no score shown until scrubbing");
  // 2nd 2:51 (t = 1629) is 1629/3600 of the way across
  pointer(plot, "pointermove", 100 + (1629 / 3600) * 300 + 0.01);
  assert.equal(plot.querySelector(".cfb-wp-t").textContent, "2nd 2:51");
  assert.deepEqual(labels(), [["13", "30%"], ["14", "70%"]]);
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, false);
  assert.match(plot.getAttribute("aria-valuetext"), /^2nd 2:51: BAY 30%, HOU 70%, score 13-14$/);
  plot.dispatchEvent(new win.PointerEvent("pointerout", { bubbles: true, relatedTarget: doc.body }));
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, true);
  assert.deepEqual(labels(), now);
});

test("pointer: past the last play of a live game shows nothing yet", () => {
  const plot = draw(liveGame());
  pointer(plot, "pointermove", 100 + 0.99 * 300);
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, true);
});

test("pointerdown works the same (a tap on a phone)", () => {
  const plot = draw(finalGame());
  pointer(plot, "pointerdown", 100);
  assert.match(plot.querySelector(".cfb-wp-t").textContent, /^1st /);
});

test("keyboard: arrows step plays, Home/End jump, Escape resets; Final at the end", () => {
  const plot = draw(finalGame());
  const n = JSON.parse(plot.getAttribute("data-cfb-wp")).pts.length;
  assert.equal(key(plot, "Home").defaultPrevented, true);
  assert.equal(plot.getAttribute("aria-valuenow"), "0");
  key(plot, "ArrowRight"); key(plot, "ArrowRight");
  assert.equal(plot.getAttribute("aria-valuenow"), "2");
  key(plot, "PageUp");
  assert.equal(plot.getAttribute("aria-valuenow"), "12");
  key(plot, "ArrowLeft");
  assert.equal(plot.getAttribute("aria-valuenow"), "11");
  key(plot, "End");
  assert.equal(plot.getAttribute("aria-valuenow"), String(n - 1));
  assert.equal(plot.querySelector(".cfb-wp-t").textContent, "Final");
  assert.deepEqual(labels(), [["33", "100%"], ["27", "0%"]]);
  key(plot, "ArrowRight");
  assert.equal(plot.getAttribute("aria-valuenow"), String(n - 1), "stops at the end");
  key(plot, "Escape");
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, true);
  assert.equal(key(plot, "a").defaultPrevented, false, "other keys pass through");
});

test("leaving the chart by keyboard resets it", () => {
  const plot = draw(finalGame());
  key(plot, "Home");
  plot.dispatchEvent(new win.FocusEvent("focusout", { bubbles: true }));
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, true);
});

test("charts drawn after attach() work too (delegation), and attach() is idempotent", () => {
  assert.equal(UI.attach(doc), detach);
  draw(finalGame());
  const plot = draw(liveGame()); // a redraw replaces the chart
  pointer(plot, "pointermove", 100 + 150);
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, false);
});

test("detach() stops listening", () => {
  detach();
  const plot = draw(liveGame());
  pointer(plot, "pointermove", 100 + 150);
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, true);
  detach = UI.attach(doc);
});

test("a broken data attribute is ignored, not thrown", () => {
  const plot = draw(liveGame());
  plot.setAttribute("data-cfb-wp", "{not json");
  assert.doesNotThrow(() => pointer(plot, "pointermove", 200));
});

test("touch: the moment stays up after the finger lifts, until a touch elsewhere", () => {
  const plot = draw(liveGame());
  const touch = (el, type, x) => el.dispatchEvent(new win.PointerEvent(type, { bubbles: true, clientX: x, pointerType: "touch", relatedTarget: doc.body }));
  touch(plot, "pointerdown", 100 + 150);
  touch(plot, "pointerout", 100 + 150);
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, false, "still shown after lifting");
  touch(doc.body, "pointerdown", 0);
  assert.equal(plot.querySelector(".cfb-wp-hl").hidden, true, "a touch elsewhere clears it");
});

test("a chart with the home team on top reads out top to bottom", () => {
  doc.body.innerHTML = UI.chart(liveGame(), { top: "home" });
  const plot = doc.querySelector(".cfb-wp-plot");
  plot.getBoundingClientRect = () => ({ left: 100, top: 0, width: 300, height: 64, right: 400, bottom: 64 });
  pointer(plot, "pointermove", 100 + (1629 / 3600) * 300 + 0.01);
  assert.deepEqual(labels(), [["14", "70%"], ["13", "30%"]]);
});

test("tickers: a line too long for its width scrolls (two copies, the second hidden); one that fits doesn't", () => {
  doc.body.innerHTML = UI.line("Title odds", "<span>long</span>") + UI.line("Rank", "<span>short</span>");
  const [long, short] = doc.querySelectorAll(".cfb-mv-track");
  for (const [t, w, sw] of [[long, 200, 500], [short, 200, 100]]) {
    Object.defineProperty(t, "clientWidth", { value: w });
    Object.defineProperty(t.querySelector(".cfb-mv-run"), "scrollWidth", { value: sw });
  }
  UI.tickers(doc);
  assert.equal(long.classList.contains("cfb-tick"), true);
  assert.equal(long.querySelectorAll(".cfb-mv-run").length, 2);
  assert.equal(long.querySelectorAll(".cfb-mv-run")[1].getAttribute("aria-hidden"), "true");
  assert.equal(short.classList.contains("cfb-tick"), false);
  UI.tickers(doc);
  assert.equal(long.querySelectorAll(".cfb-mv-run").length, 2, "running it again doesn't add copies");
});
