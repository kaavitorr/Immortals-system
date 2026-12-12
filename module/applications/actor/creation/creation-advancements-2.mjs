/** The native lineage advances to the projected beginning of cultivation; classes still start at level one. */
export function initialAdvancementLimit(item, startingLevel = 1) {
  return item.type === "race" || item.flags?.["Immortals-system"]?.speciesFeature
    ? Math.min(30, Math.max(1, Number(startingLevel) || 1)) : 1;
}

/** The creator already allocates the initial attributes and uses the 2.0 resource formulas. */
export function creationAdvancementFlows(manager, { startingLevel = 1, nativeSpeciesRules = false } = {}) {
  const flows = [];
  for (const item of manager.clone.items) {
    const maximum = initialAdvancementLimit(item, startingLevel);
    for (let level = 0; level <= maximum; level++) for (const flow of manager.constructor.flowsForLevel(item, level)) {
      const advancement = flow.advancement;
      const type = advancement.type ?? advancement.constructor.typeName;
      if (["race", "class"].includes(item.type) && ["AbilityScoreImprovement", "HitPoints"].includes(type)
        && !item.flags?.["Immortals-system"]?.species
        && !(nativeSpeciesRules && item.type === "race" && type === "AbilityScoreImprovement")) continue;
      // Mandatory grants have already been resolved, including their own advancements.
      if (type === "ItemGrant" && !advancement.configuration.optional
        && !advancement.configuration.items.some(grant => grant.optional)
        && (advancement.configuration.spell?.ability?.size ?? 0) < 2) continue;
      // Size.apply expects an object; multiple allowed sizes require a choice.
      if (type === "Size") flow.getAutomaticApplicationValue = async () => {
        const sizes = Array.from(advancement.configuration.sizes);
        return sizes.length > 1 ? false : { size: sizes[0] ?? "med" };
      };
      flows.push({ type: "forward", flow, level: maximum });
    }
  }
  return flows;
}

/** Canonicalize legacy compendium links so the native choice UI can resolve them too. */
async function resolveInitialPools(plan, resolve, startingLevel) {
  for (const item of [...plan.create, ...(plan.item ?? [])]) for (const advancement of Object.values(item.system?.advancement ?? {})) {
    const config = advancement.configuration ?? {};
    const limit = initialAdvancementLimit(item, startingLevel);
    const initial = advancement.type === "ItemChoice"
      ? Object.entries(config.choices ?? {}).some(([level, choice]) => Number(level) <= limit && Number(choice?.count ?? choice) > 0)
      : Number(advancement.level ?? 0) <= limit;
    if (!initial || !["ItemGrant", "ItemChoice"].includes(advancement.type)) continue;
    for (const entry of config.items ?? config.pool ?? []) {
      if (!entry.uuid) continue;
      const doc = await resolve(entry.uuid);
      if (doc?.uuid) entry.uuid = doc.uuid;
    }
  }
}

/** Serialize the native preview, after transferred effects and all advancement choices. */
export function creationPlanFromPreview(preview, existingItemIds = new Set()) {
  preview.reset();
  const { items, _id, ...actor } = preview.toObject();
  items.push(...channelingTechniqueGrants(items, Ruleset.nivel(preview)).map(item => ({ ...item, _id: foundry.utils.randomID() })));
  for (const item of items) {
    item.flags ??= {};
    const flags = item.flags["Immortals-system"] ??= {};
    const legacy = item.flags.JujutsuLegacy ??= {};
    for (const key of ["sourceId", "advancementOrigin", "advancementRoot"]) {
      if (legacy[key] !== undefined) flags[key] = legacy[key];
      if (flags[key] !== undefined) legacy[key] ??= flags[key];
    }
    flags.creation2Source = flags.sourceId ?? item._stats?.compendiumSource ?? flags.creation2Source;
  }
  // Native flows may create new items with nested grants. Follow the immediate
  // owner to recover the same root in both flag namespaces used by the system.
  const byId = new Map(items.map(item => [item._id, item]));
  for (const item of items) {
    const visited = new Set([item._id]);
    let parent = item, root = item.flags["Immortals-system"].advancementRoot;
    while (parent?.flags?.["Immortals-system"]?.advancementOrigin) {
      const origin = parent.flags["Immortals-system"].advancementOrigin;
      const id = origin.split(".")[0];
      if (visited.has(id)) throw new Error("Há um vínculo circular nos benefícios da criação.");
      visited.add(id);root = origin;parent = byId.get(id);
      if (!parent) break;
    }
    if (root) for (const scope of ["Immortals-system", "JujutsuLegacy"]) item.flags[scope].advancementRoot = root;
  }
  const hp = preview.system.attributes.hp;
  actor.system.attributes.hp.value = Math.max(0, hp.effectiveMax ?? hp.max ?? 0);
  Object.assign(actor.system.energy, initialCreationEnergy(preview));
  return { actor, create: items.filter(item => !existingItemIds.has(item._id)),
    ...(existingItemIds.size ? { item: items.filter(item => existingItemIds.has(item._id)) } : {}) };
}

/**
 * Run native advancement flows against a clone, never the actual character.
 * Closing the manager discards its preview; the creator can then be resumed.
 */
export async function collectCreationAdvancements(actor, plan, {
  resolve = globalThis.fromUuid, Manager, startingLevel = 1, nativeSpeciesRules = false
} = {}) {
  const existingItemIds = new Set(Array.from(actor.items ?? []).map(item => item.id ?? item._id));
  await resolveInitialPools(plan, resolve, startingLevel);
  Manager ??= (await import("../../advancement/advancement-manager.mjs")).default;
  let finish;
  const result = new Promise(resolve => { finish = resolve; });
  class CreationAdvancementManager extends Manager {
    async _complete() {
      this.creationResult = creationPlanFromPreview(this.clone, existingItemIds);
      await this.close({ skipConfirmation: true });
    }
    _onClose(options) {
      super._onClose(options);
      finish(this.creationResult ?? null);
    }
  }
  const manager = new CreationAdvancementManager(actor, { automaticApplication: true });
  const savedItems=actor.toObject?.().items ?? Array.from(actor.items??[]).map(item=>item.toObject?.()??item._source??item);
  const existing=new Map(savedItems.map(item=>[item._id??item.id,item]));
  for(const item of [...(plan.item??[]),...plan.create])existing.set(item._id,item);
  manager.clone.updateSource({ ...plan.actor, items: [...existing.values()] });
  manager.clone.reset();
  manager.steps = creationAdvancementFlows(manager, { startingLevel, nativeSpeciesRules });
  if (!manager.steps.length) return creationPlanFromPreview(manager.clone, existingItemIds);
  await manager.render({ force: true });
  return result;
}
import Ruleset from "../../../systems/ruleset.mjs";
import { EnergySystem } from "../../../systems/energy.mjs";
import { channelingTechniqueGrants } from "../../../systems/legacy2-channeling-techniques.mjs";

/** Initialize resources using the same reserve transfer and stamina rules as a normal turn. */
export function initialCreationEnergy(actor, maximum = actor.system.energy?.max ?? 0) {
  if (Ruleset.isRestringido(actor)) return { total: 0, generated: Ruleset.staminaMax(actor) };
  const total = Math.max(0, Math.floor(Number(maximum) || 0));
  const preview = { type: actor.type, itemTypes: actor.itemTypes, flags: actor.flags,
    system: { details: actor.system.details, legacy2: actor.system.legacy2,
      energy: { ...actor.system.energy, total, generated: 0 } } };
  const transfer = EnergySystem.actionReserveRefinementUpdates(preview, 0);
  return { total: transfer["system.energy.total"] ?? total, generated: transfer["system.energy.generated"] ?? 0 };
}

