import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import Handlebars from "handlebars";
import {elementalConceptActions} from "../module/applications/actor/jj/elemental-concepts-sheet.mjs";
import {bindProfessionsSheet, prepareProfessionsContext} from "../module/applications/actor/jj/professions-sheet.mjs";
import {CONCEITOS_ELEMENTOS} from "../module/systems/elemental-concepts-data.mjs";
import {ELEMENT_ABILITIES} from "../module/systems/elemental-abilities-data.mjs";

test("each shortcut targets a real disclosure, with independent tab IDs on simultaneous sheets", () => {
  const engine = Handlebars.create();
  engine.registerHelper("and", (...values) => values.slice(0, -1).every(Boolean));
  engine.registerHelper("lt", (a, b) => a < b);
  for (const icon of ["jj2-icon", "elemental-concept-icon"]) {
    engine.registerPartial("systems/Immortals-system/templates/actors/parts/" + icon + ".hbs", "");
  }
  const render = engine.compile(readFileSync(new URL("../templates/actors/tabs/character-elemental-concepts.hbs", import.meta.url), "utf8"));
  const elements = CONCEITOS_ELEMENTOS.map(({id, label}, i) => ({id, label, selected: i === 0, abilities: ELEMENT_ABILITIES[id]}));
  const elemental = {groups: [{elements}], elements};
  const html = render({rootId: "sheet-A", elemental});
  const jumps = [...html.matchAll(/<option data-element="[^"]+" value="([^"]+)"/g)].map(match => match[1]);
  const sections = [...html.matchAll(/data-element-section="(ability-[^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(jumps, sections);
  assert.equal(new Set(jumps).size, 52);
  assert.equal(html.match(/role="tab" tabindex="0"/g).length, 1);
  assert.ok(html.includes('aria-controls="sheet-A-concept-panel-fogo"'));
  assert.ok(render({rootId: "sheet-B", elemental}).includes('id="sheet-B-concept-panel-fogo"'));
});

test("a read-only sheet can browse elements with one keyboard stop and no actor writes", () => {
  const buttons = ["madeira", "fogo"].map(element => ({
    dataset: {element}, classList: {toggle() {}}, setAttribute(name, value) { this[name] = value; }
  }));
  const panes = buttons.map(button => ({dataset: {elementWorkspace: button.dataset.element}}));
  const tab = {querySelectorAll: selector => selector.includes("data-action") ? buttons : panes};
  const sheet = {isEditable: false, element: {querySelector: () => tab}};
  elementalConceptActions.selectElementalConcept.call(sheet, {detail: 0}, buttons[1]);
  assert.equal(sheet._elementSelected, "fogo");
  assert.deepEqual(buttons.map(b => [b.tabIndex, b["aria-selected"]]), [[-1, "false"], [0, "true"]]);
  assert.deepEqual(panes.map(p => p.hidden), [true, false]);
});

test("catalog level and text filters compose and remain local to each craft after rendering", () => {
  const field = () => Object.assign(new EventTarget(), {dataset: {}});
  function panel(key) {
    const input = field(), level = field(), count = {}, empty = {};
    const products = ["Pílula de cura", "Pílula superior", "Remédio"].map((productSearch, i) => ({
      dataset: {productSearch, levelEligible: String(i !== 1)}, setAttribute() {}
    }));
    return {
      input, level, count, empty, dataset: {professionPanel: key}, setAttribute() {},
      querySelector: selector => ({
        "[data-profession-search]": input, "[data-profession-level-filter]": level,
        "[data-profession-filter-count]": count, "[data-profession-search-empty]": empty
      })[selector],
      querySelectorAll: selector => selector === "[data-profession-product]" ? products : []
    };
  }
  let panels = [panel("alchemy"), panel("artisan")];
  const root = {querySelectorAll: selector => selector === "[data-profession-panel]" ? panels : []};
  const sheet = {element: {querySelector: () => root}, isEditable: false};
  bindProfessionsSheet(sheet);
  const workspace = panels[0];
  workspace.input.value = "PILULA";
  workspace.input.dispatchEvent(new Event("input"));
  assert.equal(workspace.count.textContent, "2 produtos");
  workspace.level.value = "eligible";
  workspace.level.dispatchEvent(new Event("change"));
  assert.equal(workspace.count.textContent, "1 produto");
  panels = [panel("alchemy"), panel("artisan")];
  bindProfessionsSheet(sheet);
  assert.equal(panels[0].count.textContent, "1 produto");
  assert.equal(panels[1].count.textContent, "3 produtos");
  panels[0].input.value = "superior";
  panels[0].input.dispatchEvent(new Event("input"));
  assert.equal(panels[0].empty.hidden, false);
});

test("player workspaces give direct access to records and keep each recipe beside its actions", t => {
  const previousGame = globalThis.game;
  t.after(() => { if (previousGame) globalThis.game = previousGame; else delete globalThis.game; });
  globalThis.game = {settings: {get: () => "2.0"}};
  const engine = Handlebars.create();
  engine.registerHelper("eq", (a, b) => a === b);
  engine.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
  engine.registerHelper("or", (...args) => args.slice(0, -1).some(Boolean));
  engine.registerHelper("not", value => !value);
  engine.registerHelper("disabled", value => value ? "disabled" : "");
  for (const icon of ["jj2-icon", "profession-art", "profession-icon"]) {
    engine.registerPartial("systems/Immortals-system/templates/actors/parts/" + icon + ".hbs", "");
  }
  const render = engine.compile(readFileSync(new URL("../templates/actors/tabs/character-professions.hbs", import.meta.url), "utf8"));
  const actor = {type: "character", system: {}, isOwner: true, flags: {"Immortals-system": {
    pillToxins: {value: 12.4, highestValue: 120, blockedUntilClear: true},
    professions: {alchemy: {level: 5, notes: "Receita <privada>"}}
  }}};
  const page = () => render(prepareProfessionsContext.call({actor, id: "player", isEditable: true}, {}));
  const html = page();
  assert.equal(html.match(/class="iw-profession-columns"/g).length, 5);
  assert.equal(html.match(/class="iw-profession-recipe"/g).length, 63);
  assert.equal(html.match(/data-profession-section="\w+-records"/g).length, 4);
  assert.ok(!html.includes("beasts-records"));
  assert.ok(html.indexOf("alchemy-records") < html.indexOf('aria-label="Catálogo de Alquimista"'));
  assert.match(html, /Receita &lt;privada&gt;/);
  assert.match(html, /12,4 pontos de toxina/);
  assert.match(html, /Cultivo bloqueado até zerar/);
  assert.match(html, /data-action="professionCraft"/);
  actor.isOwner = false;
  const readOnly = page();
  assert.match(readOnly, /data-action="professionOpenProduct"/);
  assert.doesNotMatch(readOnly, /data-action="profession(Craft|AddRecord|Configure|Toxins)"/);
  actor.type = "npc";
  const npc = page();
  assert.doesNotMatch(npc, /iw-profession-recipe|data-profession-section=/);
  assert.equal(npc.match(/class="iw-profession-columns"/g).length, 5);
  actor.limited = true;
  assert.doesNotMatch(page(), /Receita|12,4|data-profession-panel/);
});

test("open ledger and guide sections survive rerenders without changing the actor or another sheet", () => {
  const section = key => Object.assign(new EventTarget(), {dataset: {professionSection: key}});
  let sections;
  const root = {querySelectorAll: selector => selector === "details[data-profession-section]" ? sections : []};
  const sheet = {element: {querySelector: () => root}};
  function render(instance) {
    sections = ["alchemy-records", "alchemy-kit", "artisan-records"].map(section);
    bindProfessionsSheet(instance);
    return sections.map(s => s.open);
  }
  assert.deepEqual(render(sheet), [false, false, false]);
  for (const item of sections.slice(0, 2)) {
    item.open = true;
    item.dispatchEvent(new Event("toggle"));
  }
  assert.deepEqual(render(sheet), [true, true, false]);
  sections[0].open = false;
  sections[0].dispatchEvent(new Event("toggle"));
  assert.deepEqual(render({element: sheet.element}), [false, false, false]);
  assert.deepEqual(render(sheet), [false, true, false]);
});
