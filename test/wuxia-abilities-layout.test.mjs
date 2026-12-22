import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import Handlebars from "handlebars";
import * as customization from "../module/applications/actor/jj/legacy2-customization.mjs";
import { unhideFeatureSections } from "../module/applications/actor/jj/features.mjs";
import { SKILL_GROUPS } from "../module/systems/legacy2-skills.mjs";
import { WEAPON_GROUPS } from "../module/systems/legacy2-proficiencies.mjs";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const h = Handlebars.create();
h.registerHelper({
  eq: (a, b) => a === b, lte: (a, b) => a <= b, not: value => !value, or: (a, b) => a || b,
  disabled: value => value ? "disabled" : "", "dnd5e-formatModifier": value => value
});
for ( const name of ["jj2-icon", "jj2-ranks", "practice-evolution"] ) {
  const path = "templates/actors/parts/" + name + ".hbs";
  h.registerPartial("systems/Immortals-system/" + path, await read(path));
}
h.registerPartial("systems/Immortals-system/templates/inventory/inventory.hbs", "<dnd5e-inventory></dnd5e-inventory>");
const features = h.compile(await read("templates/actors/tabs/character-features-2.hbs"));
const skills = h.compile(await read("templates/actors/tabs/character-skills-2.hbs"));
const sheet = await read("module/applications/actor/character-sheet.mjs");
const prepare = sheet.match(/async _prepareFeaturesContext\(context, options\) \{([\s\S]*?)\n  \}/)[1];

async function renderProfile({ owner = true, limited = false, editable = false, v2 = true } = {}) {
  const source = { details: { height: "1,83 m", hair: 'Escuro & "longo"', biography: { value: "<p>Minha história</p>" } } };
  const actor = { isOwner: owner, limited, items: [], system: structuredClone(source), _source: { system: source } };
  const calls = [];
  const dependencies = {
    ...customization, Ruleset: { isV2: () => v2 }, Item5e: class {},
    TextEditor: { async enrichHTML(value, options) { calls.push(options); return value.replace("Minha", "Uma"); } },
    preparePracticeEvolutionContext: () => ({}),
    customElements: { get: () => ({ mapColumns: v => v, prepareSections: v => v }) }
  };
  const run = new Function(...Object.keys(dependencies), "return async function(context,options){" + prepare + "}")(
    ...Object.values(dependencies)
  );
  const context = await run.call({ actor, options: { elements: {} } }, { owner, actor, editable, source, itemCategories: {} }, {});
  return { calls, context, html: features(context) };
}

test("the 2.0 profile renders the original six fields and enriches owner biography only in view mode", async () => {
  const view = await renderProfile();
  assert.equal(view.calls.length, 1);
  assert.equal(view.calls[0].relativeTo, view.context.actor);
  assert.match(view.html, /<p>Uma história<\/p>/);
  assert.match(view.html, /1,83 m/);
  assert.match(view.html, /Escuro &amp; &quot;longo&quot;/);
  assert.doesNotMatch(view.html, /<prose-mirror|<input/);
  const edit = await renderProfile({ editable: true });
  assert.equal(edit.calls.length, 0);
  assert.equal(edit.html.match(/<input type="text" name="system\.details\./g).length, 6);
  assert.equal(edit.html.match(/name="system\.details\.biography\.value"/g).length, 1);
  assert.match(edit.html, /value="&lt;p&gt;Minha história&lt;\/p&gt;"/);
});

test("the embedded profile is absent for observers, limited actors and legacy sheets", async () => {
  for ( const options of [{ owner: false }, { limited: true }, { v2: false }] ) {
    const { calls, context, html } = await renderProfile(options);
    assert.equal(context.iwProfile, undefined);
    assert.equal(calls.length, 0);
    assert.doesNotMatch(html, /iw-character-profile|1,83 m|história/);
  }
});

test("feature search appears before routine rewards and pending choices stay above the list", () => {
  for ( const pendingCount of [0, 1, 2] ) {
    const html = features({ practiceEvolution: { visible: true, pendingCount } });
    assert.equal(html.match(/class="iw-practice"/g).length, 1);
    assert.equal(html.indexOf('class="iw-practice"') < html.indexOf("<dnd5e-inventory>"), pendingCount > 0);
  }
});

test("the native list owns empty origin groups, including when restoring a search or activation grouping", async () => {
  for ( const v2 of [true, false] ) {
    const { context } = await renderProfile({ v2 });
    const placeholders = context.sections.filter(section => section.dataset?.["keep-empty"] === "true");
    assert.deepEqual(placeholders.map(section => section.groups.origin),
      v2 ? ["jj-origin", "jj-combat", "jj-talents", "jj-flaws"] : []);
    const targets = new Map(context.sections.filter(s => s.id.startsWith("jj-")).map(s => [
      `[data-group-origin="${s.id}"]`, {
        hidden: true, dataset: { keepEmpty: s.dataset?.["keep-empty"] },
        removeAttribute(name) { if ( name === "hidden" ) this.hidden = false; }
      }
    ]));
    unhideFeatureSections({ querySelector: () => ({ querySelector: selector => targets.get(selector) }) });
    for ( const element of targets.values() ) assert.equal(element.hidden, v2);
  }
});

test("practice rewards preserve player choices and the Narrator's separate grant action", () => {
  for ( const [canGrant, canChoose] of [[false, false], [false, true], [true, false], [true, true]] ) {
    const html = features({ practiceEvolution: {
      visible: true, pendingCount: canChoose ? 2 : 0, canChoose, canGrant, qiBonus: 5
    } });
    const choices = [...html.matchAll(/<button [^>]*data-practice-benefit="(\w+)"[^>]*>/g)];
    assert.deepEqual(choices.map(match => match[1]), ["qi", "cultivation", "talent"]);
    for ( const [button] of choices ) assert.equal(button.includes("disabled"), !canGrant && !canChoose);
    assert.equal(html.includes('data-action="practiceEvolutionGrant"'), canGrant);
    assert.equal(html.includes("2 escolhas disponíveis"), canChoose);
    assert.match(html, /Qi máximo obtido <strong>\+5<\/strong>/);
  }
});

test("skill totals use the native roll action while weapon ranks remain separate and follow edit permissions", () => {
  const jj2 = {
    skillGroups: SKILL_GROUPS.map(group => ({
      ...group, skills: group.skills.map(([key, label, ability]) => ({ key, label, ability, total: 7, rank: 1 }))
    })),
    armas: WEAPON_GROUPS, rankDots: [1, 2, 3, 4].map(rank => ({ rank, label: "Grau " + rank }))
  };
  const view = skills({ jj2, editable: false, rollableClass: "rollable" });
  assert.equal(view.match(/data-action="roll" data-type="skill"/g).length, 15);
  assert.equal(view.match(/data-ctx="armas"/g).length, 5);
  assert.equal(view.match(/data-action="jj2Rank"[^>]* disabled/g).length, 80);
  assert.equal(view.match(/class="iw-skill-rank"/g).length, 20);
  assert.doesNotMatch(view, /jj2-training-config|Clique novamente/);
  assert.doesNotMatch(view.split('class="jj2-panel jj2-weapons-panel"')[1], /data-action="roll"/);
  const observer = skills({ jj2, editable: false, rollableClass: "" });
  assert.doesNotMatch(observer, /data-action="roll"/);
  assert.match(observer, /Atletismo/);
  const npc = skills({ jj2: { ...jj2, npc: {} }, editable: true, rollableClass: "rollable" });
  assert.equal(npc.match(/data-action="jj2Rank"/g).length, 80);
  assert.doesNotMatch(npc, /iw-skill-rank|jj2-skills-points|jj2-training-config|data-action="jj2Rank"[^>]* disabled/);
});

test("skill rows distinguish the roll attribute, granted ranks and editable training points", () => {
  const ath = { key: "ath", label: "Atletismo", abilityLabel: "Força", abilityAbbr: "FOR", total: 6,
    rank: 2, rankLabel: "Proficiente", grantedRank: 1, grantedByBody: true };
  const jj2 = { skillGroups: [{ label: "Exploração", skills: [ath] }], pontos: { available: 0, total: 20, extra: 3 },
    pvEspecie: 4, rankDots: [{ rank: 2, label: ath.rankLabel }] };
  const edit = skills({ jj2, editable: true, rollableClass: "rollable" });
  assert.match(edit, /class="iw-rank-caption">Força<\/span>/);
  assert.match(edit, /class="iw-skill-rank" aria-hidden="true">Proficiente<\/span>/);
  assert.match(edit, /<output [^>]*>0<\/output>\s*<span>de 20 disponíveis/);
  assert.match(edit, /O Cultivo do Corpo concede 1 grau\./);
  assert.match(edit, /data-rank="2"[^>]*remover os pontos individuais[^>]*aria-pressed="true"/);
  assert.doesNotMatch(edit, /crescimento por ND|disabled/);
  assert.match(edit, /name="system\.legacy2\.pontos\.extra" value="3"/);
  assert.match(edit, /name="system\.legacy2\.pvEspecie"[^>]*value="4"/);
  const npc = skills({ jj2: { ...jj2, npc: {}, skillGroups: [{ skills: [{ ...ath, grantedByBody: false }] }] } });
  assert.match(npc, /O crescimento por ND concede 1 grau\./);
  assert.match(npc, /Proficiente <span class="jj2-skill-ability">FOR/);
  assert.doesNotMatch(npc, /Cultivo do Corpo/);
});
