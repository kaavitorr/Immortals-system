import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
globalThis.Hooks ??= { on() {} };
const { getFulgorSecundaria } = await import("../module/applications/actor/jj/fulgor-negro.mjs");
const { injectJJConditions } = await import("../module/applications/actor/jj/conditions.mjs");

const source = readFileSync(new URL("../module/applications/components/effects.mjs", import.meta.url), "utf8");
const body = source.match(/async _onToggleExpand\(target, \{ effect \}=\{\}\) \{([\s\S]*?)\n  \}/)[1];
const classes = initial => {
  const values = new Set(initial);
  return { contains: name => values.has(name), toggle(name, on) { on ??= !values.has(name); on ? values.add(name) : values.delete(name); } };
};

function conditionPanel(t) {
  const saved = { document: globalThis.document, CONST: globalThis.CONST, __jjScrollCondicoes: globalThis.__jjScrollCondicoes };
  t.after(() => {
    for ( const [key, value] of Object.entries(saved) ) {
      if ( value === undefined ) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const badge = {};
  const button = (condId, label) => {
    const events = {};
    return {
      dataset: { condId }, classList: classes([]),
      querySelector: selector => selector === ".jj-cond-nivel" ? badge : { textContent: label },
      setAttribute(key, value) { this[key] = value; },
      addEventListener(name, fn) { (events[name] ??= []).push(fn); },
      fire: name => Promise.all(events[name].map(fn => fn({ preventDefault() {} })))
    };
  };
  // A second button exposes duplicate bindings made by nested per-condition loops.
  const exhausted = button("jj-exausto", "Exausto"), other = button("jj-caido", "Caído"), custom = button();
  const group = (grupo, item) => ({ dataset: { grupo }, querySelectorAll: () => [item] });
  const groups = [group("FÍSICAS", exhausted), group("MOVIMENTO", other)];
  const input = new EventTarget(), empty = { hidden: true }, count = {};
  const controls = {
    ".jj-cond-custom-btn": custom, ".iw-condition-search input": input,
    ".iw-conditions-empty": empty, ".iw-condition-count": count
  };
  const panel = {
    querySelectorAll: selector => selector === ".jj-cond-item" ? [exhausted, other] : selector === ".jj-cond-grupo" ? groups : [],
    querySelector: selector => controls[selector] ?? null
  };
  const tab = {
    classList: classes(["jj2-effects-page"]), querySelectorAll: panel.querySelectorAll,
    appendChild(child) { this.panel = child; },
    querySelector(selector) { return selector === ".jj-conditions-section" ? this.panel : panel.querySelector(selector); }
  };
  const changes = [];
  const effect = { statuses: new Set(["jj-exausto"]), getFlag() { return this.level; }, update: data => changes.push(data) };
  const actor = { id: "pc", type: "character", isOwner: true, system: {}, effects: [effect], statuses: effect.statuses };
  globalThis.document = { createElement: () => panel, body: {} };
  globalThis.CONST = { ACTIVE_EFFECT_MODES: { ADD: 2 } };
  globalThis.__jjScrollCondicoes = new Map();
  const element = { querySelector: () => tab };
  const render = () => injectJJConditions(element, actor);
  render();
  return { render, actor, effect, changes, exhausted, custom, badge, groups, input, empty, count };
}

test("condition search matches names and groups without accents and keeps the total active on refresh", t => {
  const { input, groups, empty, count, render, actor } = conditionPanel(t);
  const search = value => {
    input.value = value;
    input.dispatchEvent(new Event("input"));
    return groups.filter(group => !group.hidden).map(group => group.dataset.grupo);
  };
  assert.deepEqual(search(" CAIDO "), ["MOVIMENTO"]);
  render();
  assert.equal(count.textContent, "1 ativa");
  assert.equal(groups[0].hidden, true);
  assert.deepEqual(search("fisicas"), ["FÍSICAS"]);
  assert.deepEqual(search("inexistente"), []);
  assert.equal(empty.hidden, false);
  input.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  assert.equal(input.value, "");
  assert.equal(empty.hidden, true);
  assert.ok(groups.every(group => !group.hidden));
  actor.statuses = new Set(["jj-caido", "jj-exausto"]);
  render();
  assert.equal(count.textContent, "2 ativas");
});

test("right-clicking Exausto once reduces its level exactly once after a sheet refresh", async t => {
  const { render, effect, exhausted, changes } = conditionPanel(t);
  effect.level = 3;
  render();
  await exhausted.fire("contextmenu");
  assert.equal(changes.length, 1);
  assert.equal(changes[0]["flags.Immortals-system.exaustoNivel"], 2);
  assert.equal(changes[0].changes[0].value, -3);
});

test("an active Exausto without a level flag stays at one on refresh and observers cannot change it", async t => {
  const { render, actor, effect, exhausted, custom, badge, changes } = conditionPanel(t);
  actor.isOwner = false;
  render();
  assert.equal(exhausted["aria-pressed"], "true");
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, "1×");
  assert.equal(exhausted.disabled, true);
  assert.equal(custom.disabled, true);
  effect.level = 3;
  await exhausted.fire("contextmenu");
  await exhausted.fire("click");
  assert.equal(changes.length, 0);
  effect.level = undefined;
  actor.isOwner = true;
  render();
  assert.equal(exhausted.disabled, false);
  assert.equal(custom.disabled, false);
  await exhausted.fire("click");
  assert.equal(changes.length, 1);
  assert.equal(changes[0]["flags.Immortals-system.exaustoNivel"], 2);
});

test("native effect expansion accepts SVG controls and still expands and collapses the real effect once", async () => {
  for (const tag of ["svg", "i", null]) {
    let previews = 0, renders = 0, inserts = 0;
    const icon = tag ? { classList: classes([]) } : null;
    const summary = { parentElement: { addEventListener() {} }, querySelectorAll: () => [],
      insertAdjacentHTML() { inserts++; } };
    const row = { dataset: { uuid: "Actor.pc.ActiveEffect.effect" }, classList: classes(["collapsed"]),
      querySelector(selector) { return selector.includes(".wrapper") ? summary : tag === "i" || selector.includes("svg") ? icon : null; } };
    const target = { closest: () => row };
    const effect = { id: "effect", isOwner: true, async getPreviewContext({ secrets }) { assert.equal(secrets, true); previews++; return {}; } };
    const app = { expandedSections: new Map() };
    const handler = new Function("foundry", "requestAnimationFrame", `return async function(target, { effect }={}) {${body}}`)(
      { applications: { handlebars: { async renderTemplate() { renders++; return '<div class="item-summary">Descrição real</div>'; } } } }, callback => callback());
    await handler.call({ app }, target, { effect });
    assert.equal(app.expandedSections.get("effects.effect"), true);
    assert.equal(row.classList.contains("collapsed"), false);
    await handler.call({ app }, target, { effect });
    assert.equal(app.expandedSections.get("effects.effect"), false);
    assert.equal(row.classList.contains("collapsed"), true);
    assert.equal(previews, 1);
    assert.equal(renders, 1);
    assert.equal(inserts, 1);
  }
});

test("the 2.0 effect context changes presentation while retaining native columns, IDs and 1.0 behavior", async () => {
  const sheet = readFileSync(new URL("../module/applications/actor/character-sheet.mjs", import.meta.url), "utf8");
  const contextBody = sheet.match(/async _prepareEffectsContext\(context, options\) \{([\s\S]*?)\n  \}/)[1];
  const columns = [{ id: "detail", width: 150, template: "detail.hbs" }, { id: "controls", width: 70, template: "controls.hbs" }, { id: "extension", template: "module.hbs" }];
  const categories = () => ({ passive: { type: "passive", label: "Passive", columns, effects: [{ id: "real-owned" }] }, inactive: { type: "inactive", label: "Inactive", columns, effects: [] } });
  for (const v2 of [true, false]) {
    const Sheet = new Function("Ruleset", "JJ_CONDITIONS", "getFulgorSecundaria", `return class extends class { async _prepareEffectsContext(context) { return context; } } { async _prepareEffectsContext(context, options) {${contextBody}} }`)(
      { isV2: () => v2 }, [{ id: "jj-caido", label: "Caído" }], getFulgorSecundaria);
    const instance = new Sheet(); instance.actor = { statuses: new Set(["jj-caido"]),
      system: { manipulation: { abilities: { fulgorNegro: { unlocked: true } } } },
      getFlag: (scope, key) => ({ fulgorPrimaria: 18, fulgorSecundaria: 10, fulgorZona: true })[key] };
    const context = await instance._prepareEffectsContext({ effects: categories() }, {});
    assert.equal(context.jjConditions[0].active, true);
    assert.equal(context.effects.passive.effects[0].id, "real-owned");
    assert.equal(context.effects.passive.columns[0].label, v2 ? "Origem" : undefined);
    assert.equal(context.effects.passive.columns[2].template, "module.hbs");
    assert.equal(context.effects.passive.label, v2 ? "Efeitos Passivos" : "Passive");
    assert.equal(context.jj2EffectsCount, v2 ? 1 : undefined);
    assert.equal(context.fulgorPrimaria, v2 ? 18 : undefined);
    assert.equal(context.fulgorSecundaria, v2 ? 10 : undefined);
    assert.equal(context.effects.passive.columns[1].template, v2 ? "systems/Immortals-system/templates/effects/columns/controls-2.hbs" : "controls.hbs");
  }
  assert.equal(columns[1].width, 70, "the native shared column definitions are not mutated");
});
