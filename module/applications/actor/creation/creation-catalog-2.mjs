import {backgroundDocuments} from "../../../systems/wuxia-backgrounds.mjs";
import {resolveCultivatorDocument} from "../../../systems/cultivator-content.mjs";
import { cultivatorDefinition, CULTIVATOR_UUID } from "../../../systems/wuxia-character.mjs";
import { carregarGrafo } from "../../../systems/especializacoes-2.mjs";
import { CUSTOMIZATION_SECTIONS, isCustomizationCategory } from "../jj/legacy2-customization.mjs";
import { loadCreationWeaponChoices } from "./creation-weapon-choices-2.mjs";

const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const defectLabels = new Set(["defeitos", "defeito", "flaws", "flaw"]);
const LEGACY_PACK = "jujutsu-compendium.geral-2-0";
const CATALOG_INDEX_FIELDS = ["type", "folder", "flags.Immortals-system.featureSection", "flags.Immortals-system.bioKind",
  "flags.Immortals-system.defeitoPontos", "flags.Immortals-system.talentoQi", "flags.Immortals-system.especializacao",
  "flags.Immortals-system.speciesFeature", "flags.Immortals-system.species", "flags.core.sourceId", "_stats.compendiumSource",
  "flags.custom-character-sheet-sections.sectionName", "system.type.value"];

function isCreationSpecies(doc, collection) {
  if (doc.type !== "race" || (collection && !/^(?:Immortals-system|world)\./.test(collection))) return false;
  if (doc.flags?.["Immortals-system"]?.species) return true;
  const source = doc._stats?.compendiumSource ?? doc.flags?.core?.sourceId ?? "";
  return !source.startsWith(`Compendium.${LEGACY_PACK.split(".")[0]}.`) && !/^(?:anomalia|linhagem)\s*-/i.test(doc.name ?? "");
}

export function creationCustomizationCategory(doc, folders) {
  if (doc?.type !== "feat") return null;
  const flags = doc.flags?.["Immortals-system"] ?? {};
  if (flags.talentoQi || flags.especializacao || flags.speciesFeature) return null;
  const explicit = doc.getFlag?.("Immortals-system", "featureSection") ?? flags.featureSection;
  if (explicit) return isCustomizationCategory(explicit) ? explicit : null;
  const labels = [doc.flags?.["custom-character-sheet-sections"]?.sectionName, flags.bioKind, doc.system?.type?.value];
  if (Number(flags.defeitoPontos) > 0 || labels.some(label => defectLabels.has(normalize(label)))) return "jj-flaws";

  folders ??= doc.pack ? globalThis.game?.packs?.get(doc.pack)?.folders : globalThis.game?.folders;
  const visited = new Set();
  for (let folder = doc.folder; folder;) {
    if (typeof folder === "string") folder = folders?.get(folder);
    if (!folder || visited.has(folder)) break;
    if (defectLabels.has(normalize(folder.name))) return "jj-flaws";
    visited.add(folder);
    folder = folder.folder;
  }
  return null;
}

/** Actual available content only. Empty customization categories remain ready for future feats. */
export async function loadCreationCatalog() {
  const legacyPack = game.packs.get(LEGACY_PACK);
  const packs = Array.from(game.packs.entries()).filter(([, pack]) => pack.visible !== false
    && (pack.documentName === "Item" || pack === legacyPack));
  const packed = await Promise.all(packs.map(async ([collection, pack]) => {
    const categoryOf = doc => creationCustomizationCategory(doc, pack.folders);
    const supported = doc => doc.type === "background" || isCreationSpecies(doc, collection) || categoryOf(doc);
    try {
      if (!pack.getIndex || !pack.getDocument) return (await pack.getDocuments())
        .filter(supported).map(doc => ({ doc, category: categoryOf(doc) }));
      const index = await pack.getIndex({ fields: CATALOG_INDEX_FIELDS });
      const entries = Array.from(index.values()).filter(supported);
      const documents = await Promise.all(entries.map(async entry => {
        try { return await pack.getDocument(entry._id); }
        catch (error) {
          console.warn(`Immortals Legacy | Não foi possível ler ${pack.collection}.${entry._id}.`, error);
          return null;
        }
      }));
      return documents.filter(doc => doc && supported(doc)).map(doc => ({ doc, category: categoryOf(doc) }));
    } catch (error) {
      console.warn(`Immortals Legacy | Não foi possível ler o compêndio ${pack.collection}.`, error);
      return [];
    }
  }));
  const world = Array.from(game.items?.values?.() ?? game.items ?? [])
    .filter(doc => !doc.testUserPermission || doc.testUserPermission(game.user, "OBSERVER"))
    .filter(doc => doc.type !== "race" || isCreationSpecies(doc))
    .map(doc => ({ doc, category: creationCustomizationCategory(doc) }));
  const backgrounds = new Map();
  const species = new Map();
  const customization = Object.fromEntries(CUSTOMIZATION_SECTIONS.map(section => [section.id, new Map()]));
  for (const { doc, category } of [...packed.flat(), ...world]) {
    if (doc.type === "background") backgrounds.set(doc.uuid, doc);
    if (doc.type === "race") species.set(doc.uuid, doc);
    if (category) customization[category].set(doc.uuid, doc);
  }
  // Authored backgrounds stay available even before the GM has populated Geral.
  for (const data of backgroundDocuments().filter(doc => doc.type === "background")) {
    const uuid = `Compendium.Immortals-system.geral.Item.${data._id}`;
    if (!backgrounds.has(uuid)) backgrounds.set(uuid, { ...data, uuid });
  }
  const sort = docs => [...docs.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const styles = [cultivatorDefinition()];
  const [graph, weaponChoices] = await Promise.all([carregarGrafo(), loadCreationWeaponChoices(
    [...backgrounds.values(), ...species.values(), ...styles], resolveCreationDocument
  )]);
  return { wuxia: true, species: sort(species), backgrounds: sort(backgrounds), styles,
    customization: Object.fromEntries(Object.entries(customization).map(([category, docs]) => [category, sort(docs)])),
    graph, weaponChoices };
}

/** Legacy origin grants sometimes point to older pack IDs; resolve the actual copied item when necessary. */
export async function resolveCreationDocument(uuid) {
  if (uuid === CULTIVATOR_UUID) return cultivatorDefinition();
  const compendium = /^Compendium\.[^.]+\.[^.]+\.Item\.([^.]+)$/.exec(uuid ?? "");
  if (!compendium) return fromUuid(uuid);
  // Foundry may throw for a removed compendium or an inaccessible item.
  const read = async reference => {
    try { return await fromUuid(reference); }
    catch { return null; }
  };
  const doc = await read(uuid);
  if (doc) return doc;
  const authored = resolveCultivatorDocument(uuid);
  if (authored) return authored;
  const legacy = `Compendium.${LEGACY_PACK}.Item.${compendium[1]}`;
  return legacy === uuid ? null : read(legacy);
}
