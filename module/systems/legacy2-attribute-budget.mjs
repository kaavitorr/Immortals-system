/** Initial total shared by character creation, sheets and NPC taxonomy allocation. */
export const INITIAL_ATTRIBUTE_POINTS = 16;

export function declaredOriginAttributePoints(item) {
  const points = Number(item?.getFlag?.("Immortals-system", "atributosAdicionais")
    ?? item?.flags?.["Immortals-system"]?.atributosAdicionais ?? 0);
  return Number.isFinite(points) ? points : 0;
}

const sum = values => Object.values(values ?? {}).reduce((total, value) => total + (Number(value) || 0), 0);

/** Native ability increases can describe the same allowance as the origin's flag. */
export function originAttributeBudget(item, { pendingLevel } = {}) {
  const declared = declaredOriginAttributePoints(item);
  let native = 0;
  for (const advancement of Object.values(item?.system?.advancement ?? {})) {
    if (advancement.type !== "AbilityScoreImprovement") continue;
    if (pendingLevel === undefined) native += sum(advancement.value?.assignments);
    else if (Number(advancement.level ?? 0) <= pendingLevel)
      native += (Number(advancement.configuration?.points) || 0) + sum(advancement.configuration?.fixed);
  }
  if (pendingLevel !== undefined) return declared - Math.min(Math.max(0, declared), Math.max(0, native));
  return declared < 0 ? declared + native : Math.max(declared, native);
}
