import {cultivationManualClassification} from '../../../systems/cultivation-manual.mjs';
import {isCultivator} from '../../../systems/cultivator-rules.mjs';
import {WUXIA_TAB_IMAGES} from '../../../systems/wuxia-tab-art.mjs';
import {backgroundEquipmentImage} from '../../../systems/background-equipment-art.mjs';
/** Compatibility keys keep existing native techniques and template bundles usable. */
export const MANUAL_GROUPS=Object.freeze([
  {id:'inata',label:'Fundamentos',tecnicasLabel:'Técnicas dos fundamentos',description:'Princípios e habilidades que sustentam o manual.'},
  {id:'m1',label:'Primeira manifestação',tecnicasLabel:'Técnicas da primeira manifestação',description:'O primeiro conjunto de habilidades do seu caminho.'},
  {id:'m2',label:'Segunda manifestação',tecnicasLabel:'Técnicas da segunda manifestação',description:'Desenvolvimentos e variações do manual.'},
  {id:'m3',label:'Terceira manifestação',tecnicasLabel:'Técnicas da terceira manifestação',description:'As expressões mais avançadas do manual.'}
].map(Object.freeze));
const flag=(actor,key)=>actor?.getFlag?.('Immortals-system',key)??actor?.flags?.['Immortals-system']?.[key];

function manualCover(type, rank) {
  const icon = WUXIA_TAB_IMAGES[type]?.cultivationManual;
  if ( type !== "character" ) return icon;
  const key = rank === "humano" ? "manual-humano-comum" : `manual-${rank}`;
  return backgroundEquipmentImage(key, icon);
}

// Level checks are cumulative. Keep the full list on the group and show the highest pending level once.
function manualLockText(slot) {
  const pending = slot.requirements?.filter(req => req.met === false) ?? [];
  if ( !slot.blocked || !pending.length || pending[0].currentLevel == null ) return slot.blockedReason;
  const level = Math.max(...pending.map(req => req.level));
  if ( !Number.isFinite(level) ) return slot.blockedReason;
  return `Requer nível ${level} · nível atual ${pending[0].currentLevel}`;
}

export function prepareManualContext(actor,legacy={}, {editable=false}={}) {
  if(actor?.limited)return{hidden:true,name:'',slots:[],editable:false};
  const {proficiencia,tiers,manipulacoes,...data}=legacy;
  const classification=cultivationManualClassification({rank:flag(actor,'manualRarity'),quality:flag(actor,'manualClass')??(isCultivator(actor)?'inferior':undefined)});
  const slots=MANUAL_GROUPS.map(group=>{
    const slot = {...data.slots?.find(slot=>slot.id===group.id), ...group};
    slot.lockText = actor?.type === 'character' ? manualLockText(slot) : slot.blockedReason;
    return slot;
  });
  return {...data,...classification,slots,name:flag(actor,'cultivationManualName')??data.name??'',
    image:manualCover(actor?.type??'character',classification.rank),
    editable:editable&&actor?.isOwner!==false,requirementMax:30,
    techniqueCount:slots.reduce((sum,slot)=>sum+(slot.tecnicas?.length??0),0)};
}

/** Classification controls share cultivation flags without duplicate form names. */
export function bindManualSheet(sheet) {
  const root=sheet.element?.querySelector('.iw-cultivation-manual');if(!root)return;
  // Allow a long title to wrap while keeping the original single-line name on the actor.
  const name = root.querySelector('.iw-manual-name textarea');
  if ( name && !name.disabled && !name.dataset.bound ) {
    name.dataset.bound = 'true';
    name.addEventListener('keydown', event => {
      if ( event.key !== 'Enter' || event.isComposing ) return;
      event.preventDefault();
      name.blur();
    });
    name.addEventListener('input', () => {
      if ( name.value.includes('\n') ) name.value = name.value.replace(/\n/g, ' ');
    });
  }
  for(const input of root.querySelectorAll('[data-manual-field]')) {
    if(input.dataset.bound)continue;input.dataset.bound='true';
    input.addEventListener('change',async()=>{
      if(!sheet.isEditable||sheet.actor.isOwner===false||sheet.actor.limited)return;
      const key=input.dataset.manualField;if(!['manualRarity','manualClass'].includes(key))return;
      const classification=cultivationManualClassification({rank:flag(sheet.actor,'manualRarity'),quality:flag(sheet.actor,'manualClass')??(isCultivator(sheet.actor)?'inferior':undefined)});
      const choices=key==='manualRarity'?classification.rankOptions:classification.qualityOptions;
      if(!choices.some(option=>option.value===input.value))return;
      await sheet.actor.setFlag('Immortals-system',key,input.value);
    });
  }
}

/** Template metadata is optional; old bundles without it do not rewrite the current manual. */
export function manualTemplateActorUpdates(manual={}) {
  const updates={};
  if(typeof manual.name==='string'&&manual.name.trim())updates['flags.Immortals-system.cultivationManualName']=manual.name.trim().slice(0,120);
  const classification=cultivationManualClassification({rank:manual.rank,quality:manual.quality});
  if(typeof manual.rank==='string'&&manual.rank.trim()&&manual.rank.length<=80)updates['flags.Immortals-system.manualRarity']=classification.rank;
  if(typeof manual.quality==='string'&&manual.quality.trim()&&manual.quality.length<=80)updates['flags.Immortals-system.manualClass']=classification.quality;
  return updates;
}
