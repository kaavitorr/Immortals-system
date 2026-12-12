import {test} from "node:test";import assert from "node:assert/strict";let mod={};try{mod=await import("../module/systems/elemental-roll-data.mjs");}catch(e){if(e.code!=="ERR_MODULE_NOT_FOUND")throw e;}
const rules={isV2:()=>true,atributoPrincipal:()=>"wis",npcPrincipal:()=>"str"};
test("elemental formulas use the new DC while damage keeps the whole principal score", () => {
  const abilities = { wis: { value: 7, mod: 2 }, str: { value: 12, mod: 4 }, con: { value: 4 } };
  const actor = { type: "character", system: { abilities } };
  assert.deepEqual(mod.elementalRollData(actor, rules), { primary: 7, modifier: 7, dc: 15.5 });
  assert.deepEqual(mod.elementalRollData({ ...actor, type: "npc" }, rules), { primary: 12, modifier: 12, dc: 18 });
});
test("legacy and unknown attributes stay finite without changing source data",()=>{assert.equal(typeof mod.elementalRollData,"function");const a={type:"character",system:{abilities:{wis:{value:7,mod:2}}}},before=structuredClone(a);assert.deepEqual(mod.elementalRollData(a,{...rules,isV2:()=>false}),{primary:7,modifier:2,dc:17});assert.deepEqual(mod.elementalRollData({type:"character",system:{}},rules),{primary:0,modifier:0,dc:10});assert.deepEqual(a,before);});
