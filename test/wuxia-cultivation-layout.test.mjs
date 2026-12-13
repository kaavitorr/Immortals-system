import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import Handlebars from "handlebars";
import {prepareCultivationContext} from "../module/applications/actor/jj/cultivation-sheet.mjs";
import {prepareManualContext} from "../module/applications/actor/jj/cultivation-manual-sheet.mjs";
import {essenceGoal, cultivationAdvanceState} from "../module/systems/cultivation.mjs";

const engine = Handlebars.create();
engine.registerHelper({
  eq: (a,b) => a === b, lt: (a,b) => a < b, gte: (a,b) => a >= b, not: a => !a,
  and: (...args) => args.slice(0,-1).every(Boolean), or: (...args) => args.slice(0,-1).some(Boolean),
  "dnd5e-numberFormat": String
});
const template = path => readFileSync(new URL("../templates/actors/" + path + ".hbs", import.meta.url), "utf8");
engine.registerPartial("systems/Immortals-system/templates/actors/parts/jj2-icon.hbs", template("parts/jj2-icon"));
const renderCultivation = engine.compile(template("tabs/character-cultivation"));
const renderManual = engine.compile(template("tabs/character-cultivation-manual"));
const renderEssence = engine.compile(template("tabs/character-beast-essence"));
globalThis.game = {user: {isGM: true}, settings: {get: (_scope,key) => key === "rulesetVersion" ? "2.0" : false}};

test("cultivation shows missing resources, toxin surcharge and stock for the next refinement", () => {
  const cultivation = {rank: 4, stage: 1, points: 1, bodyCultivation: 2, bodyPills: {1: 7, 3: 4}};
  const actor = {
    type: "character", isOwner: true, itemTypes: {}, effects: [],
    flags: {"Immortals-system": {pillToxins: {value: 15}}},
    getFlag(scope,key) { return this.flags[scope]?.[key]; },
    system: {cultivation, details: {level: 10}, legacy2: {pontos: {gastos: 0}}}
  };
  const sheet = {actor, isEditable: true};
  cultivation.essence = essenceGoal(cultivation, actor) - 1;
  const data = prepareCultivationContext.call(sheet, {});
  const html = renderCultivation(data);
  assert.equal(data.cultivation.essencePct, 99);
  assert.equal(data.cultivation.combatCost, cultivationAdvanceState(actor, "combat").cost);
  assert.match(html, /1 PEQ e 7 PC/);
  assert.match(html, /Avanço em combate<\/span><small class="cult-btn-cost">3 PC<\/small>/);
  assert.match(html, /4 em estoque/);
  assert.match(html, /cult-pill is-required"><span>Nível 3/);
  assert.ok(html.indexOf("cult-advancement") < html.indexOf("iw-constitution-section"));
  assert.equal(html.match(/data-constitution-section/g).length, 1);
  cultivation.essence++;
  assert.equal(prepareCultivationContext.call(sheet, {}).cultivation.essencePct, 100);
});

test("each manual group keeps a drop target and exposes its blocked reason without hovering", () => {
  const manual = prepareManualContext({type:"character", isOwner:true}, {slots:[{
    id:"m2", blocked:true, blockedReason:"Requer nível 5", manifestacao:{id:"main",name:"Forma"},
    hasTecnicas:true, tecnicas:[{id:"tech",name:"Vento", blocked:true}]
  }]}, {editable:true});
  const html = renderManual({manual});
  assert.equal(html.match(/data-feitico-drop="tecnica"/g).length, 4);
  assert.match(html, /1 técnica<\/span>/);
  assert.match(html, /<\/svg>\s*Requer nível 5/);
  assert.match(html, /aria-label="Usar técnica Vento" disabled/);
});

test("transformation and granted items precede reference material, inventory precedes the growth guide", () => {
  const html = renderEssence({beastEssence:{hasEssence:true, canDeactivate:true,
    hasGrantedItems:true, grantedItems:[{id:"item",name:"Talento"}]}});
  const positions = ["beastEssenceDeactivate", "beastEssenceOpenItem", "iw-essence-growth-panel",
    "iw-essence-inventory", "iw-essence-growth-guide"].map(marker => html.indexOf(marker));
  assert.ok(positions.every((index,i) => index >= 0 && (!i || index > positions[i-1])));
  const dormant = renderEssence({beastEssence:{hasEssence:true, dormant:true}});
  assert.doesNotMatch(dormant, /Inicie a transformação/);
  assert.doesNotMatch(renderEssence({beastEssence:{hidden:true}}), /iw-essence-inventory/);
});
