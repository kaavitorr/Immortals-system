import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Handlebars from "handlebars";
import {prepareInventoryPresentation} from "../module/applications/actor/jj/inventory-presentation.mjs";
const make=()=>({sections:[
 {id:"weapons",label:"Armas",dataset:{"group-type":"weapon"},items:[]},
 {id:"equipment",label:"Equipamentos",dataset:{"group-type":"equipment"},items:[]},
 {id:"containers",label:"Recipientes",dataset:{"group-type":"container"},items:[]},
 {id:"contents",label:"Conteúdo",dataset:{"group-contents":"contents"},items:[]},
 {items:[{id:"sword",type:"weapon"}],columns:[{id:"quantity"}]}
],listControls:{sorting:[{key:"m"}],filters:[{key:"equipped"}],grouping:[{key:"type"},{key:"contents"}]}});
test("empty inventory keeps its category sections, native columns and a hidden fallback",()=>{
 const source=make(),before=structuredClone(source),out=prepareInventoryPresentation(source,{containerShortcuts:true});
 assert.equal(out.keepEmpty,true);assert.equal(out.iwInventory,true);
 assert.deepEqual(out.sections.slice(0,-1).map(s=>s.id),["weapons","equipment"]);
 assert.deepEqual(out.listControls.grouping.map(g=>g.key),["type"]);
 assert.equal(out.sections.at(-1).hidden,true);assert.equal(out.sections.at(-1).iwFallback,true);
 assert.equal(out.sections.at(-1).items,source.sections.at(-1).items);
 assert.equal(out.sections.at(-1).columns,source.sections.at(-1).columns);
 assert.deepEqual(source,before);
});
test("inventories without container shortcuts retain a container category",()=>{
 const out=prepareInventoryPresentation(make());
 assert(out.sections.some(s=>s.id==="containers"));
 assert.equal(out.listControls.sorting[0].key,"m");
 assert.equal(out.listControls.filters[0].key,"equipped");
});

test("character bag shortcuts show escaped names and respect hidden capacities", () => {
  const hbs = Handlebars.create();
  const source = path => readFileSync(new URL("../templates/" + path + ".hbs", import.meta.url), "utf8");
  hbs.registerPartial("systems/Immortals-system/templates/inventory/containers.hbs", source("inventory/containers"));
  hbs.registerPartial("systems/Immortals-system/templates/inventory/encumbrance.hbs", "");
  hbs.registerPartial("systems/Immortals-system/templates/inventory/inventory.hbs", "");
  hbs.registerPartial("systems/Immortals-system/templates/actors/parts/jj2-icon.hbs", "");
  hbs.registerHelper({localize: key => key, not: value => !value, and: (a, b) => a && b});
  hbs.registerHelper("dnd5e-itemContext", (item, options) => options.fn(item, {blockParams: [item]}));
  const context = {containers: [
    {id: "a", name: "Bolsa <de jade>", system: {equipped: true}, capacity: {value: 4, max: 10, pct: 40}},
    {id: "b", name: "Baú", capacity: {hidden: true, value: 17, max: 20, pct: 85}}
  ]};
  const character = hbs.compile(source("actors/tabs/character-inventory"))(context);
  assert.match(character, /class="iw-container-name">Bolsa &lt;de jade&gt;<\/span>/);
  assert.match(character, /class="iw-container-name">Baú<\/span>/);
  assert.match(character, /data-item-id="a"[\s\S]*data-action="showDocument"/);
  assert.match(character, /--bar-percentage: 40%/);
  assert.doesNotMatch(character, /--bar-percentage: 85%/);
  assert.doesNotMatch(hbs.compile(source("inventory/containers"))(context), /iw-container-name/);
});
