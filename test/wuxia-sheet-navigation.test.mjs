import assert from "node:assert/strict";
import {test} from "node:test";
import {LEGACY2_TABS} from "../module/applications/actor/jj/legacy2-sheet.mjs";
import {NPC2_TABS, npc2HiddenTabs} from "../module/applications/actor/jj/legacy2-npc-sheet.mjs";
import {groupSheetTabs, jumpToSection, sheetSections} from "../module/applications/actor/jj/sheet-navigation.mjs";

const asTabs = list => list.map(([id, name]) => ({id, name}));

test("named navigation retains every supplied tab and its native control exactly once", () => {
  for (const tabs of [asTabs(LEGACY2_TABS), asTabs(NPC2_TABS)]) {
    const groups = groupSheetTabs(tabs);
    assert.deepEqual(groups.map(g => g.label), ["Personagem", "Em jogo", "Cultivo e ofícios"]);
    const options = groups.flatMap(g => g.entries);
    assert.equal(options.length, tabs.length);
    assert.ok(tabs.every(tab => options.includes(tab)));
    assert.deepEqual(groups[1].entries.map(t => t.id), ["inventory", "spells", "effects"]);
  }
});

test("beast sheets do not regain hidden tabs and custom tabs keep their original order", () => {
  const hidden = npc2HiddenTabs({type: "npc", flags: {"Immortals-system": {npcNature: "beast"}}});
  const tabs = asTabs(NPC2_TABS).filter(tab => !hidden.includes(tab.id));
  const extra = [{id: "module-a"}, {id: "module-b"}];
  const groups = groupSheetTabs([...tabs, ...extra]);
  assert.deepEqual(groups.at(-1).entries, extra);
  assert.ok(groups.every(g => g.entries.every(tab => !["professions", "biography"].includes(tab.id))));
  assert.deepEqual(groupSheetTabs([]), []);
});

function section(order, textContent) {
  return {
    order, dataset: {}, offsetHeight: 90,
    closest() { return null; },
    querySelector() { return {textContent}; },
    compareDocumentPosition(other) { return other.order > order ? 4 : 2; }
  };
}

test("shortcuts follow rendered sections, skip hidden panes and update after switching paths", () => {
  const path = section(0), advancement = section(1), pills = section(2), qi = section(3);
  const nodes = new Map([[".cult-subtabs", path], [".cult-advancement", advancement],
    [".cult-pill-stock", pills], [".cult-resource-strip", qi]]);
  const tab = {dataset: {tab: "cultivation"}, querySelectorAll: selector => nodes.has(selector) ? [nodes.get(selector)] : []};
  pills.offsetHeight = 0;
  assert.deepEqual(sheetSections(tab).map(s => s.name), ["Caminhos", "Avanço", "Qi e PI"]);
  pills.offsetHeight = 70;
  qi.closest = () => ({hidden: true});
  assert.deepEqual(sheetSections(tab).map(s => s.name), ["Caminhos", "Avanço", "Pílulas"]);
});

test("feature destinations use section titles without counters or shortcuts for individual flaws", () => {
  const flaws = section(2, "Defeitos2/3");
  flaws.dataset.groupOrigin = "jj-flaws";
  const sections = [section(1, "  Habilidades de Qi "), flaws, section(3, " ")];
  const tab = {dataset: {tab: "features"}, querySelectorAll: selector =>
    selector === ".items-list > .items-section" ? sections : []};
  assert.deepEqual(sheetSections(tab).map(s => s.name), ["Habilidades de Qi", "Defeitos"]);
});

test("jumping opens the selected details, respects scaling and leaves room for sticky search", () => {
  const node = {
    matches: selector => selector === "details",
    getBoundingClientRect() { assert.ok(this.open); return {top: 250}; }
  };
  const tab = {
    contains: item => item === node,
    scrollTop: 50, offsetHeight: 400, getBoundingClientRect: () => ({top: 100, height: 300}),
    ownerDocument: {defaultView: {getComputedStyle: () => ({scrollPaddingTop: "52px"})}}
  };
  jumpToSection(tab, {});
  assert.equal(tab.scrollTop, 50);
  jumpToSection(tab, node);
  assert.equal(tab.scrollTop, 50 + 200 - 52 - 4);
});
