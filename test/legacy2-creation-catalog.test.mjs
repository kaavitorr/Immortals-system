import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as Filter from "../module/filter.mjs";
const catalog = await import("../module/applications/actor/creation/creation-catalog-2.mjs").catch(()=>({}));
test("creation classifies real customization feats by saved section or compendium folder",()=>{
  assert.equal(typeof catalog.creationCustomizationCategory,"function");
  assert.equal(catalog.creationCustomizationCategory({type:"feat",flags:{"Immortals-system":{featureSection:"jj-flaws"}}}),"jj-flaws");
  assert.equal(catalog.creationCustomizationCategory({type:"feat",folder:{name:"Peculiaridades"}}),null);
  assert.equal(catalog.creationCustomizationCategory({type:"feat",folder:{name:"Desvantagens"}}),null);
  assert.equal(catalog.creationCustomizationCategory({type:"spell",folder:{name:"Defeitos"}}),null);
  assert.equal(catalog.creationCustomizationCategory({type:"feat",name:"Uma habilidade qualquer"}),null);
});
test("missing optional content still provides Cultivador and the authored backgrounds",async()=>{
  assert.equal(typeof catalog.loadCreationCatalog,"function");
  globalThis.game={packs:new Map(),items:[],settings:{get:()=>({})}};
  const result=await catalog.loadCreationCatalog();
  assert.deepEqual(result.species,[]);assert.deepEqual(result.styles.map(item=>item.name),["Cultivador"]);assert.equal(result.backgrounds.length,23);
  assert.equal(result.graph.porNome.size,67);
  assert.deepEqual(Object.keys(result.customization),["jj-flaws"]);
});

test("legacy creation references recover from missing-pack errors using the current source",async()=>{
  const calls=[],current="Compendium.jujutsu-compendium.geral-2-0.Item.granted",doc={uuid:current,type:"feat"};
  globalThis.fromUuid=async uuid=>{calls.push(uuid);if(uuid===current)return doc;throw new Error("Unknown compendium");};
  assert.equal(await catalog.resolveCreationDocument("Compendium.hunter-legacy-module.hl-geral.Item.granted"),doc);
  assert.equal(calls.length,2);
  await assert.rejects(catalog.resolveCreationDocument("Item.broken"),/Unknown compendium/);
});

test("authored backgrounds resolve before legacy aliases, while saved user edits take precedence",async()=>{
 const {backgroundDocuments}=await import("../module/systems/wuxia-backgrounds.mjs"),bg=backgroundDocuments().find(d=>d.type==="background"),uuid="Compendium.Immortals-system.geral.Item."+bg._id;
 globalThis.fromUuid=async()=>null;const fallback=await catalog.resolveCreationDocument(uuid);assert.equal(fallback.name,bg.name);assert.equal(fallback.uuid,uuid);
 const edited={...bg,name:"Editado pelo mestre",uuid};globalThis.fromUuid=async()=>edited;assert.equal(await catalog.resolveCreationDocument(uuid),edited);
 const pack={documentName:"Item",visible:true,getDocuments:async()=>[edited],getIndex:async()=>[{_id:bg._id,type:"background"}],getDocument:async()=>edited};globalThis.game={packs:new Map([["Immortals-system.geral",pack]]),items:[],settings:{get:()=>({})}};
 const result=await catalog.loadCreationCatalog();assert.equal(result.backgrounds.length,23);assert.equal(result.backgrounds.find(d=>d.uuid===uuid),edited);
});

test("creation ignores retired categories in saved flags and legacy compendium folders", async()=>{
  const removed=["jj-peculiarities","jj-variant-penalties","jj-legendary-modifiers"];
  const names=["Peculiaridades","Penalidades Variantes","Modificadores Lendários"];
  const docs=removed.map((id,i)=>({type:"feat",uuid:"Item.retired"+i,name:names[i],folder:{name:names[i]},flags:{"Immortals-system":{featureSection:id}}}));
  for(const doc of docs){
    assert.equal(catalog.creationCustomizationCategory(doc),null);
    assert.equal(catalog.creationCustomizationCategory({...doc,folder:{name:"Defeitos"}}),null);
    assert.equal(catalog.creationCustomizationCategory({type:"feat",folder:doc.folder}),null);
  }
  globalThis.game={packs:new Map([["jujutsu-compendium.geral-2-0",{visible:true,getDocuments:async()=>docs}]]),items:[],settings:{get:()=>({})}};
  const result=await catalog.loadCreationCatalog();
  assert.deepEqual(Object.keys(result.customization),["jj-flaws"]);
  assert.deepEqual(result.customization["jj-flaws"],[]);
});

test("native backgrounds and flaws survive unrelated pack or item failures", async t => {
  t.mock.method(console, "warn", () => {});
  const background = { _id: "known", uuid: "Compendium.Immortals-system.geral.Item.known", type: "background", name: "Antecedente do mundo" };
  const flaw = { _id: "flaw", uuid: "Compendium.Immortals-system.geral.Item.flaw", type: "feat", name: "Defeito do mundo", folder: "defeitos" };
  const hiddenIndex = t.mock.fn();
  const pack = { documentName: "Item", collection: "Immortals-system.geral",
    folders: new Map([["defeitos", { name: "Defeitos" }]]),
    async getIndex() { return new Map([["known", background], ["flaw", flaw], ["broken", { _id: "broken", type: "background" }]]); },
    async getDocument(id) { if (id === "broken") throw new Error("Corrupted item"); return id === "known" ? background : flaw; },
    async getDocuments() { throw new Error("Corrupted bulk read"); }
  };
  globalThis.game = { packs: new Map([[pack.collection, pack], ["bad.pack", { documentName: "Item", collection: "bad.pack",
    async getIndex() { throw new Error("Pack offline"); } }], ["secret.pack", { documentName: "Item", visible: false,
    getIndex: hiddenIndex }]]), items: [], settings: { get: () => ({}) } };
  const result = await catalog.loadCreationCatalog();
  assert.ok(result.backgrounds.includes(background));
  assert.equal(result.backgrounds.length, 24);
  assert.deepEqual(result.customization["jj-flaws"], [flaw]);
  assert.equal(result.graph.porNome.size, 67);
  assert.equal(hiddenIndex.mock.callCount(), 0);
});

test("a missing legacy alias is reported as an unavailable compendium item", async () => {
  globalThis.fromUuid = async () => { throw new Error("Unknown compendium"); };
  assert.equal(await catalog.resolveCreationDocument("Compendium.legacy.pack.Item.missing"), null);
});

test("nested Defeitos remain eligible while conflicting talent or species flags take precedence", () => {
  const folders = new Map([
    ["defects", { name: "Defeitos" }], ["three", { name: "3 Pontos", folder: "defects" }]
  ]);
  const flaw = { type: "feat", folder: "three" };
  assert.equal(catalog.creationCustomizationCategory(flaw, folders), "jj-flaws");
  assert.equal(catalog.creationCustomizationCategory({ type: "feat", folder: { name: "3 Pontos", folder: folders.get("defects") } }), "jj-flaws");
  for (const flag of ["talentoQi", "especializacao", "speciesFeature"]) {
    const invalid = { ...flaw, flags: { "Immortals-system": { [flag]: true, featureSection: "jj-flaws" } } };
    assert.equal(catalog.creationCustomizationCategory(invalid, folders), null);
  }
});

test("the catalog exposes real species and nested defects from the native pack without restoring legacy origins", async () => {
  const native = { _id: "demon", uuid: "Compendium.Immortals-system.geral.Item.demon", type: "race", name: "Demônio" };
  const nested = { _id: "f1", uuid: "Compendium.Immortals-system.geral.Item.f1", type: "feat", name: "Desvantagem física", folder: "three" };
  const legacy = { _id: "old", uuid: "Compendium.jujutsu-compendium.geral-2-0.Item.old", type: "race", name: "Anomalia - Antiga" };
  const importedOrigin = { ...legacy, uuid: "Item.origin", _stats: { compendiumSource: legacy.uuid } };
  const customSpecies = { uuid: "Item.homebrew", type: "race", name: "Espécie do mundo" };
  const pack = (collection, docs) => ({ collection, visible: true, documentName: "Item",
    folders: new Map([["three", { name: "3 Pontos", folder: "defects" }], ["defects", { name: "Defeitos" }]]),
    getIndex: async () => docs, getDocument: async id => docs.find(doc => doc._id === id), getDocuments: async () => docs });
  globalThis.game = { packs: new Map([
    ["Immortals-system.geral", pack("Immortals-system.geral", [native, nested])],
    ["jujutsu-compendium.geral-2-0", pack("jujutsu-compendium.geral-2-0", [legacy])]
  ]), items: [customSpecies, importedOrigin], settings: { get: () => ({}) } };
  const loaded = await catalog.loadCreationCatalog();
  assert.deepEqual(loaded.species, [native, customSpecies]);
  assert.deepEqual(loaded.customization["jj-flaws"], [nested]);
});

const browserSource = readFileSync(new URL("../module/applications/compendium-browser.mjs", import.meta.url), "utf8");
const browserMethod = name => browserSource.match(new RegExp(`^  static async ${name}\\([\\s\\S]+?^  }`, "m"))[0];

test("the native compendium browser keeps healthy results and never requests the derived UUID from a pack", async t => {
  t.mock.method(console, "warn", () => {});
  const item = { _id: "f1", uuid: "Compendium.world.defeitos.Item.f1", type: "feat", name: "Defeito" };
  const pack = (collection, getIndex) => ({ collection, visible: true, metadata: { type: "Item" }, getIndex });
  const packs = [pack("world.broken", async () => { throw new Error("Bad index"); }),
    pack("world.defeitos", async ({ fields }) => {
      assert.ok(!fields.includes("uuid"));
      return [item, { ...item, uuid: "Compendium.world.defeitos.Item.f2" }];
    })];
  const oldFoundry = globalThis.foundry;
  globalThis.foundry = { utils: { getProperty: (obj, path) => path.split(".").reduce((value, key) => value?.[key], obj),
    getType: value => Array.isArray(value) ? "Array" : "Undefined" } };
  t.after(() => { globalThis.foundry = oldFoundry; });
  const fetch = new Function("game", "foundry", "Filter", "CompendiumBrowserSettingsConfig",
    `return class {${browserMethod("fetch")}}.fetch`)(
    { packs, i18n: { lang: "pt-BR" } }, globalThis.foundry, Filter, { collateSources: () => new Set(packs.map(p => p.collection)) }
  );
  const result = await fetch({ metadata: { name: "Item" } }, { types: new Set(["feat"]), filters: [{ k: "uuid", o: "in", v: [item.uuid] }] });
  assert.deepEqual(result, [item]);
});

test("the native picker rejects when its initial render fails instead of waiting forever for close", async () => {
  const failing = class {
    addEventListener() {}
    async render() { throw new Error("Não foi possível renderizar o seletor"); }
  };
  const select = new Function("CompendiumBrowser", `return class {${browserMethod("select")}}.select`)(failing);
  await assert.rejects(select(), /Não foi possível renderizar/);
});
