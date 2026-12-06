// The homer_case tool: ui/homer.js (shared with the sites, which run it in the browser) fed
// Gameday Stakes' published data.json, with the teams named however the caller likes.
import { createRequire } from "node:module";
import { stakes, findTeam } from "./data.mjs";

const H = createRequire(import.meta.url)("../ui/homer.js");
export const { resultsGraph, chains, gameLog } = H;

/** The homer's case for `team` over `opponent`, and the same case made back at them. */
export async function homerCase({ team, opponent }) {
  const st = await stakes();
  const a = findTeam(st, team), b = findTeam(st, opponent);
  if (a.id === b.id) throw new Error("Pick two different teams.");
  return H.homerCase(st, a.id, b.id);
}
