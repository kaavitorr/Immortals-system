import {DISADVANTAGES} from "./wuxia-disadvantages-data.mjs";
import {qiTalentStableId as stableId} from "./qi-talents-activities.mjs";
import {alternativeSaveDefinition} from "./legacy2-alternative-saves.mjs";

const scope = "Immortals-system";
const id = key => stableId("disadvantages:" + key);
const text = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const description = paragraphs => paragraphs.map(part => Array.isArray(part)
  ? "<ul>" + part.map(line => "<li>" + text(line) + "</li>").join("") + "</ul>"
  : "<p>" + text(part) + "</p>").join("");

// Filter the roll itself. In particular, Investigação can use either Intelecto or Sabedoria.
function check(skill, ability, penalty = -2) {
  const conditions = [];
  if (skill) conditions.push({k: "roll.skill", o: "exact", v: skill});
  if (ability) conditions.push({k: "roll.ability", o: "exact", v: ability});
  return {key: "check", type: penalty === "disadvantage" ? "dnd5e.advantage" : "dnd5e.bonus",
    value: penalty === "disadvantage" ? "-1" : String(penalty), conditions: JSON.stringify(conditions)};
}

const passives = {
  compulsivo: [check("inv", "wis")],
  convencido: [check("prf")],
  megalomaniaco: [check("per")],
  mentiroso: [check("dec")],
  retrucador: [check("per", "cha")],
  "ruim-com-nomes": [check(null, "cha", -1)],
  timidez: [check("prf", null, "disadvantage")],
  "ma-fama": [check("per")],
  "sinceridade-excessiva": [check("dec", "cha", "disadvantage")],
  distraido: [check("prc", "wis"), check("his", "int"), check("inv", "int")],
  "falta-de-higiene": [{key: "system.skills.per.bonuses.passive", type: "add", value: "-10"}],
  demente: [{key: "system.abilities.wis.value", type: "downgrade", value: "8"}]
};

function effects({key, name, img}) {
  if (!passives[key]) return [];
  const changes = passives[key].map((change, i) => ({
    _id: id(key + ":change:" + i), priority: 100, phase: "initial", ...change
  }));
  return [{_id: id(key + ":effect"), type: "base", name, img, disabled: false, transfer: true,
    statuses: [], system: {changes, magical: false}}];
}

// The player initiates contextual rolls. No resources or permanent losses are applied on a roll.
const dice = (name, formula) => ({name, type: "utility", roll: {formula, name, prompt: false, visible: true}});
const save = (name, kind, dc) => ({name, type: "save",
  save: {ability: [alternativeSaveDefinition(kind).abilities[0]], dc: {calculation: "", formula: String(dc)}, visible: true},
  damage: {onSave: "none", parts: []}});
const rolls = {
  "falta-de-sorte": [{name: "Falta de Sorte", type: "utility",
    uses: {spent: 0, max: "1", recovery: [{period: "day", type: "recoverAll", formula: ""}]}}],
  "senso-de-direcao-ruim": [dice("Orientação", "1d6"), dice("Orientação com companhia", "2d6kh1")],
  "divida-de-jogo": [dice("Cobrança semanal", "30d20 * 1000")],
  "dupla-personalidade": [save("Vontade", "vontade", 15)],
  ganancioso: [dice("Dias de penalidade", "1d6")],
  hipocondriaco: [save("Vontade", "vontade", 16), dice("Dias com sintomas", "1d4")],
  preguicoso: [dice("Limite diário de tarefas", "1d4")],
  sonambulo: [{type: "check", name: "Descanso", check: {ability: "con", associated: [],
    dc: {calculation: "", formula: "15"}, visible: true}}],
  "consumidor-compulsivo": [save("Fortitude", "fortitude", 18)],
  sonolencia: [dice("Sonolência", "1d6")],
  "trauma-profundo-fobia": [save("Fortitude", "fortitude", 15)]
};

function feat(entry) {
  const {key, name, points, img} = entry;
  const value = description(entry.text);
  const activities = {};
  for (const roll of rolls[key] ?? []) {
    const _id = id(key + ":activity:" + roll.name);
    activities[_id] = {...structuredClone(roll), _id, img, activation: {type: "", value: 0},
      consumption: {spellSlot: false, targets: roll.uses ? [{type: "activityUses", target: "", value: "1"}] : []},
      range: {units: "self"},
      target: {affects: {type: "self"}, template: {units: "m"}, prompt: false},
      description: {value, chatFlavor: name + " — " + roll.name}};
  }
  return {_id: id("item:" + key), name, img, type: "feat", folder: id("folder:" + points),
    system: {identifier: "desvantagem-" + key, type: {value: "feat"}, description: {value}, activities},
    effects: effects(entry), flags: {[scope]: {featureSection: "jj-flaws", defeitoPontos: points}}};
}

export function disadvantageDocuments() {
  const root = id("folder");
  return [
    {_id: root, type: "Item", name: "Desvantagens", folder: null, sorting: "a", color: "#864c52"},
    ...[1, 3, 5].map(points => ({_id: id("folder:" + points), type: "Item", folder: root,
      name: points === 1 ? "1 Ponto" : points + " Pontos", sorting: "a", color: "#864c52"})),
    ...DISADVANTAGES.map(feat)
  ];
}
