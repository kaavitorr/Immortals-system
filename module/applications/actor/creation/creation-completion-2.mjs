import { migrateSystemFlags } from "../../../systems/system-flags.mjs";
import {grantCurrencyReceipt, grantItemQuantity} from "../../../systems/advancement-grants.mjs";
import {backgroundCreationBenefits} from "../../../systems/wuxia-backgrounds.mjs";
import { resolveCultivatorDocument } from "../../../systems/cultivator-content.mjs";
import { CULTIVATOR_UUID, cultivatorDefinition, canStartCreation } from "../../../systems/wuxia-character.mjs";
import Ruleset from "../../../systems/ruleset.mjs";
import { channelingTechniqueGrants } from "../../../systems/legacy2-channeling-techniques.mjs";
import { alternativeSavesEnabled } from "../../../systems/legacy2-alternative-saves.mjs";
import { collectCreationAdvancements, initialAdvancementLimit, initialCreationEnergy } from "./creation-advancements-2.mjs";
import { creationCustomizationCategory } from "./creation-catalog-2.mjs";
import { loadCreationWeaponChoices } from "./creation-weapon-choices-2.mjs";
import { creationActor, validateCreation, rankSpent, ABILITY_KEYS, styleRules, creationPathOptions, creationSpecializationSlots,
  PENALIDADE_VITAL_NOME, penalidadeVitalUuid } from "./creation-model-2.mjs";

const pending = new WeakMap();
const raw = doc => structuredClone(doc.toObject?.() ?? doc);
const stackableTypes = new Set(["consumable", "container", "equipment", "loot", "tool", "weapon"]);

/** Prefer saved compendium edits; authored content is a fallback before Geral is populated. */
async function resolveInitialDocument(uuid, resolve) {
  const authored = resolveCultivatorDocument(uuid);
  try { return await resolve(uuid) ?? authored; }
  catch (error) {
    if (authored) return authored;
    throw error;
  }
}

function speciesHP(species) {
  const rules = species?.getFlag?.("Immortals-system", "legacy2") ?? species?.flags?.["Immortals-system"]?.legacy2 ?? {};
  if (Number.isFinite(Number(rules.pvEspecie ?? rules.vidaBase))) return Number(rules.pvEspecie ?? rules.vidaBase);
  const text = (species?.system?.description?.value ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ");
  const match = /(?:Pontos de Vida Base|Vida Base)\s*:\s*([+-]?\d+)/i.exec(text);
  return Number(match?.[1] ?? 0);
}

function speciesEnergy(species) {
  const rules = species?.getFlag?.("Immortals-system", "legacy2") ?? species?.flags?.["Immortals-system"]?.legacy2 ?? {};
  if (Number.isFinite(Number(rules.energiaEspecie))) return Number(rules.energiaEspecie);
  const text = (species?.system?.description?.value ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ");
  const match = /Energia Base\s*:\s*([+-]?\d+)/i.exec(text);
  return Number(match?.[1] ?? 0);
}

/** Resolve and validate every choice before producing a single native actor/item batch. */
export async function prepareCreationCompletion(actor, draft, catalog, {
  resolve = globalThis.fromUuid, idFactory = () => foundry.utils.randomID()
} = {}) {
  if (!canStartCreation(actor))
    throw new Error("A criação deste personagem não está disponível.");
  const documents = new Map();
  const findDocument = uuid => {
    if (!documents.has(uuid)) documents.set(uuid, catalog.wuxia && uuid === CULTIVATOR_UUID
      ? Promise.resolve(cultivatorDefinition()) : resolveInitialDocument(uuid, resolve));
    return documents.get(uuid);
  };
  const [species, background, style] = await Promise.all([
    draft.species ? findDocument(draft.species) : null,
    catalog.wuxia && draft.background ? findDocument(draft.background) : null,
    findDocument(draft.style)
  ]);
  if ((draft.species || !catalog.wuxia) && species?.type !== "race") throw new Error("Confira a Espécie escolhida.");
  if (catalog.wuxia && draft.background && background?.type !== "background") throw new Error("Confira o Antecedente escolhido.");
  if (style?.type !== "class") throw new Error("Confira a classe Cultivador.");
  const fresh = { ...catalog, species: species ? [species] : [], backgrounds: background ? [background] : [], styles: [style] };
  const ownedClass = catalog.wuxia ? Array.from(actor.items ?? []).find(item => item.type === "class") : null;
  const preview = creationActor(draft, style, draft.specializations, fresh);
  const startingLevel = catalog.wuxia ? Ruleset.nivel(preview) : 1;
  fresh.weaponChoices = await loadCreationWeaponChoices([background, species, style], findDocument, { level: startingLevel });
  const errors = validateCreation(draft, fresh);
  if (errors.length) throw new Error(errors[0].message);

  const create = [], updateItems = [], seen = new Map(), byAdvancement = new Map(), resolving = new Set(), initialCurrency = {};
  async function addDocument(uuid, { tag = {}, depth = 0, owner = null } = {}) {
    if (resolving.has(uuid)) throw new Error("Há um vínculo circular nos benefícios da Origem ou do Estilo de Combate.");
    if (depth > 8) throw new Error("Não foi possível concluir os benefícios vinculados à Origem.");
    const doc = await findDocument(uuid);
    if (!doc) throw new Error("Uma das opções escolhidas não está mais disponível. Confira suas escolhas.");
    if (Object.keys(tag).length && doc.type !== "feat") throw new Error("Uma habilidade escolhida deixou de ser uma característica.");
    const source = doc.uuid ?? uuid;
    if (resolving.has(source)) throw new Error("Há um vínculo circular nos benefícios da Origem ou do Estilo de Combate.");
    let copies = seen;
    if (owner) {
      if (!byAdvancement.has(owner.origin)) byAdvancement.set(owner.origin, new Map());
      copies = byAdvancement.get(owner.origin);
    }
    const stackable = owner && stackableTypes.has(doc.type);
    const previous = copies.get(source);
    if (previous) {
      if (stackable) previous.system.quantity += grantItemQuantity(owner.entry);
      Object.assign(previous.flags["Immortals-system"], tag);
      return previous;
    }
    const data = migrateSystemFlags(raw(doc));
    data._id = (uuid === draft.style && ownedClass) ? (ownedClass.id ?? ownedClass._id) : idFactory(); data.folder = null;
    delete data.uuid;
    data._stats = { ...data._stats, compendiumSource: source.startsWith("Compendium.") ? source : data._stats?.compendiumSource ?? null };
    data.flags ??= {}; data.flags["Immortals-system"] = { ...data.flags["Immortals-system"], ...tag,
      creation2Source: source };
    const flags = data.flags["Immortals-system"];
    delete flags.advancementOrigin;
    delete flags.advancementRoot;
    flags.sourceId = source;
    if (owner) {
      flags.advancementOrigin = owner.origin;
      flags.advancementRoot = owner.root;
    }
    if (stackable) (data.system ??= {}).quantity = grantItemQuantity(owner.entry);
    // A penalidade de Vida/Energia traz os dois efeitos; no ator entra só o
    // lado escolhido na criação (a escolha fica registrada na flag).
    if ( doc?.type === "feat" && doc.name === PENALIDADE_VITAL_NOME ) {
      data.flags["Immortals-system"].penalidadeVital = draft.penalidadeVital;
      const manter = draft.penalidadeVital === "vida" ? "Penalidade: Vida" : "Penalidade: Energia";
      data.effects = (data.effects ?? []).filter(efeito => efeito.name === manter);
    }
    if (data.type === "class") data.system.levels = 1;
    if (uuid === draft.style && ownedClass) updateItems.push(data);
    else create.push(data);
    copies.set(source, data);
    if (!seen.has(source)) seen.set(source, data);
    if (!seen.has(uuid)) seen.set(uuid, data);
    resolving.add(source);
    for (const [key, advancement] of Object.entries(data.system?.advancement ?? {})) {
      // Source items can be copies of an owned item. Never retain another actor's grants.
      advancement.value = advancement.type === "ItemChoice" ? { added: {}, replaced: {} } : {};
      if (advancement.type !== "ItemGrant" || Number(advancement.level ?? 0) > initialAdvancementLimit(data, startingLevel)) continue;
      advancement._id ??= key;
      advancement.value.added = {};
      if (data.type === "class" && advancement.classRestriction === "secondary") continue;
      if (advancement.configuration?.optional) continue;
      const currency = grantCurrencyReceipt(advancement.configuration?.currency ?? {});
      if (Object.keys(currency).length) {
        advancement.value.currency = currency;
        for (const [denomination, amount] of Object.entries(currency))
          initialCurrency[denomination] = (initialCurrency[denomination] ?? 0) + amount;
      }
      const items = advancement.configuration?.items ?? [];
      const origin = data._id + "." + advancement._id;
      const root = data.flags["Immortals-system"].advancementRoot ?? origin;
      for (const [index, entry] of items.entries()) {
        const grant = typeof entry === "string" ? (items[index] = { uuid: entry }) : entry;
        if (grant.optional || !grant.uuid) continue;
        const granted = await addDocument(grant.uuid, { depth: depth + 1, owner: { origin, root, entry: grant } });
        const spellConfig = doc.advancement?.byId?.[advancement._id]?.configuration?.spell;
        if (granted.type === "spell" && spellConfig) {
          const ability = Array.from(spellConfig.ability ?? [])[0];
          spellConfig.applySpellChanges(granted, { ability });
          if (ability) advancement.value.ability = ability;
        }
        grant.uuid = granted.flags["Immortals-system"].creation2Source;
        advancement.value.added[granted._id] = grant.uuid;
      }
    }
    resolving.delete(source);
    return data;
  }
  if (draft.species) await addDocument(draft.species);
  if (background) await addDocument(draft.background);
  await addDocument(draft.style);
  for (const name of draft.specializations) {
    const node = catalog.graph.porNome.get(name);
    await addDocument(node.uuid, { tag: { especializacaoAdquirida: true, featureSection: node.qiTalent?"jj-talents":"jj-combat",...(node.qiTalent?{qiTalentManaged:true,qiTalentId:node.id}:{}) } });
  }
  for (const [category, uuids] of Object.entries(draft.customization)) {
    for (const uuid of uuids) {
      const custom = await findDocument(uuid);
      if (catalog.wuxia && (!custom || creationCustomizationCategory(custom) !== category))
        throw new Error("Uma característica escolhida não é mais um Defeito válido. Confira a seleção.");
      await addDocument(uuid, { tag: { featureSection: category } });
    }
  }
  create.push(...channelingTechniqueGrants(create, startingLevel).map(item => ({ ...item, _id: idFactory() })));
  const backgroundBenefits = catalog.wuxia ? backgroundCreationBenefits(actor, background, { includeNativeCurrency: false })
    : { actor: {}, cultivation: null };
  const pvEspecie = catalog.wuxia ? 0 : speciesHP(species);
  preview.system.legacy2.pvEspecie = pvEspecie;
  const energiaEspecie = catalog.wuxia ? 0 : speciesEnergy(species);
  preview.system.legacy2.energiaEspecie = energiaEspecie;
  // Penalidade variante de Vida/Energia: o lado escolhido entra no preview
  // para PV/Energia iniciais já reduzidos (no ator, o efeito transferido do
  // item mantém a redução no valor preparado).
  const penalidadeVital = draft.customization["jj-variant-penalties"]?.includes(penalidadeVitalUuid(catalog))
    ? draft.penalidadeVital : null;
  if ( penalidadeVital === "vida" ) preview.system.legacy2.pvEspecie -= 2;
  if ( penalidadeVital === "energia" ) preview.system.legacy2.energiaEspecie -= 4;
  const hp = Ruleset.maxHitPoints(preview), energy = Ruleset.maxEnergy(preview);
  const initialEnergy = initialCreationEnergy(preview, energy);
  const caminhoInfo = creationPathOptions(style).find(caminho => caminho.id === draft.caminho) ?? null;
  const slotsExtras = Math.max(0, creationSpecializationSlots(style, draft.caminho).total - Number(styleRules(style).espIniciais ?? 0));
  const updates = { name: draft.name.trim(), img: draft.img || actor.img,
    "system.details.originalClass": seen.get(draft.style)._id,
    "prototypeToken.texture.src": draft.tokenImg || draft.img || actor.prototypeToken?.texture?.src,
    "prototypeToken.name": draft.name.trim(), "system.legacy2.principalEscolhido": draft.primary,
    "system.legacy2.pvEspecie": pvEspecie, "system.legacy2.energiaEspecie": energiaEspecie,
    "system.attributes.hp.value": hp,
    "system.energy.total": initialEnergy.total, "system.energy.generated": initialEnergy.generated,
    "system.legacy2.wounds.value": 0, "system.legacy2.actions.value": 6,
    "system.legacy2.pontos.gastos": Object.values(draft.proficiencies).reduce((sum, ranks) => sum + rankSpent(ranks), 0),
    "flags.Immortals-system.especializacoes": [...draft.specializations],
    "flags.Immortals-system.caminhoEstilo": (caminhoInfo || slotsExtras > 0)
      ? { id: caminhoInfo?.id ?? null, label: caminhoInfo?.label ?? null, estilo: style.name, slotsExtras } : null,
    "flags.Immortals-system.creation2": { completed: true, completedAt: Date.now(), species: draft.species,
      style: draft.style, primary: draft.primary, caminho: draft.caminho, specializations: [...draft.specializations] } };
  if (draft.species) updates["system.details.race"] = seen.get(draft.species)._id;
  if (background) updates["system.details.background"] = seen.get(draft.background)._id;
  if (catalog.wuxia) updates["flags.Immortals-system.creation2"].background = draft.background;
  for (const key of ABILITY_KEYS) updates[`system.abilities.${key}.value`] = draft.abilities[key];
  for (const [category, ranks] of Object.entries(draft.proficiencies)) {
    const field = category === "saves" && alternativeSavesEnabled() ? "alternativeSaves" : category;
    updates[`system.legacy2.${field}`] = { ...ranks };
  }
  for (const [key, value] of Object.entries(draft.physical)) updates[`system.details.${key}`] = String(value ?? "");
  Object.assign(updates, backgroundBenefits.actor);
  for (const [denomination, amount] of Object.entries(initialCurrency)) {
    const key = `system.currency.${denomination}`;
    const balance = Number(updates[key] ?? actor.system?._source?.currency?.[denomination] ?? actor.system?.currency?.[denomination]);
    updates[key] = (Number.isFinite(balance) ? Math.max(0, Math.floor(balance)) : 0) + amount;
  }
  return { actor: updates, create, startingLevel, ...(updateItems.length?{item:updateItems}:{}) };
}

/** Keep the guard across resolution and the native batch; failed creation can be retried. */
export function commitCreation(actor, draft, catalog, { advance = collectCreationAdvancements, ...options } = {}) {
  if (pending.has(actor)) return pending.get(actor);
  const originalRevision = actor._stats?.modifiedTime;
  const originalItems = new Map(Array.from(actor.items ?? [], item => [item.id ?? item._id, item._stats?.modifiedTime]));
  const run = (async () => {
    const { startingLevel, ...batch } = await prepareCreationCompletion(actor, draft, catalog, options);
    const plan = await advance(actor, batch, { ...options, startingLevel, nativeSpeciesRules: catalog.wuxia });
    if (!plan) return null;
    // Choices may keep the preview open for a while; reject concurrent sheet edits.
    const currentItems = Array.from(actor.items ?? []);
    if (!canStartCreation(actor) || actor._stats?.modifiedTime !== originalRevision
      || currentItems.length !== originalItems.size || currentItems.some(item => {
        const id = item.id ?? item._id;
        return !originalItems.has(id) || originalItems.get(id) !== item._stats?.modifiedTime;
      }) || actor.getFlag?.("Immortals-system", "creation2")?.completed)
      throw new Error("A ficha foi alterada durante a criação. Confira as alterações antes de continuar.");
    await actor.performBulkUpdate(plan, { isAdvancement: true });
    return plan;
  })();
  pending.set(actor, run);
  run.finally(() => { if (pending.get(actor) === run) pending.delete(actor); }).catch(() => {});
  return run;
}
