import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { migrateSystemFlags, systemFlags, systemFlagPath } from "../module/systems/system-flags.mjs";
import SystemFlagsMixin from "../module/documents/mixins/flags.mjs";
import DependentDocumentMixin from "../module/documents/mixins/dependent.mjs";

const scope = "Immortals-system";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8").replaceAll("\r", "");
const effects = read("module/documents/active-effect.mjs");
const getter = (source, pattern) => source.match(pattern)[0];
const setProperty = (obj, path, value) => {
  const keys = path.split("."), last = keys.pop();
  for (const key of keys) obj = obj[key] ??= {};
  obj[last] = value;
};
const foundry = globalThis.foundry = {abstract: {DataModel: class {}}, utils: {
  deepClone: structuredClone,
  setProperty,
  getProperty: (obj, key) => key.split(".").reduce((value, part) => value?.[part], obj),
  expandObject: data => {
    const result = {};
    for (const [key, value] of Object.entries(data)) setProperty(result, key, value);
    return result;
  },
  mergeObject(target, data) {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === "object") this.mergeObject(target[key] ??= {}, value);
      else target[key] = value;
    }
    return target;
  }
}};
class Base {
  static migrateData(source) { return source; }
  _initializeSource(source) { return source; }
  prepareData() {}
  _onDelete() {}
  update(data) { return data; }
  async setFlag(namespace, key, value) {
    assert.equal(namespace, scope);
    return this.update({flags: {[namespace]: {[key]: value}}});
  }
}

test("only the serialized-data adapter can refer to the historical namespace", () => {
  const files = ["dnd5e.mjs", "system.json"];
  for (const folder of ["module","templates","packs/_source"]) {
    for (const file of readdirSync(new URL("../" + folder, import.meta.url), {recursive:true})) {
      if (/\.(?:[cm]?js|html|hbs|json|ya?ml)$/.test(file)) files.push(folder + "/" + file.replaceAll("\\","/"));
    }
  }
  assert.deepEqual(files.filter(file => /JujutsuLegacy/i.test(read(file))), ["module/systems/system-flags.mjs"]);
  assert.equal(read("module/systems/system-flags.mjs").match(/JujutsuLegacy/g).length, 1);
});

test("historical data is imported once without replacing native false, zero, or unrelated flags", () => {
  const source = {flags: {core:{x:1}, JujutsuLegacy:{a:true,b:9,c:"kept"}, [scope]:{a:false,b:0}}};
  const before = structuredClone(source);
  assert.equal(systemFlags(source).a, false);
  assert.deepEqual(source, before);
  assert.deepEqual(SystemFlagsMixin(Base).migrateData(source).flags, {core:{x:1},[scope]:{a:false,b:0,c:"kept"}});
  const snapshot = structuredClone(source);
  assert.deepEqual(migrateSystemFlags(source), snapshot);
  assert.deepEqual(migrateSystemFlags({}), {});
});

test("portrait controls on classic and new sheets submit only a native flag", async () => {
  const code = getter(read("module/applications/actor/api/base-actor-sheet.mjs"),
    /    this\.element\.querySelectorAll\("input\[data-flag-path\]"\)\.forEach\(input => \{[\s\S]+?\n    \}\);/);
  for (const name of ["character-sidebar","npc-header","character-header-hunter-2","npc-header-2","character-sidebar-ruptura"]) {
    const flagPath = read("templates/actors/"+name+".hbs").match(/data-flag-path="([^"]+)"/)[1];
    let onChange, pending;
    const input = {dataset:{flagPath},checked:true,addEventListener:(_, fn) => onChange=fn};
    const actor = {setFlag(...args) { pending = new Base().setFlag(...args); }};
    new Function(code).call({actor,element:{querySelectorAll:()=>[input]}});
    onChange({stopImmediatePropagation(){}});
    assert.deepEqual(await pending,{flags:{[scope]:{showTokenPortrait:true}}});
  }
});

test("dependent effects register and unregister the same UUID", () => {
  const calls = [];
  globalThis.dnd5e = {registry:{dependents:{track:id=>calls.push(["add",id]),untrack:id=>calls.push(["remove",id])}}};
  const doc = new (DependentDocumentMixin(Base))();
  doc.uuid = "Item.one";
  doc.flags = {[scope]:{dependentOn:"ActiveEffect.x"}};
  doc.prepareData();
  doc._onDelete();
  assert.deepEqual(calls,[["add","ActiveEffect.x"],["remove","ActiveEffect.x"]]);
});

test("enchantments and V14 effect paths normalize before use", () => {
  const init = getter(effects, /  _initializeSource\(data, options=\{\}\) \{[\s\S]+?\n  \}/);
  const migrate = getter(effects, /  static migrateData\([\s\S]+?\n  \}/);
  const Effect = new Function("Base","foundry","migrateSystemFlags","systemFlagPath",
    "return class extends Base { "+init+" "+migrate+" }")(Base,foundry,migrateSystemFlags,systemFlagPath);
  for (const key of [scope,"JujutsuLegacy"]) {
    const data = new Effect()._initializeSource({flags:{[key]:{type:"enchantment",dependentOn:"A"}}});
    assert.equal(data.type,"enchantment");
    assert.deepEqual(data.flags,{[scope]:{dependentOn:"A",persistSourceMigration:true}});
  }
  for (const changes of [{changes:[{key:"flags.JujutsuLegacy.initiativeAdv"}]},
    {system:{changes:[{key:"flags.JujutsuLegacy.initiativeAdv"}]}}]) {
    const data=Effect.migrateData(changes);
    assert.equal((data.system??data).changes[0].key,"flags.Immortals-system.initiativeAdv");
  }
  assert.equal(systemFlagPath("flags.core.foo"),"flags.core.foo");
});

test("typed flags and custom preferences survive user preparation and use the same scope", async () => {
  class Model {
    static schema = new Set(["creation"]);
    constructor(data) { this.creation = data.creation; delete data.custom; }
    updateSource(changes, options) { assert.equal(options.dryRun,true); return changes; }
  }
  class User extends SystemFlagsMixin(Base) { get _systemFlagsDataModel() {return Model;} }
  const user = new User();
  user._source = {flags:{[scope]:{creation:{scrollExplanation:"reference"},custom:12}}};
  user.flags = structuredClone(user._source.flags);
  user.prepareData();
  assert(user.flags[scope] instanceof Model);
  assert.equal(user.flags[scope].custom,12);
  assert.equal(user._source.flags[scope].custom,12);
  assert.deepEqual(await user.setFlag(scope,"creation.scrollExplanation","inline"),
    {flags:{[scope]:{creation:{scrollExplanation:"inline"}}}});
  assert.deepEqual(await user.setFlag(scope,"custom",0), {flags:{[scope]:{custom:0}}});
});

test("concentration preserves scaling, spell level and the originating item", () => {
  const get = getter(read("module/documents/actor/actor.mjs"), /  get concentration\(\) \{[\s\S]+?\n  \}/);
  const make = getter(effects,/  static createConcentrationEffectData\([\s\S]+?\n  \}/);
  const C = new Function("CONFIG","_loc","foundry","return class { "+get+" "+make+" }")(
    {statusEffects:{focus:{id:"focus"}},specialStatusEffects:{CONCENTRATING:"focus"}},x=>x,foundry);
  const actor = new C();
  actor._lazy = {};
  actor.system = {attributes:{concentration:{limit:1}}};
  const item = {id:"item1",name:"Teste",type:"spell",isEmbedded:true,actor,system:{level:3}};
  actor.items = new Map([[item.id,item]]);
  const data = C.createConcentrationEffectData({item,duration:{concentration:true,getEffectData:()=>({})}},
    {flags:{[scope]:{scaling:2}}});
  assert.equal(data.flags[scope].scaling,2);
  assert.equal(data.flags[scope].spellLevel,3);
  actor.effects = [{active:true,statuses:new Set(data.statuses),getFlag:(s,k)=>data.flags[s]?.[k]}];
  assert.equal(actor.concentration.effects.size,1);
  assert(actor.concentration.items.has(item));
});

test("chat usage and bastion migration read and clear the original fields", () => {
  const method = getter(read("module/migration.mjs"), /export function migrateMessageData\([\s\S]*?\n\}/);
  const migrate = new Function("foundry","migrateSystemFlags","_del","_replace",
    "return "+method.slice(7))(foundry,migrateSystemFlags,null,x=>x);
  for (const key of ["dnd5e","JujutsuLegacy",scope]) {
    const usage = migrate({type:"base",flags:{[key]:{use:{spellLevel:4,consumed:{hp:2}}}}});
    assert.equal(usage.system.level,4);
    assert.equal(usage.system.deltas.hp,2);
    const bastion = migrate({type:"base",flags:{[key]:{bastion:{orders:[]}}}});
    assert.equal(bastion.type,"bastionTurn");
    assert.equal(bastion["flags."+(key==="dnd5e"?key:scope)+".bastion"],null);
  }
});
