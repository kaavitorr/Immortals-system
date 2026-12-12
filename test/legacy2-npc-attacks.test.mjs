import {prepareElementalConstitutionDebt} from '../module/systems/elemental-long-term.mjs';
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import Ruleset from "../module/systems/ruleset.mjs";
import { activationChoices, activationContext } from "../module/applications/activity/legacy2-activation.mjs";
import { acertoSeisOlhos } from "../module/systems/seis-olhos.mjs";
globalThis.game={settings:{get:()=>"2.0"},user:{targets:new Set()}};
globalThis.CONFIG={DND5E:{abilities:{str:{label:"Força"},dex:{label:"Agilidade"}}},JUJUTSU:{}};
const attributes=await import("../module/systems/legacy2-npc-attributes.mjs").catch(()=>({}));
const source=readFileSync(new URL("../module/data/activity/attack-data.mjs",import.meta.url),"utf8");
const body=source.match(/getAttackData\(\{ ability, ammunition, attackMode, situational, legacy2 \}=\{\}\) \{([\s\S]*?)\n  \}/)[1];
const abilityGetter=source.match(/get legacy2AttackAbility\(\) \{([\s\S]*?)\n  \}/)[0];
const Attack=new Function("Ruleset","D20RollModificationField","flanqueamentoDoAtaque","acertoSeisOlhos",`return class {${abilityGetter} getAttackData({ability,ammunition,attackMode,situational,legacy2}={}) {${body}}}`)(Ruleset,{combineFields:()=>({bonus:3})},()=>({graus:0,nomeAlvo:null}),acertoSeisOlhos);
globalThis.foundry={utils:{setProperty:(data,key,value)=>{data[key]=value;}}};
const nativeParts=readFileSync(new URL("../module/dice/basic-roll.mjs",import.meta.url),"utf8").match(/static constructParts\(parts, data=\{\}\) \{([\s\S]*?)\n  \}/)[1];
CONFIG.Dice={BasicRoll:{constructParts:new Function("parts","data",nativeParts)}};
function fixture(type="npc") {
 const items=[];items.get=()=>undefined;
 const actor={type,items,system:{details:{level:5},legacy2:{nd:"5",armas:{natural:2}},abilities:{str:{value:12,mod:1},dex:{value:6,mod:-2}},energy:{generated:10,total:100}},itemTypes:{class:[]},getFlag(){},addConditionRollReduction(){}};
 const item={type:"weapon",name:"Picada Lethal",actor,system:{type:{value:"natural"},magicalBonus:2,magicAvailable:true}};
 const attack=Object.assign(new Attack(),{type:"attack",actor,item,attack:{flat:true,bonus:7,ability:"str"},damage:{parts:[{}]}});
 attack.getActionType=()=>"mwak";attack.getRollData=({roll})=>({abilities:actor.system.abilities,roll:{ability:roll.ability==="none"?null:roll.ability??"str"},mod:99});
 return {actor,attack};
}
test("2.0 NPC legacy flat weapon attacks include half the principal attribute, rank and other bonuses once",()=>{
 const {attack}=fixture(),data=attack.getAttackData({ability:"str",legacy2:{vantagens:2,desvantagens:1}});
 assert.equal(data.data.mod,6);assert.equal(data.data.legacyRank,1);assert.equal(data.data.bonus,7);assert.equal(data.data.ruleBonus,3);assert.equal(data.data.weaponMagic,2);assert.equal(data.data.legacyAdv,1);
 assert.deepEqual(data.parts,["@mod","@legacyRank","@legacyAdv","@bonus","@weaponMagic","@ruleBonus"]);assert(!data.parts.includes("@prof"));
 const changed=attack.getAttackData({ability:"dex"});assert.equal(changed.data.mod,6);
});
test("NPC activation cards display the principal attack attribute separately from the damage choice",()=>{
 const {attack}=fixture(),view=activationContext(attack,{ability:"str",bonus:4,vantagens:2,desvantagens:1});
 assert.equal(view.abilityValue,6);assert.equal(view.skillValue,1);assert.equal(view.bonusLabel,"7 + 2 + 3");assert.equal(view.bonus,4);assert.equal(view.advantageBonus,1);
 assert.equal(view.halfAttackAttribute,true);
 const changed=activationContext(attack,{ability:"dex"});
 assert.equal(changed.ability,"dex");assert.equal(changed.abilityValue,6);assert.equal(changed.abilityLabel,CONFIG.DND5E.abilities.str.label);
});
test("NPC damage options keep the activity's configured attribute",()=>{
 const {attack}=fixture();attack.attack.ability="dex";
 assert.equal(activationContext(attack).abilityValue,6);assert.equal(activationContext(attack).ability,"dex");
});
test("direct NPC attack data uses the principal even when the old flat getter supplies none",()=>{
 const {attack,actor}=fixture();attack.attack.ability="dex";
 attack.getRollData=({roll})=>({abilities:actor.system.abilities,roll:{ability:roll.ability??null},mod:99});
 assert.equal(attack.getAttackData().data.mod,6);
});
test("the native roll builder preserves NPC attack terms and adds situational bonus exactly once",()=>{
 const native=readFileSync(new URL("../module/documents/activity/attack.mjs",import.meta.url),"utf8").match(/_buildAttackConfig\(process, config, formData, index\) \{([\s\S]*?)\n  \}/)[1];
 let effectPaths;
 const Builder=new Function("Attack","Ruleset","activationChoices","D20RollModificationField",`return class extends Attack {_buildAttackConfig(process,config,formData,index){${native}}}`)(Attack,Ruleset,activationChoices,{combineFields:(_source,paths)=>{effectPaths=paths;return {};}});
 CONFIG.Dice.D20Roll={mergeOptions:(a,b)=>({...a,...b}),ADV_MODE:{NORMAL:0}};
 const {attack}=fixture(),doc=Object.assign(new Builder(),attack);
 const roll={options:{advantage:true}},process={ability:"dex"};doc._buildAttackConfig(process,roll,new Map([["legacy2.bonus","4"],["legacy2.vantagens","2"],["legacy2.desvantagens","1"]]),0);
 assert.equal(roll.data.mod,6);assert.equal(roll.data.bonus,7);assert.equal(roll.data.jj2ManualBonus,4);assert.equal(roll.parts.filter(p=>p==="@jj2ManualBonus").length,1);
 assert.equal(roll.options.advantage,false);assert.equal(roll.data.legacyAdv,1);
 assert.equal(roll.options.ability,"dex");assert.equal(roll.data.roll.ability,"str");assert.equal(effectPaths[0],"abilities.str.attack.roll");
});
test("default player and NPC weapons use their principal attribute, halve odd values down and keep every additional bonus",()=>{
 CONFIG.DND5E.abilities.wis={label:"Sabedoria"};
 for(const type of ["character","npc"]){
  const {actor,attack}=fixture(type);attack.attack.flat=false;attack.attack.ability="";attack.ability="str";
  actor.system.abilities.wis={value:11,mod:0};
  if(type==="character")actor.itemTypes.class=[{getFlag:()=>({atributoPrincipal:"wis"})}];
  else actor.items.push({id:"archetype",type:"archetype",system:{pesos:{wis:12}}});
  const roll=attack.getAttackData({situational:4,legacy2:{vantagens:2,desvantagens:1}});
  assert.equal(roll.data.mod,5);
  assert.equal(roll.parts.reduce((sum,key)=>sum+Number(roll.data[key.slice(1)]),0),23);
  const view=activationContext(attack);
  assert.equal(view.ability,"wis");assert.equal(view.abilityValue,5);assert.equal(view.halfAttackAttribute,true);
  assert.equal(actor.system.abilities.wis.value,11,"full attributes remain available to damage and other rolls");
 }
});
test("spell and feature attacks use half the principal for players and NPCs despite old configured attributes",()=>{
 CONFIG.DND5E.abilities.wis={label:"Sabedoria"};
 for (const actorType of ["character","npc"]) for (const itemType of ["spell","feat"]) {
  const {actor,attack}=fixture(actorType);
  attack.item.type=itemType;attack.attack.flat=false;attack.attack.ability="spellcasting";
  actor.system.abilities.wis={value:11,mod:0};
  if(actorType==="character")actor.itemTypes.class=[{getFlag:()=>({atributoPrincipal:"wis"})}];
  else actor.items.push({id:"archetype",type:"archetype",system:{pesos:{wis:12}}});
  const data=attack.getAttackData({ability:"dex"}).data;
  const view=activationContext(attack,{ability:"dex"});
  assert.equal(data.mod,5);assert.equal(data.roll.ability,"wis");
  assert.equal(view.ability,"dex");assert.equal(view.abilityLabel,"Sabedoria");
  assert.equal(view.abilityValue,5);assert.equal(view.halfAttackAttribute,true);
 }
});
test("activities with an explicitly absent attack attribute still omit the attribute term",()=>{
 const {attack}=fixture("character");attack.attack.flat=false;attack.attack.ability="none";
 const roll=attack.getAttackData({ability:"dex"});
 const view=activationContext(attack,{ability:"dex"});
 assert.equal(roll.data.roll.ability,null);assert(!roll.parts.includes("@mod"));
 assert.equal(view.abilityValue,0);assert.equal(view.abilityLabel,"Sem atributo");assert.equal(view.halfAttackAttribute,false);
});
test("direct chat attacks offer the principal first even when it is outside the weapon's old native attribute list",()=>{
 const source=readFileSync(new URL("../module/documents/activity/attack.mjs",import.meta.url),"utf8");
 const body=source.match(/_getAbilityOptions\(\) \{([\s\S]*?)\n  \}/)[1];
 const options=new Function("Ruleset","_loc",`return function(){${body}}`)(Ruleset,key=>key);
 for(const type of ["character","npc"]){
  const {actor,attack}=fixture(type);attack.attack={ability:"",abilities:new Set(["str","dex"])};
  actor.system.abilities.wis={value:11,mod:0};
  if(type==="character")actor.itemTypes.class=[{getFlag:()=>({atributoPrincipal:"wis"})}];
  else actor.items.push({id:"archetype",type:"archetype",system:{pesos:{wis:12}}});
  assert.equal(options.call(attack)[0].value,"wis");
  assert.equal(options.call(attack).filter(o=>o.value==="wis").length,1);
 }
});
test("1.0 NPC and deliberately flat player attacks retain their fixed attack path",()=>{
 const get=game.settings.get;game.settings.get=()=>"1.0";
 try{const {attack}=fixture(),roll=attack.getAttackData();assert.deepEqual(roll.parts,["@toHit"]);assert.equal(roll.data.toHit,7);}finally{game.settings.get=get;}
 const {attack}=fixture("character");assert.deepEqual(attack.getAttackData().parts,["@toHit"]);assert.equal(activationContext(attack).abilityValue,0);
});
test("NPC values clamp before derived rolls and preserve the original source data",()=>{
 assert.equal(typeof attributes.prepareNpc2Abilities,"function");
 const values={str:15,dex:12,con:0,int:Infinity,wis:4.9,cha:18},actor={system:{legacy2:{},abilities:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{value,_source:{value}}]))}};
 attributes.prepareNpc2Abilities(actor);
 assert.deepEqual(Object.fromEntries(Object.entries(actor.system.abilities).map(([key,v])=>[key,v.value])),{str:12,dex:12,con:1,int:1,wis:4,cha:12});
 assert.equal(actor.system.abilities.str._source.value,15);
});
test("NPC preparation precedes native roll data/ability calculation and remains dormant in 1.0",()=>{
 const native=readFileSync(new URL("../module/data/actor/npc.mjs",import.meta.url),"utf8");
 const prefix=native.match(/prepareDerivedData\(\) \{([\s\S]*?)\n    this.prepareCurrency\(\);/)[1];
 const run=new Function("Ruleset","prepareNpc2Abilities","prepareElementalConstitutionDebt",prefix);
 const make=()=>{const actor={system:{legacy2:{},abilities:{str:{value:18,_source:{value:18}}}},getRollData(){return {str:this.system.abilities.str.value};},getOriginalStats:()=>({})};
  return {parent:actor,prepareAbilities({rollData}){this.seen=rollData.str;}};};
 const v2=make();run.call(v2,Ruleset,attributes.prepareNpc2Abilities,prepareElementalConstitutionDebt);assert.equal(v2.seen,12);
 const get=game.settings.get;game.settings.get=()=>"1.0";
 try{const v1=make();run.call(v1,Ruleset,attributes.prepareNpc2Abilities,prepareElementalConstitutionDebt);assert.equal(v1.seen,18);}finally{game.settings.get=get;}
});

test('NPC attack cards and native roll terms apply automatic cultivation proficiency exactly once',()=>{for(let level=1;level<=30;level++)for(const type of ['weapon','feat','spell']){const {actor,attack}=fixture();actor.system.legacy2.nd=String(level);actor.system.legacy2.armas={};attack.item.type=type;const rank=level>=16?4:level>=11?3:level>=6?2:1,bonus=Ruleset.rankBonus(rank);const roll=attack.getAttackData({ability:'str'});assert.equal(roll.data.legacyRank??0,bonus);assert.equal(roll.parts.filter(p=>p==='@legacyRank').length,bonus?1:0);assert.equal(activationContext(attack,{ability:'str'}).skillValue,bonus);}});
