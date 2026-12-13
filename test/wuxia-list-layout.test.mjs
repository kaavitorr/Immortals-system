import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import Handlebars from "handlebars";

const h = Handlebars.create();
const source = file => readFileSync(new URL(`../templates/${file}.hbs`, import.meta.url), "utf8");
h.registerHelper({
  and: (...args) => args.slice(0, -1).every(Boolean),
  or: (...args) => args.slice(0, -1).some(Boolean),
  not: value => !value, eq: (a, b) => a === b,
  localize: label => label,
  "dnd5e-formatModifier": score => score > 0 ? `+${score}` : String(score)
});
for ( const partial of ["actors/parts/jj2-icon", "inventory/inventory", "inventory/encumbrance", "inventory/containers"] ) {
  h.registerPartial(`systems/Immortals-system/templates/${partial}.hbs`, source(partial));
}
h.registerPartial("dnd5e.active-effects", source("shared/active-effects"));

function render(file, context) {
  return h.compile(source(`actors/tabs/${file}`))({
    elements: { inventory: "dnd5e-inventory", effects: "dnd5e-effects" },
    owner: true, locked: false, jj2: {}, ...context
  });
}

test("the three list headers use native creation only for unlocked owners", () => {
  for ( const file of ["character-inventory", "npc-inventory-2", "character-effects-2", "creature-spells"] ) {
    assert.equal(render(file).match(/data-action="addDocument"/g)?.length, 1, file);
    assert.doesNotMatch(render(file, { owner: false }), /data-action="addDocument"/);
    assert.doesNotMatch(render(file, { locked: true }), /data-action="addDocument"/);
  }
});

test("technique summary is available without a spellcasting class and replaces stale class attack and DC", () => {
  const jj2 = { techniqueAttack: 7, techniqueDC: { attribute: 15, principalLabel: "Força", value: 23.5 } };
  for ( const spellcasting of [[], [{ attack: 84, save: 97, ability: { ability: "int", mod: 1 } }]] ) {
    const html = render("creature-spells", { jj2, spellcasting, listControls: { list: "spells" } });
    assert.match(html, /Força 15/);
    assert.match(html, /1d20 \+7/);
    assert.match(html, /CD das técnicas<\/dt><dd>23\.5/);
    assert.doesNotMatch(html, />\+84<|>97</);
    assert.match(html, /item-list-controls for="spells"/);
    assert.match(html, /data-item-list="spells"/);
    if ( spellcasting.length ) assert.match(html, /data-action="setSpellcastingAbility"/);
  }
  const legacy = render("creature-spells", { jj2: null, spellcasting: [{ attack: 8, save: 15 }] });
  assert.match(legacy, />\+8</);
  assert.match(legacy, />15</);
  assert.doesNotMatch(legacy, /iw-technique-summary/);
});

test("the effects heading distinguishes a missing NPC count, zero and a single effect", () => {
  const file = "character-effects-2";
  assert.doesNotMatch(render(file, { isNPC: true }), /<output/);
  assert.match(render(file, { jj2EffectsCount: 0 }), />0<small>efeitos</);
  assert.match(render(file, { jj2EffectsCount: 1 }), />1<small>efeito</);
  assert.match(render(file), /item-list-controls for="effects" label="Buscar efeitos"/);
});
