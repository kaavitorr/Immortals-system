import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import Handlebars from "handlebars";
import {bindCultivationSheet, cultivationActions, prepareCultivationContext} from "../module/applications/actor/jj/cultivation-sheet.mjs";
import {bindManualSheet, prepareManualContext} from "../module/applications/actor/jj/cultivation-manual-sheet.mjs";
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

function pointsSheet(t) {
  const originalGame = globalThis.game;
  t.after(() => { globalThis.game = originalGame; });
  const settings = {rulesetVersion: "2.0"};
  globalThis.game = {user: {isGM: false}, settings: {get: (_scope, key) => settings[key]}};
  const actor = {
    type: "character", isOwner: true, itemTypes: {}, effects: [], flags: {"Immortals-system": {}},
    system: {cultivation: {rank: 1, stage: 1, points: 320}, details: {level: 1}, legacy2: {pontos: {gastos: 0}}},
    getFlag(scope, key) { return this.flags[scope]?.[key]; },
    async setFlag(scope, key, value) { this.flags[scope][key] = value; }
  };
  const sheet = {actor, isEditable: true};
  const render = () => renderCultivation(prepareCultivationContext.call(sheet, {}));
  return {actor, sheet, settings, render};
}

test("owners can adjust PC by default without gaining narrator controls or access as observers", t => {
  const {actor, sheet, render} = pointsSheet(t);
  const html = render();
  assert.ok(html.includes("data-cult-points"));
  for (const action of ["cultivationTogglePointsLock", "cultivationAdvanceCombat",
    "cultivationGrantIllumination", "cultivationRecordEncounter"]) assert.ok(!html.includes(action));
  actor.isOwner = false;
  assert.ok(!render().includes("data-cult-points"));
  actor.isOwner = true;
  actor.limited = true;
  assert.ok(!render().includes("data-cult-points"));
  actor.limited = false;
  sheet.isEditable = false;
  assert.ok(!render().includes("data-cult-points"));
});

test("only the narrator toggles a sheet lock, and a world lock takes precedence", async t => {
  const {sheet, settings, render} = pointsSheet(t);
  game.user.isGM = true;
  assert.ok(render().includes("cultivationTogglePointsLock"));
  const toggle = () => cultivationActions.cultivationTogglePointsLock.call(sheet);
  await toggle();
  assert.ok(render().includes("data-cult-points"));
  game.user.isGM = false;
  await toggle();
  const locked = render();
  assert.ok(!locked.includes("data-cult-points") && locked.includes("<strong>320</strong>"));
  game.user.isGM = true;
  settings.lockCultivationPoints = true;
  assert.ok(render().includes("data-cult-points") && !render().includes("cultivationTogglePointsLock"));
  await toggle();
  settings.lockCultivationPoints = false;
  game.user.isGM = false;
  assert.ok(!render().includes("data-cult-points"));
  game.user.isGM = true;
  await toggle();
  game.user.isGM = false;
  assert.ok(render().includes("data-cult-points"));
  settings.lockCultivationPoints = true;
  assert.ok(!render().includes("data-cult-points"));
});

test("an already open PC field rechecks the lock and never saves invalid or stale values", async t => {
  const {actor, sheet, settings} = pointsSheet(t);
  const writes = [];
  actor.update = async patch => { writes.push(patch); actor.system.cultivation.points = patch["system.cultivation.points"]; };
  const field = {dataset: {}, addEventListener(type, fn) { this[type] = fn; }};
  const tab = {querySelector: s => s === "[data-cult-points]" ? field : null, querySelectorAll: () => []};
  sheet.element = {querySelector: () => tab};
  bindCultivationSheet(sheet);
  const change = async value => { field.value = value; await field.change({stopPropagation() {}}); };
  await change("312");
  assert.deepEqual(writes, [{"system.cultivation.points": 312}]);
  for (const value of ["", "-1", "2.5", "Infinity", "foo"]) await change(value);
  settings.lockCultivationPoints = true;
  await change("999");
  assert.equal(String(field.value), "312");
  assert.equal(writes.length, 1);
  game.user.isGM = true;
  await change("0");
  assert.equal(actor.system.cultivation.points, 0);
});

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

test("each cultivation path keeps its advancement and resources ahead of its references", t => {
  const {actor, render} = pointsSheet(t);
  Object.assign(actor.system.cultivation, {bodyCultivation: 2, soulCultivation: 3});
  const html = render();
  const panels = html.split('data-subtab-content="').slice(1);
  assert.equal(panels.length, 3);
  const qi = panels.find(panel => panel.startsWith('cultivo"'));
  assert.match(qi, /cult-class-progress[\s\S]*cult-essence-panel[\s\S]*cult-resource-strip[\s\S]*cult-references/);
  for (const [tab, path] of [["corpo", "body"], ["alma", "soul"]]) {
    const panel = panels.find(part => part.startsWith(tab + '"'));
    assert.match(panel, /cultivationAdvancePath[\s\S]*cult-pill-stock[\s\S]*cult-references/);
    for (let level = 1; level <= 10; level++) {
      assert.equal(panel.split(`name="system.cultivation.${path}Pills.${level}"`).length, 2);
    }
    assert.ok(panel.includes(`data-cult-section="${path}-path"`));
  }
  assert.ok(html.lastIndexOf("cult-references") < html.indexOf("data-constitution-section"));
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

test("manual covers use existing rank art, with a neutral cover for other ranks and NPCs", () => {
  for (const [rank, art] of [["humano","manual-humano-comum"], ["terra","manual-terra"], ["ceu","manual-ceu"],
    ["sagrado","manual-sagrado"], ["divino","manual-de-cultivo"], ["supremo","manual-de-cultivo"],
    ["Antigo","manual-de-cultivo"]]) {
    const actor = {type:"character", flags:{"Immortals-system":{manualRarity:rank}}};
    const manual = prepareManualContext(actor);
    assert.equal(manual.rank, rank);
    assert.ok(manual.image.endsWith("/" + art + ".webp"));
    assert.ok(readFileSync(new URL("../" + manual.image.slice("systems/Immortals-system/".length), import.meta.url)).length);
    assert.match(prepareManualContext({...actor, type:"npc"}).image, /manual-de-cultivo\.webp$/);
  }
});

test("a locked manual group shows the highest pending level once and keeps every requirement editable", () => {
  const actor = {type:"character", isOwner:true};
  const slot = {
    id:"m1", manifestacao:{id:"blade",name:"Lâmina"}, blocked:true, blockedReason:"Requisitos originais",
    requirements:[4,30,11,20,5,24].map((level,index) => ({level,index,manifestacaoId:"blade",currentLevel:18,met:level<=18})),
    hasTecnicas:true, tecnicas:[{id:"cut",name:"Corte",grau:3,blocked:true}]
  };
  const manual = prepareManualContext(actor, {slots:[slot]}, {editable:true});
  const html = renderManual({actor,manual});
  assert.match(html, /Requer nível 30 · nível atual 18/);
  assert.match(html, /data-tooltip="Requisitos originais"/);
  assert.equal(html.match(/data-feitico-req="level" data-item-id="blade"/g).length, 6);
  assert.equal(html.match(/data-action="feitico-req-remove" data-item-id="blade"/g).length, 6);
  assert.match(html, /aria-label="Usar técnica Corte" disabled/);
  assert.match(html, /aria-label="Usar habilidade Lâmina" disabled/);
  assert.match(html, /aria-label="Editar habilidade Lâmina" >/);
  assert.equal(slot.lockText, undefined);
});

test("the PC title preserves the original flag, handles long text and stays private on limited sheets", () => {
  const actor = {type:"character", isOwner:true};
  const name = "Manual das Nove Luas </textarea> & Cristais";
  const render = actor => renderManual({actor,manual:prepareManualContext(actor, {name}, {editable:true})});
  const html = render(actor);
  assert.equal(html.match(/name="flags.Immortals-system.cultivationManualName"/g).length, 1);
  assert.match(html, /maxlength="120" >Manual das Nove Luas &lt;\/textarea&gt; &amp; Cristais<\/textarea>/);
  assert.match(html, /<details class="iw-manual-guidance">/);
  assert.match(render({...actor,isOwner:false}), /maxlength="120" disabled>/);
  assert.doesNotMatch(render({...actor,limited:true}), /Nove Luas|data-feitico-slot/);
  assert.match(render({...actor,type:"npc"}), /<input name="flags.Immortals-system.cultivationManualName"/);
});

test("manual name entry stays single-line when pasted and Enter commits through the native blur event", () => {
  const listeners = {};
  let blurred = 0;
  const name = {dataset:{},value:"Céu\ne Terra",addEventListener(key,callback) {
    assert.ok(!listeners[key]);
    listeners[key] = callback;
  },blur() { blurred++; }};
  const root = {querySelector:() => name,querySelectorAll:() => []};
  const sheet = {element:{querySelector:() => root}};
  bindManualSheet(sheet);
  bindManualSheet(sheet);
  listeners.input();
  assert.equal(name.value, "Céu e Terra");
  listeners.keydown({key:"Enter",isComposing:true});
  assert.equal(blurred, 0);
  let prevented = false;
  listeners.keydown({key:"Enter",preventDefault() { prevented = true; }});
  assert.equal(blurred, 1);
  assert.equal(prevented, true);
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
