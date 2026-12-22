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

// Flag paths use dots as separators. A synthetic actor's UUID includes the scene and token.
function tabPreferenceKey(actor) {
  return "sheetPrefs.hiddenTabs." + actor.uuid.replaceAll(".", "_");
}

export function hiddenSheetTabs(user, actor, tabs) {
  const saved = user.getFlag("Immortals-system", tabPreferenceKey(actor));
  const hidden = new Set(Array.isArray(saved) ? saved.filter(id => typeof id === "string") : []);
  // Ownership or NPC nature can change the set of available tabs between visits.
  if (tabs.length && tabs.every(tab => hidden.has(tab.id))) hidden.delete(tabs[0].id);
  return hidden;
}

export function saveHiddenSheetTabs(user, actor, hidden) {
  return user.setFlag("Immortals-system", tabPreferenceKey(actor), [...hidden]);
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
  // The path selector stays pinned while the cultivation panel scrolls.
  if (node.matches(".cult-subtabs")) {
    tab.scrollTop = 0;
    return;
  }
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

function tabIcon(button) {
  const icon = button.querySelector(".iw-tab-art, svg")?.cloneNode(true);
  icon?.setAttribute("aria-hidden", "true");
  return icon;
}

/** Only list the controls already granted by the sheet. Nothing here is actor form data. */
function tabPreferences(element, actor, create, tabs, onVisibilityChange) {
  const user = game.user;
  const trigger = create("button", "iw-tabs-config always-interactive", "Abas");
  trigger.type = "button";
  trigger.dataset.tooltip = "Escolher abas visíveis";
  const eye = element.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg");
  eye.setAttribute("viewBox", "0 0 24 24");
  eye.setAttribute("aria-hidden", "true");
  eye.innerHTML = '<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>';
  trigger.prepend(eye);
  trigger.setAttribute("aria-expanded", "false");
  const panel = create("section", "iw-tabs-panel");
  panel.id = element.id + "-visible-tabs";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Abas visíveis");
  trigger.setAttribute("aria-controls", panel.id);
  const heading = create("div", "iw-tabs-heading");
  const reset = create("button", "iw-tabs-reset always-interactive", "Mostrar todas");
  reset.type = "button";
  heading.append(create("h2", "", "Abas visíveis"), reset);
  const list = create("div", "iw-tabs-list");
  const note = create("small", "iw-tabs-note");
  note.setAttribute("aria-live", "polite");
  panel.append(heading, list, note);

  let hidden = hiddenSheetTabs(user, actor, tabs);
  let saved = hidden;
  let saving = false;
  for (const tab of tabs) {
    const label = create("label", "iw-tabs-choice");
    const icon = tabIcon(tab.button);
    if (icon) label.append(icon);
    const input = create("input", "always-interactive");
    input.type = "checkbox";
    input.dataset.iwTab = tab.id;
    input.addEventListener("change", event => {
      event.stopPropagation();
      const next = new Set(hidden);
      if (input.checked) next.delete(tab.id);
      else next.add(tab.id);
      if (tabs.every(entry => next.has(entry.id))) {
        input.checked = true;
        return;
      }
      update(next);
    });
    label.append(create("span", "", tab.name), input);
    list.append(label);
    tab.input = input;
  }
  reset.addEventListener("click", () => {
    list.querySelector("input:not(:disabled)")?.focus();
    update(new Set());
  });

  function apply() {
    const count = tabs.filter(tab => !hidden.has(tab.id)).length;
    for (const {id, input, button} of tabs) {
      button.hidden = hidden.has(id);
      input.checked = !button.hidden;
      input.disabled = input.checked && count === 1;
    }
    reset.disabled = count === tabs.length;
    note.textContent = count === 1 ? "Mantenha pelo menos uma aba visível." : "Esta escolha vale só para você nesta ficha.";
    onVisibilityChange();
  }

  // Keep rapid clicks responsive and serialize writes to the same user flag.
  async function update(next) {
    hidden = next;
    apply();
    if (saving) return;
    saving = true;
    try {
      while (hidden !== saved) {
        const snapshot = hidden;
        await saveHiddenSheetTabs(user, actor, snapshot);
        saved = snapshot;
      }
    } catch (error) {
      hidden = saved;
      if (panel.parentElement) apply();
      ui.notifications.error("Não foi possível salvar as abas visíveis.");
      console.error("Immortals | Abas visíveis", error);
    } finally {
      saving = false;
    }
  }
  return {trigger, panel, apply};
}

/** A named alternative to the icon rail. Rebind on native part replacement. */
export function mountSheetNavigation(element, actor) {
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

  if (!header) return;
  const toggle = create("button", "iw-index-toggle always-interactive", "Índice");
  toggle.type = "button";
  const panel = create("nav", "iw-sheet-index");
  panel.id = element.id + "-wuxia-index";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Índice da ficha");
  toggle.setAttribute("aria-controls", panel.id);
  toggle.setAttribute("aria-expanded", "false");
  header.insertBefore(toggle, header.querySelector(".iw-fold-header") ?? comfort);
  const pages = create("div", "iw-index-pages");
  const outline = create("div", "iw-index-outline");
  const title = create("div", "iw-index-title");
  const sections = create("div", "iw-index-sections");
  const back = create("button", "iw-return-top always-interactive", "Voltar ao topo");
  back.type = "button";
  outline.append(title, sections, back);
  panel.append(pages, outline);
  element.append(panel);

  const tabs = [...rail.querySelectorAll(":scope > button[data-tab]:not([hidden])")].map(button => ({
    id: button.dataset.tab, name: button.dataset.label || button.getAttribute("aria-label") || button.dataset.tab, button
  }));
  for (const tab of tabs) {
    const link = create("button", "always-interactive", tab.name);
    link.type = "button";
    const icon = tabIcon(tab.button);
    if (icon) link.prepend(icon);
    link.addEventListener("click", () => {
      closeIndex();
      tab.button.focus({preventScroll: true});
      tab.button.click();
    });
    tab.link = link;
  }

  let active;
  let visible = tabs;
  function updateVisibility() {
    visible = tabs.filter(tab => !tab.button.hidden);
    pages.replaceChildren();
    for (const {label, entries} of groupSheetTabs(visible)) {
      pages.append(create("div", "iw-index-title", label), ...entries.map(tab => tab.link));
    }
    sync();
  }

  const prefs = actor?.uuid && tabs.length ? tabPreferences(element, actor, create, tabs, updateVisibility) : null;
  if (prefs) {
    toggle.after(prefs.trigger);
    element.append(prefs.panel);
    prefs.trigger.addEventListener("click", event => {
      event.stopPropagation();
      if (!prefs.panel.hidden) return closePreferences(true);
      closeIndex();
      if (comfort?.getAttribute("aria-expanded") === "true") comfort.click();
      prefs.panel.hidden = false;
      prefs.trigger.setAttribute("aria-expanded", "true");
      prefs.panel.querySelector("input:not(:disabled)")?.focus({preventScroll: true});
    });
    prefs.panel.addEventListener("focusout", event => {
      // A click on a label briefly clears focus before it moves to the checkbox.
      if (!event.relatedTarget && prefs.panel.matches(":active")) return;
      if (!prefs.panel.contains(event.relatedTarget) && event.relatedTarget !== prefs.trigger) closePreferences();
    });
  }
  function closePreferences(restoreFocus = false) {
    if (!prefs || prefs.panel.hidden) return;
    prefs.panel.hidden = true;
    prefs.trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) prefs.trigger.focus({preventScroll: true});
  }
  function closeIndex(restoreFocus = false) {
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (restoreFocus) toggle.focus({preventScroll: true});
  }
  function openIndex() {
    closePreferences();
    sync();
    if (!active) return;
    if (comfort?.getAttribute("aria-expanded") === "true") comfort.click();
    const current = tabs.find(tab => tab.id === active.dataset.tab);
    title.textContent = current?.name ?? "Nesta aba";
    sections.replaceChildren();
    // Resolve live destinations only on demand, including the current cultivation path.
    for (const {node, name} of sheetSections(active)) {
      const jump = create("button", "always-interactive", name);
      jump.type = "button";
      jump.addEventListener("click", () => {
        closeIndex();
        if (!active.contains(node)) return;
        jumpToSection(active, node);
        const focus = node.matches("details") ? node.querySelector("summary") : node;
        if (!focus) return;
        if (!focus.hasAttribute("tabindex") && !focus.matches("summary")) focus.tabIndex = -1;
        focus.focus({preventScroll: true});
      });
      sections.append(jump);
    }
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    outline.scrollTop = 0;
    (current?.link ?? back).focus({preventScroll: true});
    if (current) pages.scrollTop = Math.max(0, current.link.offsetTop - pages.clientHeight / 2);
  }
  toggle.addEventListener("click", event => {
    event.stopPropagation();
    if (panel.hidden) openIndex();
    else closeIndex(true);
  });
  back.addEventListener("click", () => {
    closeIndex(true);
    active.scrollTop = 0;
  });
  panel.addEventListener("focusout", event => {
    if (!panel.contains(event.relatedTarget) && event.relatedTarget !== toggle) closeIndex();
  });
  function dismiss(event) {
    if (panel.hidden && (!prefs || prefs.panel.hidden)) return;
    if (event.type === "keydown") {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (panel.hidden) closePreferences(true);
      else closeIndex(true);
      return;
    }
    if (!panel.contains(event.target) && !toggle.contains(event.target)) closeIndex();
    if (prefs && !prefs.panel.contains(event.target) && !prefs.trigger.contains(event.target)) closePreferences();
  }
  element.addEventListener("keydown", dismiss, true);
  element.addEventListener("pointerdown", dismiss, true);

  function navigateRail(event) {
    const button = event.target.closest("button[data-tab]");
    const buttons = visible.map(tab => tab.button);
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

  function sync() {
    const page = body.querySelector(":scope > .tab.active");
    if (!page) return;
    // Let Foundry perform the switch so tabGroups, the sidebar and the page agree.
    if (visible.length && tabs.some(tab => tab.id === page.dataset.tab && tab.button.hidden)) {
      visible[0].button.click();
      return;
    }
    if (page !== active) closeIndex();
    active = page;
    for (const {button, link, id} of tabs) {
      const selected = id === page.dataset.tab;
      button.setAttribute("aria-pressed", String(selected));
      if (!selected) {
        link.removeAttribute("aria-current");
        continue;
      }
      link.setAttribute("aria-current", "page");
      const top = button.offsetTop;
      if (top < rail.scrollTop) rail.scrollTop = top;
      else if (top + button.offsetHeight > rail.scrollTop + rail.clientHeight) {
        rail.scrollTop = top + button.offsetHeight - rail.clientHeight;
      }
    }
  }
  const changes = new view.MutationObserver(sync);
  for (const tab of body.querySelectorAll(":scope > .tab")) changes.observe(tab, {attributeFilter: ["class"]});
  if (prefs) prefs.apply();
  else updateVisibility();
  bindings.set(element, () => {
    rail.removeEventListener("keydown", navigateRail);
    element.removeEventListener("keydown", dismiss, true);
    element.removeEventListener("pointerdown", dismiss, true);
    changes.disconnect();
    for (const tab of tabs) tab.button.hidden = false;
    prefs?.trigger.remove();
    prefs?.panel.remove();
    panel.remove();
    toggle.remove();
    bindings.delete(element);
  });
}
