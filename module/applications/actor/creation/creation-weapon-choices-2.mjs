import Ruleset from "../../../systems/ruleset.mjs";
import { WEAPON_GROUPS } from "../../../systems/legacy2-proficiencies.mjs";

const asRankItem = item => typeof item.getFlag === "function" ? item
  : { ...item, getFlag: (scope, key) => item.flags?.[scope]?.[key] };

/** Resolve each closed pool once so creation can check eligibility before native choices. */
export async function loadCreationWeaponChoices(documents, resolve, { level = 1 } = {}) {
  const sources = new Map();
  const resolveItem = uuid => {
    if (!sources.has(uuid)) sources.set(uuid, Promise.resolve().then(() => resolve?.(uuid)).catch(() => null));
    return sources.get(uuid);
  };
  const entries = await Promise.all(documents.filter(doc => doc?.uuid).map(async doc => {
    const choices = [];
    for (const advancement of Object.values(doc.system?.advancement ?? {})) {
      const config = advancement.configuration;
      if (advancement.type !== "ItemChoice" || !config?.requiresProficiency || config.allowDrops !== false) continue;
      const limit = doc.type === "race" ? level : 1;
      const counts = Object.entries(config.choices ?? {}).filter(([key, value]) =>
        Number(key) >= 0 && Number(key) <= limit && Number(value?.count ?? value) > 0);
      if (!counts.length) continue;
      const uuids = new Set((config.pool ?? []).map(item => typeof item === "string" ? item : item.uuid).filter(Boolean));
      const resolved = await Promise.all([...uuids].map(async uuid => [uuid, await resolveItem(uuid)]));
      const candidates = new Map();
      for (const [uuid, item] of resolved) {
        if (item && (!config.type || item.type === config.type)) candidates.set(item.uuid ?? uuid, asRankItem(item));
      }
      for (const [, value] of counts) choices.push({
        title: advancement.title || doc.name,
        count: Number(value?.count ?? value),
        items: [...candidates.values()]
      });
    }
    return [doc.uuid, choices];
  }));
  return new Map(entries.filter(([, choices]) => choices.length));
}

/** Use the same rank function as the ItemChoice advancement. */
export function creationWeaponChoiceErrors(draft, catalog, previewActor) {
  const errors = [];
  const selected = new Set([draft.species, draft.background, draft.style]);
  for (const uuid of selected) for (const { title, count, items } of catalog.weaponChoices?.get(uuid) ?? []) {
    if (items.filter(item => Ruleset.armaRank(previewActor, item) >= 1).length >= count) continue;
    if (items.length < count) {
      errors.push(`Confira o compêndio da escolha “${title}”. Há menos de ${count} opções disponíveis.`);
      continue;
    }
    const groups = WEAPON_GROUPS.filter(group => {
      const trained = { system: { legacy2: { armas: { [group.key]: 1 } } } };
      return items.some(item => item.type === "weapon" && Ruleset.armaRank(trained, item) >= 1);
    }).map(group => group.label);
    errors.push(`Para concluir “${title}”, alcance ao menos Treinado em uma proficiência de arma${groups.length ? ` (${groups.join(", ")})` : " da lista"}.`);
  }
  return [...new Set(errors)];
}
