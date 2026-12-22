import assert from "node:assert/strict";
import {test} from "node:test";
import {cleanEquipmentDescription} from "../module/systems/equipment-description.mjs";
import {professionProductCompendiumDocuments} from "../module/systems/profession-products-content.mjs";
import {chineseWeaponCompendiumDocuments} from "../module/systems/chinese-weapons.mjs";
import {beastCoreCompendiumDocuments} from "../module/systems/beast-cores.mjs";
import {essenceCrystalCompendiumDocuments} from "../module/systems/essence-crystals.mjs";
import {prepareProfessionRecipeUpdate} from "../module/systems/profession-recipe-migration.mjs";

test("equipment disclosures are removed without deleting game text, price or recipe links",()=>{
  const rules="<p>O efeito fica pendente até o início do turno.</p><table><tr><td>CD 18</td></tr></table>";
  const recipe='<section data-iw-recipe="1"><a data-uuid="Compendium.test.Item.abc">Erva</a></section>';
  const html=rules+'<p><strong>Resolução:</strong> Aplique manualmente.</p>'
    +'<p data-profession-author-rules="2"><strong>Regras confirmadas:</strong> Custo revisto.</p>'
    +'<p data-iw-recipe-pricing="2">90 PO.</p>'+recipe+'<p><strong>Uso bloqueado — pendente:</strong> Teste.</p>';
  const cleaned=cleanEquipmentDescription(html);
  assert.equal(cleaned,rules+'<p data-iw-recipe-pricing="2">90 PO.</p>'+recipe);
  assert.equal(cleanEquipmentDescription(cleaned),cleaned);
  assert.equal(cleanEquipmentDescription(undefined),undefined);
});

test("natural attacks keep their exact action and energy requirements",()=>{
  const html="<p><strong>Custo:</strong> 3 Pontos de Ação. Não consome Qi Refinado; gastos opcionais de energia são configurados no uso.</p>";
  assert.equal(cleanEquipmentDescription(html),"<p><strong>Custo:</strong> 3 Pontos de Ação. Não consome Qi Refinado.</p>");
});

test("stock activity captions and chat labels omit editor suffixes",()=>{
  assert.equal(cleanEquipmentDescription("Pílula — Consumir pílula (resolver efeito)"),"Pílula — Consumir pílula");
  assert.equal(cleanEquipmentDescription("Vincular aviso à alma (manual)"),"Vincular aviso à alma");
  assert.equal(cleanEquipmentDescription("Armadilha (manual)"),"Armadilha (manual)");
});

test("stock equipment and its activities remain clean after generation and recipe refresh",()=>{
  const docs=[...professionProductCompendiumDocuments(),...chineseWeaponCompendiumDocuments(),
    ...beastCoreCompendiumDocuments(),...essenceCrystalCompendiumDocuments()];
  for(const doc of docs.filter(d=>d.type!=="Item")){
    assert.ok(doc.system.description.value.trim(),doc.name);
    for(const entry of [doc.system,...Object.values(doc.system.activities??{})]){
      for(const caption of [entry.name,entry.description?.chatFlavor,entry.roll?.name]){
        assert.equal(cleanEquipmentDescription(caption),caption,doc.name);
      }
      const text=entry.description?.value;
      if(!text)continue;
      assert.doesNotMatch(text,/Configuração pendente|Efeito Pendente|não definida pela fonte|Uso bloqueado|Resolução:|Pendente:|Regras confirmadas:|Use Consumir núcleo|O calendário desconta/i,doc.name);
      assert.equal(cleanEquipmentDescription(text),text,doc.name);
    }
    const patch=prepareProfessionRecipeUpdate(doc);
    assert.equal(Object.keys(patch??{}).some(k=>k.endsWith("description.value")),false,doc.name);
  }
});
