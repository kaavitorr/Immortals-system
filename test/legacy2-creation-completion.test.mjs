import assert from "node:assert/strict";
import { test } from "node:test";
import { creationDraft } from "../module/applications/actor/creation/creation-model-2.mjs";
globalThis.game = { settings: { get: () => "2.0" } };
const completion = await import("../module/applications/actor/creation/creation-completion-2.mjs").catch(() => ({}));
const species = { uuid: "Compendium.test.Item.species", type:"race", name:"Origem", img:"origin.webp", system:{description:{value:"<p>Vida Base: 10 Pontos de Vida</p>"},advancement:{}},flags:{} };
const style = { uuid: "Compendium.test.Item.style", type:"class", name:"Estilo", system:{levels:1,advancement:{}},flags:{"Immortals-system":{legacy2:{vidaBase:7,energiaBase:10,atributoPrincipal:"str",espIniciais:0,proficiencias:{armas:0,salvaguardas:0,pericias:0}}}} };
function fixture() {
  const actor={name:"Nome",type:"character",isOwner:true,items:[],system:{},getFlag(){},img:"old.webp",prototypeToken:{texture:{src:"old-token.webp"}}};
  const draft=creationDraft(actor);Object.assign(draft,{species:species.uuid,style:style.uuid,primary:"str",name:"Feiticeiro",img:"portrait.webp",tokenImg:"token.webp"});
  draft.abilities={str:6,dex:1,con:4,int:1,wis:2,cha:2};
  const catalog={species:[species],styles:[style],customization:Object.fromEntries(Object.keys(draft.customization).map(k=>[k,[]])),graph:{porNome:new Map()}};
  let id=0;return {actor,draft,catalog,idFactory:()=>`creation${++id}`,resolve:async uuid=>[species,style].find(d=>d.uuid===uuid)};
}
test("completion creates a native actor/item batch with saved images, attributes and source identities", async()=>{
  assert.equal(typeof completion.prepareCreationCompletion,"function");
  const f=fixture(),plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:f.resolve,idFactory:f.idFactory});
  assert.equal(plan.create.length,2);assert(plan.create.every(d=>d._id));
  assert.equal(plan.actor.name,"Feiticeiro");assert.equal(plan.actor.img,"portrait.webp");
  assert.equal(plan.actor["prototypeToken.texture.src"],"token.webp");
  assert.equal(plan.actor["system.abilities.str.value"],6);
  assert.equal(plan.actor["system.legacy2.pvEspecie"],10);
  assert.equal(plan.create[0]._stats.compendiumSource,species.uuid);
  assert.equal(plan.actor["flags.Immortals-system.creation2"].completed,true);
  assert.equal(f.actor.img,"old.webp");assert.equal(f.actor.items.length,0);
});
test("invalid allocations and stale style budgets are rejected before any commit",async()=>{
  assert.equal(typeof completion.prepareCreationCompletion,"function");
  const f=fixture();f.draft.abilities.str=7;
  await assert.rejects(completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:f.resolve,idFactory:f.idFactory}));
  f.draft.abilities.str=6;
  const changed=structuredClone(style);changed.flags["Immortals-system"].legacy2.proficiencias.armas=2;
  await assert.rejects(completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:async uuid=>uuid===style.uuid?changed:species,idFactory:f.idFactory}));
});
test("mandatory level-zero species grants are preserved and deduplicated",async()=>{
  assert.equal(typeof completion.prepareCreationCompletion,"function");
  const f=fixture(),origin=structuredClone(species);
  origin.system.advancement={a:{type:"ItemGrant",level:0,configuration:{items:[{uuid:"Compendium.test.Item.grant"},{uuid:"Compendium.test.Item.grant"}]}}};
  const grant={uuid:"Compendium.test.Item.grant",type:"feat",name:"Benefício",system:{},flags:{},effects:[{name:"Benefício",system:{changes:[]}}]};
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:async uuid=>uuid===species.uuid?origin:uuid===style.uuid?style:grant,idFactory:f.idFactory});
  assert.equal(plan.create.length,3);assert.equal(plan.create.filter(d=>d.name==="Benefício").length,1);
  assert.equal(plan.create.find(d=>d.name==="Benefício").effects.length,1);
});
test("channeling specializations granted at creation include their usable techniques in the same batch", async () => {
  const f = fixture(), origin = structuredClone(species);
  const grant = { uuid: "Compendium.test.Item.channeling", type: "feat", name: "Canalização de Combate", system: {}, flags: {} };
  origin.system.advancement = { a: { type: "ItemGrant", level: 0, configuration: { items: [{ uuid: grant.uuid }] } } };
  const plan = await completion.prepareCreationCompletion(f.actor, f.draft, f.catalog, {
    resolve: async uuid => uuid === species.uuid ? origin : uuid === style.uuid ? style : grant, idFactory: f.idFactory
  });
  assert.deepEqual(plan.create.filter(item => item.type === "spell").map(item => item.name), ["Explosão de Energia", "Defesa Sólida"]);
  assert.equal(new Set(plan.create.map(item => item._id)).size, plan.create.length);
  assert.equal(f.actor.items.length, 0);
});
test("repeat Finish clicks share one native commit and completed creation cannot run again",async()=>{
  assert.equal(typeof completion.commitCreation,"function");
  const f=fixture();let commits=0,completed=false;
  f.actor.getFlag=()=>({completed});
  f.actor.performBulkUpdate=async()=>{commits++;await new Promise(resolve=>setTimeout(resolve,10));completed=true;};
  const options={resolve:f.resolve,idFactory:f.idFactory,advance:async(_actor,plan)=>plan};
  await Promise.all([completion.commitCreation(f.actor,f.draft,f.catalog,options),completion.commitCreation(f.actor,f.draft,f.catalog,options)]);
  assert.equal(commits,1);
  await assert.rejects(completion.commitCreation(f.actor,f.draft,f.catalog,options));
});
test("a chosen customization already granted by the origin retains its section without a second item",async()=>{
  const f=fixture(),origin=structuredClone(species),uuid="Compendium.test.Item.grant";
  origin.system.advancement={a:{type:"ItemGrant",level:0,configuration:{items:[{uuid}]}}};
  const grant={uuid,type:"feat",name:"Defeito",system:{},flags:{}};
  f.catalog.customization["jj-flaws"]=[grant];f.draft.customization["jj-flaws"]=[uuid];
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:async id=>id===species.uuid?origin:id===style.uuid?style:grant,idFactory:f.idFactory});
  assert.equal(plan.create.length,3);assert.equal(plan.create.find(d=>d.name==="Defeito").flags["Immortals-system"].featureSection,"jj-flaws");
});
test("one source cannot be assigned to two customization sections and a stale non-feat is rejected",async()=>{
  const f=fixture(),uuid="Compendium.test.Item.grant",grant={uuid,type:"feat",name:"Característica",system:{},flags:{}};
  for(const section of ["jj-flaws","jj-peculiarities"]){f.catalog.customization[section]=[grant];f.draft.customization[section]=[uuid];}
  const options={resolve:async id=>f.resolve(id)??grant,idFactory:f.idFactory};
  await assert.rejects(completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,options));
  f.draft.customization["jj-peculiarities"]=[];
  await assert.rejects(completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{...options,resolve:async id=>id===uuid?{...grant,type:"weapon"}:f.resolve(id)}));
});
test("legacy grant aliases resolving to the same current compendium source do not duplicate it",async()=>{
  const f=fixture(),origin=structuredClone(species),uuid="Compendium.current.Item.grant",old="Compendium.legacy.Item.grant";
  origin.system.advancement={a:{type:"ItemGrant",level:0,configuration:{items:[{uuid:old}]}}};
  const grant={uuid,type:"feat",name:"Benefício",system:{},flags:{}};
  f.catalog.customization["jj-peculiarities"]=[grant];f.draft.customization["jj-peculiarities"]=[uuid];
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:async id=>id===species.uuid?origin:id===style.uuid?style:grant,idFactory:f.idFactory});
  const copy=plan.create.find(d=>d.name==="Benefício");assert.equal(plan.create.length,3);
  assert.equal(copy._stats.compendiumSource,uuid);assert.equal(copy.flags["Immortals-system"].featureSection,"jj-peculiarities");
});

test("initial grants record native advancement ownership and retain nested grants at the proper level",async()=>{
  const f=fixture(),origin=structuredClone(species),combat=structuredClone(style);
  const benefit={uuid:"Compendium.test.Item.benefit",type:"feat",name:"Benefício",flags:{"Immortals-system":{advancementOrigin:"oldActor.oldGrant",advancementRoot:"oldActor.oldGrant"}},system:{advancement:{nested:{_id:"nested",type:"ItemGrant",level:0,configuration:{items:[{uuid:"Compendium.test.Item.weapon"}]}}}}};
  const weapon={uuid:"Compendium.test.Item.weapon",type:"weapon",name:"Arma",system:{activities:{attack:{type:"attack"}}},effects:[{name:"Efeito"}]};
  origin.system.advancement={originGrant:{_id:"originGrant",type:"ItemGrant",level:0,configuration:{items:[{uuid:benefit.uuid}]},value:{added:{stale:"Item.old"}}}};
  combat.system.advancement={future:{_id:"future",type:"ItemGrant",level:2,configuration:{items:[{uuid:"Item.future"}]}}};
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{idFactory:f.idFactory,resolve:async uuid=>[origin,combat,benefit,weapon].find(d=>d.uuid===uuid)});
  const race=plan.create.find(d=>d.type==="race"),feat=plan.create.find(d=>d.type==="feat"),gear=plan.create.find(d=>d.type==="weapon"),cls=plan.create.find(d=>d.type==="class");
  assert.deepEqual(race.system.advancement.originGrant.value.added,{[feat._id]:benefit.uuid});
  assert(plan.create.every(item => !item.flags.JujutsuLegacy));
  const scope = "Immortals-system";
  assert.equal(feat.flags[scope].advancementOrigin,`${race._id}.originGrant`);
  assert.equal(gear.flags[scope].advancementOrigin,`${feat._id}.nested`);
  assert.equal(gear.flags[scope].advancementRoot,`${race._id}.originGrant`);
  assert.equal(plan.actor["system.details.originalClass"],cls._id);
  assert.equal(gear.system.activities.attack.type,"attack");assert.equal(gear.effects.length,1);
  assert.equal(plan.create.length,4);
});

test("a wholly optional grant is left for the advancement choices rather than silently granted",async()=>{
  const f=fixture(),origin=structuredClone(species);
  origin.system.advancement={optional:{_id:"optional",type:"ItemGrant",level:0,configuration:{optional:true,items:[{uuid:"Item.optional",optional:false}]}}};
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:f.resolve,idFactory:f.idFactory});
  // Resolve the changed source, with an unavailable optional reference.
  const changed=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:async uuid=>uuid===origin.uuid?origin:f.resolve(uuid),idFactory:f.idFactory});
  assert.equal(plan.create.length,2);assert.equal(changed.create.length,2);
});

test("advancement cancellation leaves the empty character unchanged and can be retried",async()=>{
  const f=fixture();let commits=0,choices=0;
  f.actor.performBulkUpdate=async()=>{commits++;};
  const options={resolve:f.resolve,idFactory:f.idFactory,advance:async(_actor,plan)=>{choices++;return choices===1?null:plan;}};
  assert.equal(await completion.commitCreation(f.actor,f.draft,f.catalog,options),null);
  assert.equal(commits,0);assert.equal(f.actor.items.length,0);
  assert(await completion.commitCreation(f.actor,f.draft,f.catalog,options));assert.equal(commits,1);
});

test("combat style grants apply at level one, excluding multiclass-only and later benefits",async()=>{
  const f=fixture(),combat=structuredClone(style),feature={uuid:"Item.combat",name:"Estilo inicial",type:"feat",system:{}};
  combat.system.advancement={first:{_id:"first",type:"ItemGrant",level:1,configuration:{items:[{uuid:feature.uuid}]}},secondary:{_id:"secondary",type:"ItemGrant",level:1,classRestriction:"secondary",configuration:{items:[{uuid:"Item.multiclass"}]}},future:{_id:"future",type:"ItemGrant",level:2,configuration:{items:[{uuid:"Item.future"}]}}};
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{idFactory:f.idFactory,resolve:async uuid=>[species,combat,feature].find(d=>d.uuid===uuid)});
  const ownedStyle=plan.create.find(d=>d.type==="class"),feat=plan.create.find(d=>d.type==="feat");
  assert.equal(plan.create.length,3);assert.deepEqual(ownedStyle.system.advancement.first.value.added,{[feat._id]:feature.uuid});
  assert.equal(feat.flags["Immortals-system"].advancementRoot,`${ownedStyle._id}.first`);
});

test("a broken mandatory reference or grant cycle fails before any actor write",async()=>{
  const f=fixture(),origin=structuredClone(species);
  origin.system.advancement={grant:{_id:"grant",type:"ItemGrant",configuration:{items:[{uuid:"Item.missing"}]}}};
  const options={idFactory:f.idFactory,resolve:async uuid=>uuid===origin.uuid?origin:f.resolve(uuid)};
  await assert.rejects(completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,options),/não está mais disponível/);
  origin.system.advancement.grant.configuration.items=[{uuid:origin.uuid}];
  await assert.rejects(completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,options),/circular/);
  assert.equal(f.actor.items.length,0);
});

test("a failed native commit unlocks retry, and concurrent item additions are never overwritten",async()=>{
  const f=fixture();let attempts=0;
  const options={resolve:f.resolve,idFactory:f.idFactory,advance:async(_actor,plan)=>plan};
  f.actor.performBulkUpdate=async()=>{if(++attempts===1)throw new Error("Falha de gravação");};
  await assert.rejects(completion.commitCreation(f.actor,f.draft,f.catalog,options),/Falha de gravação/);
  assert(await completion.commitCreation(f.actor,f.draft,f.catalog,options));assert.equal(attempts,2);
  await assert.rejects(completion.commitCreation(f.actor,f.draft,f.catalog,{...options,advance:async(_actor,plan)=>{f.actor.items.push({});return plan;}}),/alterada durante/);
  assert.equal(attempts,2);
});

test("mandatory spell grants apply the authored native spell configuration",async()=>{
  const f=fixture(),combat=structuredClone(style),spell={uuid:"Item.spell",name:"Feitiço inicial",type:"spell",system:{uses:{max:""}}};
  combat.system.advancement={spells:{_id:"spells",type:"ItemGrant",level:1,configuration:{items:[{uuid:spell.uuid}]}}};
  const spellConfig={ability:new Set(["wis"]),applySpellChanges(data,{ability}){
    data.system.ability=ability;data.system.uses={max:"2",spent:0};
  }};
  const doc={...combat,toObject:()=>combat,advancement:{byId:{spells:{configuration:{spell:spellConfig}}}}};
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{idFactory:f.idFactory,resolve:async uuid=>uuid===combat.uuid?doc:uuid===spell.uuid?spell:f.resolve(uuid)});
  const ownedSpell=plan.create.find(d=>d.type==="spell"),ownedClass=plan.create.find(d=>d.type==="class");
  assert.equal(ownedSpell.system.ability,"wis");assert.equal(ownedSpell.system.uses.max,"2");
  assert.equal(ownedClass.system.advancement.spells.value.ability,"wis");
});

test("the initial plan transfers refinement from the reserve and starts Restringido with stamina",async()=>{
  const f=fixture();
  const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:f.resolve,idFactory:f.idFactory});
  assert.equal(plan.actor["system.energy.generated"],2);assert.equal(plan.actor["system.energy.total"],8);
  const restricted=structuredClone(style);restricted.name="Restringido";restricted.system.identifier="restringido";
  restricted.flags["Immortals-system"].legacy2.energiaBase=null;
  const native=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{idFactory:f.idFactory,resolve:async uuid=>uuid===restricted.uuid?restricted:f.resolve(uuid)});
  assert.equal(native.actor["system.energy.generated"],8);assert.equal(native.actor["system.energy.total"],0);
});

test('Qi talents selected at creation retain managed identity and the Qi feature section for later synchronization',async()=>{const f=fixture(),chosenStyle=structuredClone(style);chosenStyle.flags['Immortals-system'].legacy2.espIniciais=1;const {qiTalentDocument}=await import('../module/systems/qi-talents-content.mjs'),talent=qiTalentDocument('gestos-flecha-e-linha');talent.uuid='Compendium.test.Item.gestures';f.catalog.styles=[chosenStyle];f.catalog.graph.porNome.set(talent.name,{nome:talent.name,id:'gestos-flecha-e-linha',qiTalent:true,uuid:talent.uuid,categoria:'Habilidades de Qi',caminho:'Controle de Qi',requisitos:[]});f.draft.specializations=[talent.name];const plan=await completion.prepareCreationCompletion(f.actor,f.draft,f.catalog,{resolve:async uuid=>uuid===style.uuid?chosenStyle:uuid===species.uuid?species:talent,idFactory:f.idFactory});const owned=plan.create.find(d=>d.name===talent.name);assert(owned);assert.equal(owned.flags['Immortals-system'].qiTalentManaged,true);assert.equal(owned.flags['Immortals-system'].qiTalentId,'gestos-flecha-e-linha');assert.equal(owned.flags['Immortals-system'].featureSection,'jj-talents');});
test("an imported background credits initial currency and leaves future grants unapplied", async () => {
  const f = fixture();
  const uuid = "Compendium.world.antecedentes.Item.origincustom0001";
  const currencyGrant = (level, gp) => ({ type: "ItemGrant", level, configuration: { items: [], currency: { gp } } });
  const background = { uuid, type: "background", name: "Antecedente do mundo",
    system: { advancement: { initial: currencyGrant(0, 12), future: currencyGrant(3, 20) } } };
  const { CULTIVATOR_UUID, cultivatorDefinition } = await import("../module/systems/wuxia-character.mjs");
  Object.assign(f.draft, { species: null, background: uuid, style: CULTIVATOR_UUID, primary: "str" });
  const catalog = { ...f.catalog, wuxia: true, backgrounds: [background], styles: [cultivatorDefinition()] };
  f.actor.system.currency = { gp: 7, sp: 4 };
  const plan = await completion.prepareCreationCompletion(f.actor, f.draft, catalog, {
    resolve: async source => source === uuid ? background : null, idFactory: f.idFactory
  });
  const saved = plan.create.find(item => item.type === "background");
  assert.equal(plan.actor["system.currency.gp"], 19);
  assert.equal(plan.actor["system.currency.sp"], undefined);
  assert.deepEqual(saved.system.advancement.initial.value.currency, { gp: 12 });
  assert.equal(saved.system.advancement.future.value.currency, undefined);
  assert.equal(plan.actor["system.details.background"], saved._id);
  assert.equal(f.actor.system.currency.gp, 7);
});

test("starting equipment merges quantities within a grant and keeps independent advancement receipts", async () => {
  const f = fixture();
  const origin = structuredClone(species);
  const potion = { uuid: "Item.potion", name: "Poção de cura", type: "consumable", system: { quantity: 1 } };
  const grant = (quantities) => ({
    type: "ItemGrant", level: 0, configuration: { items: quantities.map(quantity => ({ uuid: potion.uuid, quantity })) }
  });
  origin.system.advancement = { equipment: grant([1, 1]), supplies: grant([3]) };
  const plan = await completion.prepareCreationCompletion(f.actor, f.draft, f.catalog, {
    resolve: async uuid => [origin, style, potion].find(item => item.uuid === uuid), idFactory: f.idFactory
  });
  const race = plan.create.find(item => item.type === "race");
  const receipts = race.system.advancement;
  const [first] = Object.keys(receipts.equipment.value.added);
  const [second] = Object.keys(receipts.supplies.value.added);
  const inventory = plan.create.filter(item => item.type === "consumable");
  assert.notEqual(first, second);
  assert.deepEqual(inventory.map(item => [item._id, item.system.quantity]), [[first, 2], [second, 3]]);
  for (const [item, receipt] of [[inventory[0], "equipment"], [inventory[1], "supplies"]]) {
    assert.equal(item.flags["Immortals-system"].advancementOrigin, race._id + "." + receipt);
    assert.deepEqual(receipts[receipt].value.added, { [item._id]: potion.uuid });
  }
});

test("Wuxia creation preserves both a stock species and a selected background in the native batch", async () => {
  const f = fixture();
  const { CULTIVATOR_UUID, cultivatorDefinition } = await import("../module/systems/wuxia-character.mjs");
  const { speciesDocuments } = await import("../module/systems/wuxia-species.mjs");
  const { backgroundDocuments } = await import("../module/systems/wuxia-backgrounds.mjs");
  const sources = new Map([...speciesDocuments(), ...backgroundDocuments()].map(doc => {
    const uuid = "Compendium.Immortals-system.geral.Item." + doc._id;
    return [uuid, { ...doc, uuid }];
  }));
  const demon = [...sources.values()].find(doc => doc.flags?.["Immortals-system"]?.species?.key === "demonio");
  const background = [...sources.values()].find(doc => doc.flags?.["Immortals-system"]?.background?.key === "aprendiz-marcial");
  const adjustment = Object.values(demon.system.advancement).find(advancement => advancement.type === "AbilityScoreImprovement");
  adjustment.value = { type: "asi", assignments: { str: 2 } };
  Object.assign(f.draft, { species: demon.uuid, background: background.uuid, style: CULTIVATOR_UUID });
  const catalog = { ...f.catalog, wuxia: true, species: [demon], backgrounds: [background], styles: [cultivatorDefinition()] };
  const plan = await completion.prepareCreationCompletion(f.actor, f.draft, catalog, {
    resolve: async ref => sources.get(ref), idFactory: f.idFactory
  });
  const raceItem = plan.create.find(item => item.type === "race");
  const backgroundItem = plan.create.find(item => item.type === "background");
  const variations = Object.values(raceItem.system.advancement).find(advancement => advancement.type === "ItemChoice");
  assert.equal(plan.actor["system.details.race"], raceItem._id);
  assert.equal(plan.actor["system.details.background"], backgroundItem._id);
  assert.equal(plan.actor["flags.Immortals-system.creation2"].species, demon.uuid);
  assert.equal(plan.actor["flags.Immortals-system.creation2"].background, background.uuid);
  assert.equal(plan.actor["system.attributes.hp.value"], 35);
  assert.equal(plan.actor["system.abilities.str.value"], 6);
  assert.equal(raceItem.system.advancement[adjustment._id].configuration.points, 2);
  assert.deepEqual(raceItem.system.advancement[adjustment._id].value, {});
  assert.equal(variations.configuration.choices[0].count, 1);
  assert.deepEqual(variations.value.added, {});
  assert.equal(plan.create.filter(item => item.type === "feat").length, 5);
});

test("a Defeito edited into a combat feature after catalog loading is rejected before writing", async () => {
  const f = fixture();
  const { CULTIVATOR_UUID, cultivatorDefinition } = await import("../module/systems/wuxia-character.mjs");
  const flaw = { uuid: "Item.flaw", name: "Defeito do mundo", type: "feat",
    flags: { "Immortals-system": { featureSection: "jj-flaws" } } };
  Object.assign(f.draft, { species: null, style: CULTIVATOR_UUID });
  f.draft.customization["jj-flaws"] = [flaw.uuid];
  const catalog = { ...f.catalog, wuxia: true, species: [], backgrounds: [], styles: [cultivatorDefinition()],
    customization: { "jj-flaws": [flaw] } };
  const altered = structuredClone(flaw);
  altered.flags["Immortals-system"].featureSection = "jj-combat";
  await assert.rejects(completion.prepareCreationCompletion(f.actor, f.draft, catalog, {
    resolve: async uuid => uuid === flaw.uuid ? altered : null, idFactory: f.idFactory
  }), /Defeito válido/);
  assert.deepEqual(f.actor.items, []);
});

test("completion detects an actor update made while the native choice preview was open", async () => {
  const f = fixture();
  f.actor._stats = { modifiedTime: 100 };
  f.actor.performBulkUpdate = () => assert.fail("The concurrent edit must not be overwritten");
  const options = { resolve: f.resolve, idFactory: f.idFactory, advance: async (_actor, plan) => {
    f.actor._stats.modifiedTime = 101;
    return plan;
  } };
  await assert.rejects(completion.commitCreation(f.actor, f.draft, f.catalog, options), /ficha foi alterada/);
});
