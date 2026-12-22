import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {performCheck} from "../module/filter.mjs";
import {disadvantageDocuments} from "../module/systems/wuxia-disadvantages.mjs";
import {cultivatorCompendiumDocuments} from "../module/systems/cultivator-content.mjs";
import {pontosDoItem, proficienciaPorDefeitos} from "../module/systems/legacy2-proficiencies.mjs";
import {customizationCategory} from "../module/applications/actor/jj/legacy2-customization.mjs";
import {prepareDescriptionUpdate} from "../module/systems/compendium-descriptions.mjs";

const docs = disadvantageDocuments();
const flaws = docs.filter(d => d.type === "feat");
const flaw = name => flaws.find(f => f.name === name);
const activities = name => Object.values(flaw(name).system.activities);

test("Geral publishes distinct flaws by point value and uses the existing proficiency rule", () => {
  const all = cultivatorCompendiumDocuments();
  assert.equal(new Set(all.map(d => d._id)).size, all.length);
  assert.deepEqual(disadvantageDocuments(), docs);
  assert.equal(flaws.length, 55);
  assert.equal(new Set(flaws.map(f => f.name)).size, 55);
  const folders = docs.filter(d => d.type === "Item");
  const root = folders.find(f => f.name === "Desvantagens" && !f.folder);
  assert.equal(folders.length, 4);
  for (const [points, count] of [[1, 24], [3, 23], [5, 8]]) {
    const folder = folders.find(f => f.folder === root._id && f.name === (points === 1 ? "1 Ponto" : points + " Pontos"));
    const group = flaws.filter(f => f.folder === folder._id);
    assert.equal(group.length, count);
    for (const f of group) {
      assert.equal(customizationCategory(f), "jj-flaws");
      assert.equal(pontosDoItem(f), points);
      assert.match(f.system.description.value, /^<p>.+<\/p>/u);
      assert(all.some(d => d._id === f._id));
    }
  }
  assert.equal(proficienciaPorDefeitos({items: [flaw("Cego"), flaw("Surdo"), flaw("Viajante")]}), 4);
});

test("attribute-specific penalties respect the selected skill and ability", t => {
  const original = globalThis.foundry;
  globalThis.foundry = {utils: {getProperty: (obj, key) => key.split(".").reduce((o, k) => o?.[k], obj)}};
  t.after(() => { globalThis.foundry = original; });
  const bonus = (name, skill, ability) => flaw(name).effects.flatMap(e => e.system.changes)
    .filter(c => performCheck({roll: {skill, ability}}, JSON.parse(c.conditions)))
    .map(c => [c.type, c.value]);
  assert.deepEqual(bonus("Compulsivo", "inv", "wis"), [["dnd5e.bonus", "-2"]]);
  assert.deepEqual(bonus("Compulsivo", "inv", "int"), []);
  assert.deepEqual(bonus("Distraído", "inv", "wis"), []);
  assert.deepEqual(bonus("Distraído", "inv", "int"), [["dnd5e.bonus", "-2"]]);
  assert.deepEqual(bonus("Distraído", "prc", "wis"), [["dnd5e.bonus", "-2"]]);
  assert.deepEqual(bonus("Timidez", "prf", "cha"), [["dnd5e.advantage", "-1"]]);
  assert.deepEqual(bonus("Ruim com Nomes", "prf", "wis"), []);
  assert.deepEqual(flaw("Olfato Ruim").effects, []);
});

test("the LevelDB sources preserve every embedded effect and its parent ID", () => {
  for (const f of flaws) {
    const slug = f.system.identifier.slice("desvantagem-".length);
    const url = new URL("../packs/_source/geral/" + slug + "-" + f._id + ".json", import.meta.url);
    const source = JSON.parse(readFileSync(url, "utf8"));
    assert.equal(source._key, "!items!" + f._id);
    delete source._key;
    for (const effect of source.effects) {
      assert.equal(effect._key, "!items.effects!" + f._id + "." + effect._id);
      delete effect._key;
    }
    assert.deepEqual(source, f);
  }
});

test("contextual rolls do not charge Qi or apply irreversible losses", () => {
  assert.equal(activities("Sonolência")[0].roll.formula, "1d6");
  assert.equal(activities("Falta de Sorte")[0].uses.recovery[0].period, "day");
  assert.equal(activities("Consumidor Compulsivo")[0].save.dc.formula, "18");
  assert.equal(activities("Hipocondríaco")[1].roll.formula, "1d4");
  assert.equal(activities("Sonâmbulo")[0].check.ability, "con");
  assert.deepEqual(flaw("Doença Terminal").effects, []);
  for (const f of flaws) for (const a of Object.values(f.system.activities)) {
    assert.equal(a.activation.value, 0);
    assert(!a.consumption.targets.some(t => t.type !== "activityUses"));
    assert.equal(a.description.value, f.system.description.value);
  }
});

test("native updates strip stock commentary from both text fields and preserve appended house rules", () => {
  const rules = "<p>Custa 1 PQ por rodada.</p>";
  const added = "<p>Regra da mesa.</p>";
  const value = rules + "<p><strong>Resolução:</strong> Confira manualmente.</p>" + added;
  const item = {_id: "feat", flags: {"Immortals-system": {talentoQi: {id: "id"}}},
    system: {description: {value}, activities: {cast: {description: {value}, activation: {value: 1}}}}};
  assert.deepEqual(prepareDescriptionUpdate(item, "geral"), {_id: item._id,
    "system.description.value": rules + added, "system.activities.cast.description.value": rules + added});
  assert.equal(prepareDescriptionUpdate({...item, flags: {}}, "geral"), null);
  const manual = {sourceCorrections: [], manualResolution: ["Dano & alcance."]};
  const note = "<h3>Observações</h3><p>Dano &amp; alcance.</p>";
  const doc = {_id: "manual", flags: {"Immortals-system": {combatManualTechnique: manual}},
    system: {description: {value: rules + note + added}}};
  assert.equal(prepareDescriptionUpdate(doc, "geral")["system.description.value"], rules + added);
  const original = {"system.description.value": rules + added, "system.uses.max": "3"};
  assert.deepEqual(prepareDescriptionUpdate(doc, "geral", original), {_id: "manual", ...original});
  for (const d of cultivatorCompendiumDocuments()) assert.equal(prepareDescriptionUpdate(d, "geral"), null, d.name);
});
