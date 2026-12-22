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
  "dnd5e-dataset": () => "",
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
  const jj2 = { techniqueAttack: 7, techniqueDC: { ability: "str", attribute: 15, principalLabel: "Força", value: 23.5 } };
  for ( const spellcasting of [[], [{ attack: 84, save: 97, ability: { ability: "int", mod: 1 } }]] ) {
    const html = render("creature-spells", { jj2, spellcasting, listControls: { list: "spells" } });
    assert.match(html, /Força 15/);
    assert.match(html, /1d20 \+7/);
    const summary = html.match(/<dl class="iw-technique-summary"[^>]*>([\s\S]*?)<\/dl>/)[1];
    assert.equal(summary.match(/<svg class="jj2-icon"/g).length, 3);
    assert.match(summary.replace(/<svg[\s\S]*?<\/svg>/g, ""), /CD das técnicas<\/dt>\s*<dd>\s*<span>23\.5<\/span><\/dd>/);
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

test("techniques show the source class and preserve its selector, preparation count and native list", async () => {
  const source = readFileSync(new URL("../module/applications/actor/character-sheet.mjs", import.meta.url), "utf8");
  const method = source.match(/  async _prepareSpellsContext\(context, options\) \{[\s\S]*?\n  \}/)[0];
  const Sheet = new Function("_loc", "return class extends class { _prepareSpellsContext(ctx) {return ctx;} } {" + method + "}")(
    key => key
  );
  const sheet = new Sheet();
  const makeClass = (name, ability) => ({
    name, identifier: ability, system: { levels: 1, spellcasting: { progression: "full" } },
    spellcasting: { ability, progression: "full", preparation: { value: 2, max: 4 } }
  });
  sheet.actor = { system: { abilities: { str: { mod: 3 }, wis: { mod: 4 } }, attributes: { spellcasting: "wis" } },
    spellcastingClasses: [makeClass("Cultivador", "str"), makeClass("Sábio", "wis")] };
  const columns = ["time", "range", "target", "roll", "uses", "formula", "controls"].map(id => ({ id, width: 70, priority: 800 }));
  const prepare = jj2 => sheet._prepareSpellsContext({ jj2, sections: [{ columns, dataset: { columnMinWidth: "220" } }],
    listControls: { list: "spells", filters: [] } }, {});
  const pc = await prepare({ techniqueAttack: 3, techniqueDC: { ability: "str", value: 15 } });
  const layout = Object.fromEntries(pc.sections[0].columns.map(col => [col.id, col]));
  for ( const id of ["time", "uses", "roll"] ) assert.ok(layout[id].priority > layout.range.priority);
  assert.equal(layout.controls.width, 96);
  assert.equal(pc.listControls.filters.length, 2);
  const html = render("creature-spells", { ...pc, sections: [] });
  assert.match(html, /<h3>Cultivador<\/h3>/);
  assert.match(html, /<h3>Sábio<\/h3>/);
  assert.equal(html.match(/data-action="setSpellcastingAbility"/g).length, 2);
  assert.match(html, /aria-pressed="true"\s+aria-label="[^"]*\(Sábio\)"/);
  assert.equal(html.match(/class="count">2<\/span>/g).length, 2);
  assert.match(html, /item-list-controls for="spells"[^>]*keep-empty/);
  const legacy = await prepare(null);
  assert.equal(legacy.sections[0].columns.at(-1).width, 70);
  assert.equal(legacy.sections[0].dataset.columnMinWidth, "220");
});

test("the effects heading distinguishes a missing NPC count, zero and a single effect", () => {
  const file = "character-effects-2";
  assert.doesNotMatch(render(file, { isNPC: true }), /<output/);
  assert.match(render(file, { jj2EffectsCount: 0 }), />0<small>efeitos</);
  assert.match(render(file, { jj2EffectsCount: 1 }), />1<small>efeito</);
  assert.match(render(file), /item-list-controls for="effects" label="Buscar efeitos"/);
});
