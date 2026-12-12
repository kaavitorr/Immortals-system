import assert from "node:assert/strict";
import { test } from "node:test";
globalThis.document={querySelector:()=>true,createElement:()=>({}),head:{append(){}}};
class ApplicationBoundary {
  static _maxZ=100;
  constructor(options={}) { this.options=options;this.id=options.id??"creation";this.element={querySelectorAll:()=>[]}; }
  async _prepareContext(){return {};}
  _onRender(){}
  async render(){this.renders=(this.renders??0)+1;return this;}
  async close(){this.closed=true;return this;}
}
globalThis.foundry={applications:{api:{ApplicationV2:ApplicationBoundary,HandlebarsApplicationMixin:C=>C},ux:{TextEditor:{implementation:{enrichHTML:async html=>html}}}}};
globalThis.game={settings:{get:()=>"2.0"},packs:new Map(),items:[],user:{id:"me"}};
globalThis.CONFIG={};
const {default:Creation}=await import("../module/applications/actor/creation/character-creation-2.mjs");
const actor=id=>({id,name:"Inicial",type:"character",isOwner:true,items:[],getFlag(){},sheet:{render(){}}});
test("forward navigation validates the previous stage instead of skipping required choices",()=>{
  const app=new Creation(actor("navigation"));app.catalog={species:[],styles:[],graph:{porNome:new Map()},customization:{}};
  app.changeStep(1);assert.equal(app.draft.step,0);assert(app.errors.length>0);
});
test("closing directly captures unblurred inputs and resumes the same local draft without actor writes",async()=>{
  const a=actor("resume"),app=new Creation(a);
  app.element={querySelectorAll:()=>[{dataset:{creationField:"name"},value:"Nome editado"}]};
  await app.close();
  assert.equal(a.name,"Inicial");
  const resumed=new Creation(a);assert.equal(resumed.draft.name,"Nome editado");
});
test("unblurred physical fields and the current step survive reload in the same world, user, and tab", async t => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const values = new Map();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key)
  } });
  game.world = { id: "wuxia" };
  t.after(() => {
    delete game.world;
    if (originalStorage) Object.defineProperty(globalThis, "sessionStorage", originalStorage);
    else delete globalThis.sessionStorage;
  });

  const app = new Creation(actor("persistent-draft"));
  app.draft.step = 2;
  const events = new Map();
  const field = { dataset: { creationField: "physical.hair" }, value: "", addEventListener: (name, fn) => events.set(name, fn) };
  app.element = { style: {}, querySelector: () => null, querySelectorAll: selector => selector === "[data-creation-field]" ? [field] : [] };
  app._onRender({}, {});
  field.value = "Preto";
  events.get("input")();
  assert.equal(app.renders, undefined);

  const resumed = new Creation(actor("persistent-draft"));
  assert.equal(resumed.draft.step, 2);
  assert.equal(resumed.draft.physical.hair, "Preto");
  game.world.id = "different-world";
  assert.equal(new Creation(actor("persistent-draft")).draft.physical.hair, "");
  game.world.id = "wuxia";
  await resumed.close({ completed: true });
  assert.equal(new Creation(actor("persistent-draft")).draft.step, 0);
  assert.equal(values.size, 0);
});
test("a pending finish cannot be closed halfway through its native transaction",async()=>{
  const app=new Creation(actor("busy"));app.busy=true;
  await app.close();assert.equal(app.closed,undefined);
  app.busy=false;await app.close();assert.equal(app.closed,true);
});
test("creator instances have unique IDs when multiple actors are created",()=>{
  assert.notEqual(new Creation(actor("first")).id,new Creation(actor("second")).id);
});
test("native image picker and portrait copying edit the draft while actor images remain untouched",()=>{
  let picker;
  foundry.applications.apps={FilePicker:{implementation:class{constructor(options){picker=options;}browse(){}}}};
  const a={...actor("images"),img:"old.webp",prototypeToken:{texture:{src:"old-token.webp"}}},app=new Creation(a);
  app.pickImage("img");assert.equal(picker.type,"image");assert.equal(picker.current,"old.webp");picker.callback("new.webp");
  Creation.onCopyPortrait.call(app);assert.equal(app.draft.tokenImg,"new.webp");assert.equal(a.img,"old.webp");assert.equal(a.prototypeToken.texture.src,"old-token.webp");
});
test("customization keeps Defeitos unique and rejects the removed Jujutsu groups",async()=>{
  const app=new Creation(actor("customization"));app.catalog={customization:Object.fromEntries(Object.keys(app.draft.customization).map(k=>[k,[]]))};
  const doc={uuid:"Item.custom",name:"Defeito de teste",type:"feat",folder:{name:"Defeitos"}};
  await app.addCustomization(doc,"jj-flaws");await app.addCustomization(doc,"jj-flaws");
  for(const id of ["jj-peculiarities","jj-variant-penalties","jj-legendary-modifiers"]) {
    await app.addCustomization(doc,id);
    assert.equal(app.draft.customization[id],undefined);
  }
  assert.deepEqual(app.draft.customization["jj-flaws"],[doc.uuid]);
});

test("the Defeitos picker only lists classified items and never imports a talent returned by it", async t => {
  const app = new Creation(actor("defect-picker"));
  const flaw = { uuid: "Compendium.world.defeitos.Item.f1", type: "feat", name: "Defeito", folder: { name: "Defeitos" } };
  const talent = { uuid: "Compendium.world.talentos.Item.t1", type: "feat", name: "Talento", flags: { "Immortals-system": { talentoQi: { id: "t1" } } } };
  app.catalog = { customization: { "jj-flaws": [flaw] } };
  const old = [game.dnd5e, globalThis.fromUuid, globalThis.ui];
  t.after(() => { [game.dnd5e, globalThis.fromUuid, globalThis.ui] = old; });
  const warn = t.mock.fn(), error = t.mock.fn();
  globalThis.ui = { notifications: { warn, error } };
  globalThis.fromUuid = async () => talent;
  game.dnd5e = { applications: { CompendiumBrowser: { selectOne: async ({ filters }) => {
    assert.deepEqual(filters.locked.arbitrary, [{ k: "uuid", o: "in", v: [flaw.uuid] }]);
    return talent.uuid;
  } } } };
  const target = { dataset: { category: "jj-flaws" } };
  await Creation.onBrowseCustomization.call(app, {}, target);
  assert.deepEqual(app.draft.customization["jj-flaws"], []);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(app.catalog.customization["jj-flaws"], [flaw]);

  t.mock.method(console, "warn", () => {});
  game.dnd5e.applications.CompendiumBrowser.selectOne = async () => { throw new Error("Falha de teste"); };
  await Creation.onBrowseCustomization.call(app, {}, target);
  assert.equal(error.mock.callCount(), 1);
});

test("the async drop captures unblurred physical input, and an already closed creator ignores it", async t => {
  const app = new Creation(actor("defect-drop"));
  const flaw = { uuid: "Compendium.world.defeitos.Item.f1", type: "feat", name: "Defeito", folder: { name: "Defeitos" } };
  app.catalog = { customization: { "jj-flaws": [] } };
  const old = globalThis.fromUuid;
  const editor = foundry.applications.ux.TextEditor.implementation;
  const oldDrag = editor.getDragEventData;
  t.after(() => { globalThis.fromUuid = old; editor.getDragEventData = oldDrag; });
  editor.getDragEventData = () => ({ type: "Item", uuid: flaw.uuid });
  const field = { dataset: { creationField: "physical.hair" }, value: "" };
  app.element.querySelectorAll = () => [field];
  const zone = { classList: { remove() {} }, dataset: { creationDrop: "jj-flaws" } };
  let resolve;
  globalThis.fromUuid = () => new Promise(accept => { resolve = accept; });
  const first = app.onDrop({ preventDefault() {} }, zone);
  field.value = "Preto";
  resolve(flaw);
  await first;
  assert.equal(app.draft.physical.hair, "Preto");
  assert.deepEqual(app.draft.customization["jj-flaws"], [flaw.uuid]);
  const second = app.onDrop({ preventDefault() {} }, zone);
  app.creationClosed = true;
  resolve({ ...flaw, uuid: "Compendium.world.defeitos.Item.f2" });
  await second;
  assert.deepEqual(app.draft.customization["jj-flaws"], [flaw.uuid]);
});

// Exercise the actual Finish handler, with the completion service as its boundary.
const finishWith = commit => new Function("validateCreation","commitCreation","resolveCreationDocument",
  `return ({${Creation.onFinish.toString()}}).onFinish;`)(()=>[],commit,async()=>null);
test("Finish restores the fullscreen creator when advancement choices are cancelled",async()=>{
  const app=new Creation(actor("cancel-advancement"));app.catalog={};app.element.style={};
  const original=structuredClone(app.draft);
  await finishWith(async(a,draft)=>{
    assert.equal(a,app.actor);assert.notEqual(draft,app.draft);
    assert.equal(app.element.style.visibility,"hidden");assert.equal(app.busy,true);return null;
  }).call(app);
  assert.equal(app.busy,false);assert.equal(app.closed,undefined);assert.equal(app.element.style.visibility,"");
  assert.deepEqual(app.draft,original);
});
test("Finish closes and notifies only after completion succeeds",async()=>{
  const app=new Creation(actor("finish-advancement"));app.catalog={};app.element.style={};let notices=0;
  globalThis.ui={notifications:{info(){notices++;}}};
  await finishWith(async()=>({actor:{},create:[]})).call(app);
  assert.equal(app.busy,false);assert.equal(app.closed,true);assert.equal(notices,1);
});
test("Finish restores visibility and allows retry after a completion error",async()=>{
  const app=new Creation(actor("fail-advancement"));app.catalog={};app.element.style={};
  await finishWith(async()=>{throw new Error("Benefício indisponível");}).call(app);
  assert.equal(app.busy,false);assert.equal(app.closed,undefined);assert.equal(app.element.style.visibility,"");
  assert.equal(app.errors[0].message,"Benefício indisponível");
});

test("the embedded tree uses the creator's local choices and inspects future and cross-category requirements",async()=>{
  const {carregarGrafo}=await import("../module/systems/especializacoes-2.mjs");
  const docs=[["Base","Proezas Físicas",[]],["Futura","Proezas Físicas",["Base","10º nível de personagem"]],["Cura","Energia Reversa",["Base"]]]
    .map(([name,categoria,requisitos],i)=>({name,uuid:`Item.graph${i}`,system:{},flags:{"Immortals-system":{especializacao:{categoria,requisitos,caminho:"Caminho"}}}}));
  game.packs=new Map([["jujutsu-compendium.geral-2-0",{getDocuments:async()=>docs}]]);
  const graph=await carregarGrafo(),app=new Creation(actor("tree"));
  const style={uuid:"Item.style",name:"Estilo",flags:{"Immortals-system":{legacy2:{espIniciais:2,atributoPrincipal:"str"}}}};
  app.catalog={graph,species:[],styles:[style],customization:Object.fromEntries(Object.keys(app.draft.customization).map(key=>[key,[]]))};
  app.draft.style=style.uuid;app.draft.primary="str";app.draft.step=1;app.category="Proezas Físicas";
  await Creation.DEFAULT_OPTIONS.actions.selecionar.call(app,{}, {dataset:{nome:"Futura"}});
  let context=await app._prepareContext({});assert.equal(context.tree.selecionado.nome,"Futura");assert.equal(context.tree.selecionado.canChoose,false);
  await Creation.DEFAULT_OPTIONS.actions.aprender.call(app,{}, {dataset:{nome:"Futura"}});assert.deepEqual(app.draft.specializations,[]);
  await Creation.DEFAULT_OPTIONS.actions.aprender.call(app,{}, {dataset:{nome:"Base"}});assert.deepEqual(app.draft.specializations,["Base"]);
  await Creation.DEFAULT_OPTIONS.actions.categoria.call(app,{}, {dataset:{categoria:"Energia Reversa"}});
  await Creation.DEFAULT_OPTIONS.actions.selecionar.call(app,{}, {dataset:{nome:"Cura"}});
  context=await app._prepareContext({});assert.equal(context.tree.requisitos[0].links[0].categoria,"Proezas Físicas");
  await Creation.DEFAULT_OPTIONS.actions.requisito.call(app,{}, {dataset:{nome:"Base"}});
  assert.equal(app.category,"Proezas Físicas");assert.equal(app.focus,"Base");assert.equal(app._focusMap,"Base");
  await Creation.DEFAULT_OPTIONS.actions.esquecer.call(app,{}, {dataset:{nome:"Base"}});assert.deepEqual(app.draft.specializations,[]);
  assert.equal(app.actor.items.length,0);
});

test("the actual Wuxia creator can select and clear a species and an optional background independently",async()=>{
  const bg=new class {
    get uuid(){return "Item.scholar";}
    get name(){return "Estudioso";}
    get img(){return "estudioso.webp";}
    get type(){return "background";}
    get system(){return {description:{value:"História"}};}
  }();
  const race = { uuid: "Item.demonio", name: "Demônio", img: "demonio.webp", type: "race", flags: { "Immortals-system": { species: { key: "demonio" } } } };
  game.items=[bg,race];game.packs=new Map();game.settings.get=(_scope,key)=>key==="rulesetVersion"?"2.0":key==="regraSalvaguarda"?true:{};
  const app=new Creation(actor("wuxia-context"));app.draft.abilities={str:4,dex:3,con:3,int:2,wis:2,cha:2};
  let context=await app._prepareContext({});assert.equal(context.style.name,"Cultivador");assert.equal(context.canAdvance,true);
  assert.equal(context.noBackground,true);assert.equal(context.backgroundCards.length,24);
  const card=context.backgroundCards.find(i=>i.uuid===bg.uuid);
  assert.deepEqual(card,{uuid:bg.uuid,name:bg.name,img:bg.img,selected:false});
  Creation.DEFAULT_OPTIONS.actions.background.call(app,{}, {dataset:{uuid:card.uuid}});context=await app._prepareContext({});
  assert.equal(app.draft.background,bg.uuid);assert.equal(context.background.name,"Estudioso");assert.equal(context.noBackground,false);
  const speciesCard = context.speciesGroups[0].cards.find(item => item.uuid === race.uuid);
  assert.ok(speciesCard && !speciesCard.selected);
  await Creation.DEFAULT_OPTIONS.actions.species.call(app, {}, { dataset: { uuid: speciesCard.uuid } });
  context = await app._prepareContext({});
  assert.equal(context.species.name, "Demônio");
  assert.equal(context.background.name, "Estudioso");
  Creation.DEFAULT_OPTIONS.actions.style.call(app,{}, {dataset:{uuid:"Item.lutador"}});assert.equal(app.draft.style,"Immortals.Cultivador");
  Creation.DEFAULT_OPTIONS.actions.background.call(app,{}, {dataset:{uuid:""}});assert.equal(app.draft.background,null);
  assert.equal(app.draft.species, race.uuid);
});

test("creator stops attribute increases at sixteen and permits redistribution",async()=>{
  game.items=[];game.packs=new Map();game.settings.get=(_scope,key)=>key==="rulesetVersion"?"2.0":key==="regraSalvaguarda"?true:{};
  const app=new Creation(actor("sixteen-points"));app.draft.abilities={str:4,dex:3,con:3,int:2,wis:2,cha:2};
  let context=await app._prepareContext({});
  assert.equal(context.orcamentoAtributos,16);assert.equal(context.attributesRemaining,0);
  assert(context.abilities.every(a=>a.increaseDisabled));assert.equal(context.canAdvance,true);
  Creation.onAbility.call(app,{}, {dataset:{key:"str",delta:"1"}});assert.equal(app.draft.abilities.str,4);
  Creation.onAbility.call(app,{}, {dataset:{key:"cha",delta:"-1"}});assert.equal(app.draft.abilities.cha,1);
  context=await app._prepareContext({});assert.equal(context.attributesRemaining,1);
  Creation.onAbility.call(app,{}, {dataset:{key:"str",delta:"1"}});assert.equal(app.draft.abilities.str,5);
  context=await app._prepareContext({});assert.equal(context.attributesRemaining,0);assert.equal(context.canAdvance,true);
});

test("a selected antecedent does not hide the missing attribute requirement",async()=>{
  game.items=[];game.packs=new Map();game.settings.get=(_scope,key)=>key==="rulesetVersion"?"2.0":key==="regraSalvaguarda"?true:{};
  const app=new Creation(actor("visible-validation"));
  await app._prepareContext({});
  app.draft.background=app.catalog.backgrounds[0].uuid;
  const context=await app._prepareContext({});
  assert.equal(context.canAdvance,false);
  assert(context.errors.some(error=>error.step===0&&error.message.includes("16 pontos de atributo")));
});

test("typing the final attribute enables the next step before blur and preserves focus",async t=>{
  game.items=[];game.packs=new Map();game.settings.get=(_scope,key)=>key==="rulesetVersion"?"2.0":key==="regraSalvaguarda"?true:{};
  const app=new Creation(actor("live-attribute"));
  app.draft.abilities={str:4,dex:3,con:3,int:2,wis:2,cha:1};
  const initial=await app._prepareContext({});
  assert.equal(initial.canAdvance,false);
  const listeners=new Map(),field={dataset:{creationField:"abilities.cha"},value:"1",
    addEventListener(type,handler){listeners.set(type,handler);}};
  const previousActive=document.activeElement;
  document.activeElement=field;
  t.after(()=>{document.activeElement=previousActive;});
  const advance={disabled:true},remaining={},spent={},hint={hidden:true},errors={replaceChildren(...items){this.items=items;}};
  const decrease={dataset:{key:"cha",delta:"-1"},disabled:true};
  const hooks={"[data-creation-advance]":advance,"[data-creation-errors]":errors,"[data-creation-hint]":hint,
    "[data-attributes-spent]":spent,"[data-attributes-remaining]":remaining};
  app.element={style:{},querySelectorAll:selector=>selector==="[data-creation-field]"?[field]
    :selector==='[data-action="ability"]'?[decrease]:[],querySelector:selector=>hooks[selector]};
  app._onRender(initial,{});
  field.value="";
  listeners.get("input")();
  assert.equal(field.value,"");
  assert.equal(advance.disabled,true);
  assert.match(errors.items[0].textContent,/16 pontos de atributo/);
  field.value="2";
  listeners.get("input")();
  assert.equal(app.draft.abilities.cha,2);
  assert.equal(advance.disabled,false);
  assert.equal(remaining.textContent,0);
  assert.equal(spent.textContent,16);
  assert.equal(decrease.disabled,false);
  assert.equal(errors.hidden,true);
  assert.equal(hint.hidden,false);
  assert.equal(document.activeElement,field);
  assert.equal(app.renders,undefined);
  assert.equal(app.actor.items.length,0);
});

test("an over-budget attribute allocation can be corrected with consecutive decreases",async()=>{
  game.items=[];game.packs=new Map();game.settings.get=(_scope,key)=>key==="rulesetVersion"?"2.0":key==="regraSalvaguarda"?true:{};
  const app=new Creation(actor("attribute-overage"));
  app.draft.abilities={str:6,dex:3,con:3,int:2,wis:2,cha:2};
  const initial=await app._prepareContext({});
  assert.equal(initial.attributesRemaining,-2);
  assert.equal(initial.canAdvance,false);
  const decrease={dataset:{key:"str",delta:"-1"}};
  Creation.onAbility.call(app,{},decrease);
  assert.equal(app.draft.abilities.str,5);
  Creation.onAbility.call(app,{},decrease);
  const context=await app._prepareContext({});
  assert.equal(context.attributesRemaining,0);
  assert.equal(context.canAdvance,true);
});
