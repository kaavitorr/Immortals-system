/** Base 2.0 difficulty from the prepared principal and Constitution scores. */
export function techniqueDifficulty(actor, ruleset, { primaryScore } = {}) {
  const ability = actor?.type === "npc" ? ruleset.npcPrincipal(actor) : ruleset.atributoPrincipal(actor);
  const score = key => {
    const value = Number(actor?.system?.abilities?.[key]?.value);
    return Number.isFinite(value) ? value : 0;
  };
  const attribute = Number.isFinite(primaryScore) ? primaryScore : score(ability);
  const constitution = score("con");
  return { ability, attribute, constitution, value: 10 + (attribute + constitution) / 2 };
}
