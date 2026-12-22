import assert from "node:assert/strict";
import { test } from "node:test";
import { bindRollBreakdown, rollDetails } from "../module/dice/roll-details.mjs";

function evaluated() {
  const die = { faces: 20, total: 13, results: [{ result: 2, active: false }, { result: 13, active: true }] };
  return {
    dice: [die], formula: "2d20kh - 3", result: "13 - 3", total: 10, options: {},
    terms: [die, { operator: "-" }, { number: 3, total: 3 }],
    evaluate() { assert.fail("A result must never be rolled again"); }
  };
}

function fixture() {
  const message = { id: "result", visible: true, isContentVisible: true, rolls: [evaluated()] };
  const host = { dataset: { messageId: message.id } };
  const parent = { id: "card", visible: true, isContentVisible: true };
  globalThis.game = { messages: new Map([[message.id, message], [parent.id, parent]]) };
  const rendered = [];
  globalThis.foundry = {
    applications: { handlebars: {
      async renderTemplate(path, data) {
        assert.match(path, /\/roll-details\.hbs$/);
        rendered.push(data.parts);
        return "Rendered";
      }
    } }
  };
  const listeners = new Set();
  const popover = {
    isConnected: true, dataset: { immortalsRoll: "0" }, innerHTML: "",
    previousElementSibling: { matches: () => true },
    closest(selector) { return selector.startsWith(".chat-message") ? host : this.summary; },
    addEventListener(type, fn) { assert.equal(type, "beforetoggle"); listeners.add(fn); },
    replaceChildren() { this.innerHTML = ""; },
    async open() {
      let canceled = false;
      const event = { currentTarget: this, newState: "open", preventDefault() { canceled = true; } };
      await Promise.all([...listeners].map(fn => fn(event)));
      return !canceled;
    }
  };
  bindRollBreakdown(popover);
  bindRollBreakdown(popover);
  assert.equal(listeners.size, 1);
  assert.equal(popover.previousElementSibling.popoverTargetElement, popover);
  return { host, message, parent, popover, rendered };
}

test("keeps discarded faces and uses the signed, evaluated die subtotal", () => {
  const part = rollDetails(evaluated());
  assert.equal(part.modifier, "-3");
  assert.equal(part.dice, 13);
  assert.ok(part.faces[0].discarded);
  assert.ok(!part.faces[1].discarded);
});

test("unknown operators and clamped damage do not invent a modifier", () => {
  const roll = evaluated();
  roll.terms[1].operator = "*";
  roll.total = 39;
  roll.result = "13 * 3";
  assert.equal(rollDetails(roll).equation, roll.result);
  assert.equal(rollDetails(roll).split, undefined);
  roll.total = -4;
  assert.equal(rollDetails(roll, { damage: true }).total, 0);
});

test("a popover only computes on open, deduplicates pending work and refreshes a replaced roll", async () => {
  const { popover, message, rendered } = fixture();
  assert.equal(rendered.length, 0);
  await Promise.all([popover.open(), popover.open()]);
  await popover.open();
  assert.equal(rendered.length, 1);
  message.rolls[0] = evaluated();
  await popover.open();
  assert.equal(rendered.length, 2);
  message.isContentVisible = false;
  assert.equal(await popover.open(), false);
  assert.equal(popover.innerHTML, "");
});

test("a summary uses the source roll and requires both audiences and the origin", async () => {
  const { host, parent, message, popover, rendered } = fixture();
  host.dataset.messageId = parent.id;
  popover.summary = { dataset: { messageId: message.id } };
  assert.equal(await popover.open(), false);
  message.getOriginatingMessage = () => parent;
  message.isContentVisible = false;
  assert.equal(await popover.open(), false);
  message.isContentVisible = true;
  parent.visible = false;
  assert.equal(await popover.open(), false);
  parent.visible = true;
  assert.equal(await popover.open(), true);
  assert.equal(rendered.length, 1);
});

test("losing access mid-render discards the generated details", async () => {
  const { message, popover } = fixture();
  const pending = popover.open();
  message.isContentVisible = false;
  await pending;
  assert.equal(popover.innerHTML, "");
});

test("damage and healing preserve their own types and compute only once per popover", async () => {
  const { message, popover, rendered } = fixture();
  globalThis.CONFIG = { DND5E: { damageTypes: { fire: { label: "Fogo" } }, healingTypes: { heal: { label: "Cura" } } } };
  popover.dataset.immortalsRoll = "damage";
  let deliveries = 0;
  message.system = { getDisplayRolls() {
    deliveries++;
    return ["fire", "heal"].map(type => ({ ...evaluated(), options: { type } }));
  } };
  assert.equal(deliveries, 0);
  await popover.open();
  await popover.open();
  assert.equal(deliveries, 1);
  assert.deepEqual(rendered[0].map(p => p.label), ["Fogo", "Cura"]);
});
