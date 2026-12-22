import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import Handlebars from "handlebars";

const hbs = Handlebars.create();
const template = path => readFileSync(new URL(`../templates/actors/${path}.hbs`, import.meta.url), "utf8");
hbs.registerHelper({
  eq: (a, b) => a === b, not: value => !value,
  and: (...args) => args.slice(0, -1).every(Boolean),
  or: (...args) => args.slice(0, -1).some(Boolean),
  disabled: value => value ? "disabled" : "",
  checked: value => value ? "checked" : "",
  localize: key => key
});
for (const part of ["resource", "action-ring", "shield", "icon", "resistances", "sidebar-actions"]) {
  hbs.registerPartial(`systems/Immortals-system/templates/actors/parts/jj2-${part}.hbs`, template(`parts/jj2-${part}`));
}
const header = hbs.compile(template("character-header-hunter-2"));

test("a running world can load Tinta through the existing Wuxia stylesheet", () => {
  const manifest = JSON.parse(readFileSync(new URL("../system.json", import.meta.url), "utf8"));
  const sheet = "less/wuxia-sheet.css";
  assert(manifest.styles.includes(sheet));
  assert(!manifest.styles.includes("less/wuxia-tinta.css"), "the theme must only load once");
  const sheetURL = new URL("../" + sheet, import.meta.url);
  const source = readFileSync(sheetURL, "utf8");
  // CSS ignores @imports after the first style rule.
  const imports = source.slice(0, source.indexOf("{"));
  const theme = [...imports.matchAll(/@import\s+url\(["'](\.\/wuxia-tinta\.css)["']\);/gu)];
  assert.equal(theme.length, 1);
  const css = readFileSync(new URL(theme[0][1], sheetURL), "utf8");
  assert.match(css, /\.character\.iw-wuxia\.jj2-ruptura\s*\{/u);
});

test("Tinta uses the actor's level, action slots and available rests", () => {
  const pips = Array.from({length: 9}, (_, i) => ({n: i + 1, value: i + 1, filled: i < 6}));
  const context = {
    owner: true, showRests: true, wuxia: {level: 13},
    jj2: {estiloNome: "Espadachim", actions: {value: 6, max: 9, pips}},
    CONFIG: {restTypes: {short: {label: "Descanso curto"}, long: {label: "Descanso longo"}}}
  };
  const html = header(context);
  assert.match(html, /Espadachim/);
  assert.match(html, /Nível 13/);
  assert.equal(html.match(/data-action="jj2ActionPip"/g).length, 9);
  assert.equal(html.match(/aria-pressed="true"/g).length, 6);
  assert.equal(html.match(/data-action="rest"/g).length, 2);
  const observer = header({...context, owner: false, showRests: false});
  assert.doesNotMatch(observer, /data-action="rest"/);
  assert.equal(observer.match(/data-action="jj2ActionPip"[^>]*disabled/g).length, 9);
  assert.match(observer, /data-action="jj2RefineEnergy"[^>]*disabled/);
});

test("the Tinta sidebar keeps its toggle outside the panels and respects favorite permissions", () => {
  const sidebar = hbs.compile(template("character-sidebar-hunter-2"));
  const favorites = [{id: "fav1", title: "Jian", itemId: "weapon1"}];
  const edit = sidebar({owner: true, editable: true, favorites, jj2: {explosaoLimite: 4}});
  assert.match(edit, /<aside[^>]*>\s*<button[^>]*data-action="toggleSidebar"[^>]*aria-expanded="true"/);
  assert.match(edit, /class="iw-sidebar-actions"[\s\S]*data-action="jj2ExplosaoDefensiva"[\s\S]*4d4[\s\S]*class="jj2-favorites /);
  assert.match(edit, /data-favorite-id="fav1"/);
  assert.match(edit, /data-action="deleteFavorite"/);
  const observer = sidebar({sidebarCollapsed: true, favorites});
  assert.match(observer, /data-action="toggleSidebar"[^>]*aria-expanded="false"/);
  assert.match(observer, /data-action="useFavorite"[^>]*disabled/);
  assert.doesNotMatch(observer, /data-action="deleteFavorite"/);
  assert.match(sidebar({favorites: []}), /class="jj2-favorites-empty"/);
});

test("resistances stay visible on the character sheet and keep the NPC fields", () => {
  const partial = '"systems/Immortals-system/templates/actors/parts/jj2-resistances.hbs"';
  const context = {editable: true, owner: true, jj2: {resistances: [
    {key: "fire", label: "Fogo", valuePath: "res.fire", baseValue: 4, immunePath: "immune.fire"},
    {key: "cold", label: "Frio", valuePath: "res.cold", baseValue: -2, immunePath: "immune.cold"}
  ]}};
  const npc = hbs.compile(`{{> ${partial}}}`)(context);
  const summary = template("tabs/character-summary-hunter-2");
  const render = hbs.compile(summary.match(/{{>\s*"[^"]*jj2-resistances.hbs"[^}]*}}/)[0]);
  const pc = render(context);
  assert.match(npc, /<section class="jj2-resistances"/);
  assert.match(npc, /class="jj2-resistances-heading"/);
  for (const html of [pc, render({...context, editable: false, owner: false})]) {
    assert.match(html, /<section class="jj2-resistances"/);
    assert.match(html, /<h2>Resistências<\/h2>/);
    assert.match(html, /<small>2 tipos<\/small>/);
    assert.doesNotMatch(html, /<details class="jj2-resistances"|data-iw-summary="resistances"/);
    assert.equal(html.match(/data-damage-type=/g).length, 2);
  }
  assert.match(summary, /<details [^>]*data-iw-summary="extras"/);
  assert.match(pc, /<details class="jj2-resistance-keys">/);
  assert.match(pc, /name="res.fire" value="4"/);
  assert.deepEqual(pc.match(/<input[^>]*>/g), npc.match(/<input[^>]*>/g));
});
