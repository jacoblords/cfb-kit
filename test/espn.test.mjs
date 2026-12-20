// mcp/espn.mjs's game time, without the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { playTimes } from "../mcp/espn.mjs";

const play = (id, period, clock = "0:00") => ({ id, period: { number: period }, clock: { displayValue: clock } });

test("playTimes: the clock in regulation; each overtime's plays spread across its two minutes in order", () => {
  const plays = [play("q4", 4, "0:30"), ...[0, 1, 2].map((k) => play(`a${k}`, 5)), ...[0, 1, 2].map((k) => play(`b${k}`, 6)), play("c0", 7)];
  const t = playTimes(plays);
  assert.equal(t.get("q4"), 3570);
  assert.deepEqual([0, 1, 2].map((k) => t.get(`a${k}`)), [3630, 3660, 3690]);
  assert.deepEqual([0, 1, 2].map((k) => t.get(`b${k}`)), [3750, 3780, 3810]);
  assert.equal(t.get("c0"), 3900, "a third overtime's lone play in the middle of its slot");
});
