import { techniqueDifficulty } from "./legacy2-technique-dc.mjs";

/** Stable numeric formula references for native elemental activity rolls. */
export function elementalRollData(actor, ruleset) {
  const { ability, attribute: primary, value: dc } = techniqueDifficulty(actor, ruleset);
  if (ruleset.isV2()) return { primary, modifier: primary, dc };
  const modifier = Number(actor?.system?.abilities?.[ability]?.mod);
  return { primary, modifier: Number.isFinite(modifier) ? modifier : 0, dc: 10 + primary };
}
