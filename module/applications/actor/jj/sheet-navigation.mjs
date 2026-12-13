/** Group only tabs already supplied by the sheet, including third-party additions. */
const groups = [
  ["Personagem", ["details", "features", "skills", "biography", "specialTraits"]],
  ["Em jogo", ["inventory", "spells", "effects"]],
  ["Cultivo e ofícios", ["cultivation", "cultivationManual", "beastEssence", "concepts", "professions"]]
];

export function groupSheetTabs(tabs) {
  const remaining = new Map(tabs.map(tab => [tab.id, tab]));
  const result = [];
  for (const [label, ids] of groups) {
    const entries = ids.map(id => remaining.get(id)).filter(Boolean);
    if (entries.length) result.push({label, entries});
    for (const id of ids) remaining.delete(id);
  }
  if (remaining.size) result.push({label: "Outras abas", entries: [...remaining.values()]});
  return result;
}

// A selector may contribute several headings. Only rendered sections are destinations.
const itemSections = [".items-list > .items-section", node =>
  node.dataset.groupOrigin === "jj-flaws" ? "Defeitos" : node.querySelector(".items-header h3")?.textContent];
const destinations = {
  details: [
    [".iw-martial-overview", "Combate"], [".jj2-saves", "Salvaguardas"], [".jj2-identity-grid", "Origem"],
    [".jj2-resistances", "Resistências"], [".jj2-extra-resources", "Recursos"],
    [".jj2-npc-classification", "Perfil"], [".jj2-npc-energy-settings", "Qi"],
    [".jj2-npc-armor", "Proteção"], [".jj2-npc-proficiency-panel", "Proficiência"],
    [".jj2-npc-death", "Morte"], [".iw-npc-loyalty", "Lealdade"]
  ],
  features: [
    [".iw-practice", "Evolução"], itemSections, [".iw-character-profile", "Perfil"]
  ],
  skills: [
    [".jj2-skill-group", node => node.querySelector("h3")?.textContent],
    [".jj2-weapons-panel", "Armas"], [".jj2-training-config", "Ajustes"]
  ],
  cultivation: [
    [".cult-subtabs", "Caminhos"], [".cult-advancement", "Avanço"], [".cult-resource-strip", "Qi e PI"],
    [".cult-body-practice", "Prática"], [".cult-pill-stock", "Pílulas"], ['[data-cult-section="realm-benefits"]', "Benefícios"],
    ['[data-cult-section="foundation"]', "Fundação"], ['[data-cult-section="manual"]', "Manual"],
    ['.cult-disclosure[data-cult-section$="-path"]', "Progressão"], [".iw-constitution-section", "Constituição"]
  ],
  cultivationManual: [
    [".iw-manual-cover", "Manual"], ['[data-feitico-slot="inata"]', "Fundamentos"],
    ['[data-feitico-slot="m1"]', "1ª manifestação"], ['[data-feitico-slot="m2"]', "2ª manifestação"],
    ['[data-feitico-slot="m3"]', "3ª manifestação"]
  ],
  beastEssence: [
    [".iw-essence-integrated", "Forma"], [".iw-essence-grants", "Concessões"],
    [".iw-essence-capabilities", "Habilidades"], [".iw-essence-token", "Token"], [".iw-essence-inventory", "Inventário"]
  ],
  inventory: [[".iw-inventory-overview", "Carga"], [".iw-wallet", "Moedas"], itemSections],
  spells: [[".iw-technique-summary", "Acerto e CD"], itemSections],
  effects: [itemSections, [".jj-conditions-section", "Condições"]],
  concepts: [
    ['[data-element-section="settings"]', "Treino"], ['[data-element-section="runtime"]', "Em curso"],
    [".iw-concept-atlas", "Elementos"], [".iw-concept-abilities-heading", "Habilidades"]
  ],
  professions: [
    [".iw-profession-tabs", "Ofícios"], [".iw-profession-kit", "Requisitos"],
    [".iw-refinement-reference", "Refinamento"], [".iw-profession-beast-work", "Domesticação"],
    [".iw-profession-catalog", "Catálogo"],
    [".iw-profession-ledger-label", "Registros"]
  ],
  biography: [[".top", "Traços"], [".middle", "Público"], [".bottom", "Detalhes"]],
  specialTraits: [["fieldset.card", node => node.querySelector("legend")?.textContent]]
};

export function sheetSections(tab) {
  const sections = [];
  for (const [selector, label] of destinations[tab.dataset.tab] ?? []) {
    for (const node of tab.querySelectorAll(selector)) {
      if (!node.offsetHeight || node.closest('[hidden], [aria-hidden="true"]')) continue;
      const name = (typeof label === "function" ? label(node) : label)?.trim();
      if (name) sections.push({node, name});
    }
  }
  return sections.sort((a, b) => a.node.compareDocumentPosition(b.node) & 4 ? -1 : 1);
}

export function jumpToSection(tab, node) {
  if (!tab.contains(node)) return;
  if (node.matches("details")) node.open = true;
  const view = tab.ownerDocument.defaultView;
  const gap = parseFloat(view.getComputedStyle(tab).scrollPaddingTop) || 0;
  // Keep this operation inside the active tab. Account for Foundry window scaling.
  const bounds = tab.getBoundingClientRect();
  const scale = bounds.height / tab.offsetHeight || 1;
  const top = (node.getBoundingClientRect().top - bounds.top) / scale;
  tab.scrollTop += top - gap - (node.matches(".jj2-saves,.jj2-resistances") ? 21 : 4);
}

const bindings = new WeakMap();

/** A named alternative to the icon rail. Rebind on native part replacement. */
export function mountSheetNavigation(element) {
  bindings.get(element)?.();
  const body = element.querySelector(".tab-body");
  const rail = element.querySelector(".jj2-tabs-nav");
  if (!body || !rail) return;
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  const create = (tag, className, text) => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const header = element.querySelector(".window-header");
  const comfort = header?.querySelector(".iw-comfort-toggle");
  if (comfort && !header.querySelector(".iw-fold-header")) {
    const fold = create("button", "iw-fold-header always-interactive");
    fold.type = "button";
    const refresh = () => {
      const folded = element.classList.contains("iw-header-folded");
      fold.textContent = folded ? "Exibir cabeçalho" : "Recolher cabeçalho";
      fold.setAttribute("aria-expanded", String(!folded));
    };
    fold.addEventListener("click", event => {
      event.stopPropagation();
      element.classList.toggle("iw-header-folded");
      refresh();
    });
    refresh();
    comfort.before(fold);
  }

  const bar = create("nav", "iw-sheet-nav");
  bar.setAttribute("aria-label", "Navegação da ficha");
  const picker = create("select", "iw-page-picker always-interactive");
  picker.setAttribute("aria-label", "Trocar de aba");
  const buttons = [...rail.querySelectorAll(":scope > button[data-tab]")];
  const tabs = buttons.map(button => ({
    id: button.dataset.tab, name: button.dataset.label || button.getAttribute("aria-label") || button.dataset.tab, button
  }));
  for (const {label, entries} of groupSheetTabs(tabs)) {
    const group = doc.createElement("optgroup");
    group.label = label;
    for (const {id, name} of entries) group.append(new view.Option(name, id));
    picker.append(group);
  }
  picker.addEventListener("change", event => {
    event.stopPropagation();
    tabs.find(tab => tab.id === picker.value)?.button.click();
  });
  function navigateRail(event) {
    const button = event.target.closest("button[data-tab]");
    const index = buttons.indexOf(button);
    if (index < 0 || event.ctrlKey || event.altKey || event.metaKey) return;
    const last = buttons.length - 1;
    const next = {Home: 0, End: last, ArrowUp: index ? index - 1 : last, ArrowDown: index < last ? index + 1 : 0};
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const target = buttons[next[event.key]];
    target.focus({preventScroll: true});
    target.click();
  }
  rail.addEventListener("keydown", navigateRail);

  const jumps = create("div", "iw-section-jumps");
  const links = create("div", "iw-section-links");
  const compact = create("select", "iw-section-picker always-interactive");
  compact.setAttribute("aria-label", "Ir para uma seção desta aba");
  jumps.append(links, compact);
  const backToTop = create("button", "iw-return-top always-interactive", "↑");
  backToTop.type = "button";
  backToTop.setAttribute("aria-label", "Voltar ao topo da aba");
  backToTop.dataset.tooltip = "Voltar ao topo da aba";
  backToTop.addEventListener("click", () => { if (active) active.scrollTop = 0; });
  bar.append(picker, jumps, backToTop);
  body.prepend(bar);

  let active, sections = [];
  function jump(index) {
    const target = sections[index]?.node;
    if (!target || !active.contains(target)) return;
    jumpToSection(active, target);
    // Resume keyboard navigation at the chosen section, including two-column skill lists.
    const focus = target.matches("details") ? target.querySelector("summary") : target;
    if (focus) {
      if (!focus.hasAttribute("tabindex") && !focus.matches("summary")) focus.tabIndex = -1;
      focus.focus({preventScroll: true});
    }
  }
  compact.addEventListener("change", event => {
    event.stopPropagation();
    if (compact.value !== "") jump(compact.value);
    compact.value = "";
  });
  function fit() {
    jumps.classList.toggle("is-compact", links.scrollWidth > jumps.clientWidth);
  }
  const resize = new view.ResizeObserver(entries => {
    if (active && entries.some(entry => entry.target === body)) rebuild();
    fit();
  });
  resize.observe(body);
  resize.observe(jumps);
  resize.observe(links);

  function rebuild() {
    const current = sheetSections(active);
    jumps.hidden = current.length === 0;
    if (current.length === sections.length && current.every(({node, name}, i) =>
      sections[i].node === node && sections[i].name === name)) return;
    sections = current;
    links.replaceChildren();
    compact.replaceChildren(new view.Option("Ir para a seção…", ""));
    for (const [index, {name}] of sections.entries()) {
      const link = create("button", "always-interactive", name);
      link.type = "button";
      link.addEventListener("click", () => jump(index));
      links.append(link);
      compact.append(new view.Option(name, String(index)));
    }
    fit();
  }
  // Lists, professions and cultivation paths update without a full sheet render.
  const contents = new view.MutationObserver(records => {
    if (records.some(record => !record.target.closest?.(".iw-profile-story,prose-mirror"))) rebuild();
  });
  function sync() {
    const page = body.querySelector(":scope > .tab.active");
    if (!page) return;
    picker.value = page.dataset.tab;
    for (const {button, id} of tabs) {
      const selected = id === page.dataset.tab;
      button.setAttribute("aria-pressed", String(selected));
      if (!selected) continue;
      const top = button.offsetTop;
      if (top < rail.scrollTop) rail.scrollTop = top;
      else if (top + button.offsetHeight > rail.scrollTop + rail.clientHeight) {
        rail.scrollTop = top + button.offsetHeight - rail.clientHeight;
      }
    }
    if (page === active) return;
    contents.disconnect();
    active = page;
    contents.observe(active, {childList: true, subtree: true, attributeFilter: ["hidden", "aria-hidden", "class", "open"]});
    rebuild();
  }
  const changes = new view.MutationObserver(sync);
  for (const tab of body.querySelectorAll(":scope > .tab")) changes.observe(tab, {attributeFilter: ["class"]});
  sync();
  bindings.set(element, () => {
    rail.removeEventListener("keydown", navigateRail);
    changes.disconnect();
    contents.disconnect();
    resize.disconnect();
    bar.remove();
    bindings.delete(element);
  });
}
