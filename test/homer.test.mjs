// ui/homer.js on its own, the way a site runs it in the browser: handed data.json, no server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const H = require("../ui/homer.js");
const st = JSON.parse(readFileSync(new URL("./fixtures/stakes/data.json", import.meta.url), "utf8"));
const id = (short) => st.teams.find((t) => t.short === short).id;

test("homer.js: the case from data.json alone, by team id", () => {
  const h = H.homerCase(st, id("Utah"), id("Georgia"));
  assert.equal(h.season, st.season);
  assert.ok(h.basis.includes("Each result is real"));
  for (const k of ["transitive", "commonOpponents", "splits", "models", "excuses", "rebuttal"]) assert.ok(k in h, k);
  if (!h.transitive.none) for (const c of h.transitive.best) assert.ok(c.claim.startsWith("Utah beat "), c.claim);
});

test("homer.js: unknown or identical teams are an error", () => {
  assert.throws(() => H.homerCase(st, "nope", id("Utah")));
  assert.throws(() => H.homerCase(st, id("Utah"), id("Utah")));
});
