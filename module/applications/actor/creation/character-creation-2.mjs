import { CULTIVATOR_UUID, canStartCreation } from "../../../systems/wuxia-character.mjs";
import Ruleset from "../../../systems/ruleset.mjs";
import { CREATION_STEPS, ABILITY_KEYS, creationBudgets, styleRules, rankSpent,
  chooseCreationStyle, chooseCreationPath, creationPathOptions, creationSpecializationSlots, creationPrimaryOptions, creationSpecializationScope, allocateCreationRank, toggleCreationSpecialization, evaluateCreationSpecialization, creationSpeciesGroups, validateCreation, creationOrigins, creationCultivation,
  PENALIDADE_VITAL_NOME, penalidadeVitalUuid } from "./creation-model-2.mjs";
import { creationCustomizationCategory, loadCreationCatalog, resolveCreationDocument } from "./creation-catalog-2.mjs";
import { commitCreation } from "./creation-completion-2.mjs";
import { restoreCreationDraft, saveCreationDraft, clearCreationDraft } from "./creation-draft-storage-2.mjs";
import { CUSTOMIZATION_SECTIONS } from "../jj/legacy2-customization.mjs";
const limiteDaSecao = (category) => CUSTOMIZATION_SECTIONS.find(s => s.id === category)?.max ?? Infinity;
import { SKILL_GROUPS } from "../jj/legacy2-sheet.mjs";
import { WEAPON_GROUPS, CONVERSAO_DEFEITO, pontosDoItem } from "../../../systems/legacy2-proficiencies.mjs";
import { ALTERNATIVE_SAVES, alternativeSavesEnabled } from "../../../systems/legacy2-alternative-saves.mjs";
import { buildCreationTree } from "./creation-tree-2.mjs";
import { SkillTreeViewport } from "../jj/skill-tree-viewport-2.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const openApps = new Map();
const labels = { str: "Força", dex: "Agilidade", con: "Constituição", int: "Intelecto", wis: "Sabedoria", cha: "Presença" };
const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Three-stage creation; every edit belongs to a draft until the native completion batch. */
export default class JujutsuCharacterCreation extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "jj2-character-creation", tag: "div", classes: ["dnd5e2", "jj2-character-creation", "theme-dark"],
    window: { frame: false, positioned: false },
    actions: {
      step: this.onStep, next: this.onNext, back: this.onBack, cancel: this.onCancel,
      species: this.onSpecies, background: this.onBackground, style: this.onStyle, path: this.onPath, ability: this.onAbility, rank: this.onRank,
      specialization: this.onSpecialization, category: this.onCategory, focus: this.onFocus,
      selecionar: this.onFocus, categoria: this.onCategory, requisito: this.onRequirement,
      aprender: this.onSpecialization, esquecer: this.onSpecialization,
      ampliar: this.onZoomIn, reduzir: this.onZoomOut, ajustar: this.onMapFit, centralizar: this.onMapReset,
      customization: this.onCustomization, browseCustomization: this.onBrowseCustomization,
      penalidadeVital: this.onPenalidadeVital,
      profile: this.onProfile, token: this.onToken, copyPortrait: this.onCopyPortrait, finish: this.onFinish
    }
  };

  static PARTS = { main: { template: "systems/Immortals-system/templates/actors/creation/creation-2.hbs",
    templates: ["systems/Immortals-system/templates/actors/parts/jj2-icon.hbs", "systems/Immortals-system/templates/actors/apps/skill-tree-2.hbs"],
    scrollable: [".jj2c-content", ".jj2c-list", ".jj2c-detail", ".jj2m-detail", ".jj2m-categories", ".jj2c-prof-list"] } };

  constructor(actor, options = {}) {
    super({ ...options, id: `jj2-character-creation-${actor.id}` });
    this.actor = actor;
    this.draft = restoreCreationDraft(actor);
    this.creationClosed = false;
    this.catalog = null; this.category = null; this.focus = null; this.search = ""; this.errors = []; this.busy = false;
    this.mapView = new SkillTreeViewport();
    for (const href of ["systems/Immortals-system/less/jujutsu-skill-tree-2.css", "systems/Immortals-system/less/character-creation-2.css"]) {
      if (!document.querySelector(`link[href="${href}"]`)) {
        const link = document.createElement("link"); link.rel = "stylesheet"; link.href = href; document.head.append(link);
      }
    }
  }

  render(...args) {
    if (this.draft && !this.creationClosed) saveCreationDraft(this.actor, this.draft);
    return super.render(...args);
  }

  get style() { return this.catalog?.styles.find(doc => doc.uuid === this.draft.style); }

  get attributeBudget() { return creationBudgets(this.style, this.draft.caminho, this.draft, this.catalog).attributes; }

  canChangeAbility(key, delta, remaining) {
    const value = this.draft.abilities[key] + delta;
    return !this.busy && Number.isInteger(value) && value >= 1 && value <= 6 && (delta < 0 || remaining >= delta);
  }

  captureInputs() {
    for (const field of this.element?.querySelectorAll("[data-creation-field]") ?? []) {
      const key = field.dataset.creationField;
      if (key.startsWith("abilities.")) this.draft.abilities[key.split(".")[1]] = Number(field.value);
      else if (key.startsWith("physical.")) this.draft.physical[key.split(".")[1]] = field.value;
      else this.draft[key] = field.value;
    }
  }

  refreshInputValidation() {
    const errors = validateCreation(this.draft, this.catalog, this.draft.step);
    const advance = this.element.querySelector("[data-creation-advance]");
    if (advance) advance.disabled = this.busy || errors.length > 0;

    const list = this.element.querySelector("[data-creation-errors]");
    const hint = this.element.querySelector("[data-creation-hint]");
    if (list && hint) {
      list.replaceChildren(...errors.map(({ message }) => {
        const item = document.createElement("li");
        item.textContent = message;
        return item;
      }));
      list.hidden = !errors.length;
      hint.hidden = !!errors.length;
    }
    if (this.draft.step !== 0) return;

    const spent = rankSpent(this.draft.abilities);
    const remaining = this.attributeBudget - spent;
    const spentLabel = this.element.querySelector("[data-attributes-spent]");
    const remainingLabel = this.element.querySelector("[data-attributes-remaining]");
    if (spentLabel) spentLabel.textContent = spent;
    if (remainingLabel) remainingLabel.textContent = remaining;
    for (const button of this.element.querySelectorAll('[data-action="ability"]')) {
      button.disabled = !this.canChangeAbility(button.dataset.key, Number(button.dataset.delta), remaining);
    }
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    this.catalog ??= await loadCreationCatalog();
    if (this.catalog.wuxia && this.draft.style !== CULTIVATOR_UUID) chooseCreationStyle(this.draft, this.catalog.styles[0]);
    const draft = this.draft, catalog = this.catalog, style = this.style, budget = creationBudgets(style, draft.caminho, draft, catalog);
    const slots = creationSpecializationSlots(style, draft.caminho, catalog.wuxia ? budget.specializations : undefined);
    const text = normalize(this.search), matches = doc => !text || normalize(doc.name ?? doc.nome).includes(text);
    const { background, species } = creationOrigins(draft, catalog);
    const cultivation = creationCultivation(draft, catalog);
    const cards = (docs, selection) => docs.map(doc => ({ uuid: doc.uuid, name: doc.name, img: doc.img, selected: doc.uuid === selection }));
    const speciesGroups = catalog.wuxia
      ? [{ tipo: "Espécies", cards: cards((catalog.species ?? []).filter(matches), draft.species) }]
      : creationSpeciesGroups(catalog.species, matches).map(group => ({ ...group, cards: cards(group.cards, draft.species) }));
    const categories = catalog.graph.categorias ?? [];
    this.category ??= categories[0]?.nome;
    const tree = buildCreationTree(draft, style, catalog, { category: this.category, focus: this.focus,
      search: this.search, busy: this.busy, ocultas: game.settings.get("Immortals-system", "especializacoesOcultas") ?? {} });
    this.category = tree.categoria.nome;
    const selected = tree.selecionado;
    const renderDescription = async doc => doc ? foundry.applications.ux.TextEditor.implementation.enrichHTML(
      doc.descricao ?? doc.system?.description?.value ?? "", { secrets: this.actor.isOwner, relativeTo: this.actor,
        rollData: this.actor.getRollData?.() ?? {} }) : "";
    const [speciesHTML, backgroundHTML, detailHTML] = await Promise.all([
      renderDescription(species), renderDescription(background), renderDescription(selected ?? style)
    ]);
    tree.selecionadoHtml = selected ? detailHTML : "";
    tree.styleDetail = style;tree.styleHTML = selected ? "" : detailHTML;
    this.tree = tree;
    const sharedSpent=Object.values(draft.proficiencies).reduce((sum,group)=>sum+rankSpent(group),0);
    const remainingFor=category=>budget.sharedProficiency ? budget.sharedProficiency-sharedSpent : budget[category]-rankSpent(draft.proficiencies[category]);
    const rankRows = (category, rows) => ({ category, label: { saves: "Salvaguardas", armas: "Tipos de Arma", skills: "Perícias" }[category],
      budget: budget.sharedProficiency || budget[category], spent: rankSpent(draft.proficiencies[category]),
      remaining: remainingFor(category),
      rows: rows.map(([key, label, icon]) => { const rank = draft.proficiencies[category][key]; return { key, label, icon, rank,
        rankLabel: Ruleset.rankLabel(rank), dots: [0,1,2,3,4].map(value => ({ value, selected: value === rank,
          filled: value > 0 && value <= rank, disabled: this.busy || (value > rank && value - rank > remainingFor(category)) })) }; }) });
    const orcamentoAtributos = budget.attributes;
    const attributesSpent = rankSpent(draft.abilities);
    const attributesRemaining = orcamentoAtributos - attributesSpent;
    const errors = validateCreation(draft, catalog, draft.step);
    Object.assign(context, { rootId: this.id, draft, busy: this.busy, errors: this.errors.length ? this.errors : errors, search: this.search,
      stepOrigin: draft.step === 0, stepStyle: draft.step === 1, stepPersonalization: draft.step === 2,
      steps: CREATION_STEPS.map((step, index) => ({ ...step, index, number: index + 1, active: draft.step === index, completed: draft.step > index })),
      canAdvance: !this.busy && !errors.length, canBack: !this.busy && draft.step > 0,
      speciesGroups, backgroundCards: cards((catalog.backgrounds ?? []).filter(matches), draft.background),
      hasBackgrounds: catalog.wuxia, noSpecies: !draft.species, noBackground: !draft.background,
      species, speciesHTML, background, backgroundHTML, cultivation,
      abilities: ABILITY_KEYS.map(key => ({ key, label: labels[key], icon: key, abbreviation: {str:"FOR",dex:"AGI",con:"CON",int:"INT",wis:"SAB",cha:"PRE"}[key],
        value: draft.abilities[key], decreaseDisabled: !this.canChangeAbility(key, -1, attributesRemaining),
        increaseDisabled: !this.canChangeAbility(key, 1, attributesRemaining) })),
      attributesSpent, attributesRemaining,
      orcamentoAtributos,
      sharedProficiency: budget.sharedProficiency || 0, proficiencyRemaining: (budget.sharedProficiency || 0)-sharedSpent,
      hasRequiredWeaponChoice: [draft.background, draft.species, draft.style].some(uuid => catalog.weaponChoices?.has(uuid)),
      styleCards: catalog.styles.map(doc => ({ uuid: doc.uuid, name: doc.name, img: doc.img, selected: doc.uuid === draft.style,
        ...styleRules(doc), points: creationBudgets(doc) })), style, budget,
      specializationScope: creationSpecializationScope(style),
      pathOptions: creationPathOptions(style).map(caminho => ({ ...caminho, selected: caminho.id === draft.caminho })),
      slotHints: slots.grupos.map(grupo => `${grupo.quantidade} de ${grupo.rotulo}`),
      primaryOptions: creationPrimaryOptions(style)
        .map(key => ({ key, label: labels[key] ?? key, selected: key === draft.primary })),
      tree, specializationsSpent: draft.specializations.length, specializationsRemaining: budget.specializations - draft.specializations.length,
      selectedDetail: selected ?? style, detailHTML,
      proficiencyPanels: [rankRows("saves", alternativeSavesEnabled()
        ? ALTERNATIVE_SAVES.map(save => [save.key, save.label, save.icon]) : ABILITY_KEYS.map(key => [key, labels[key],key])),
        rankRows("armas", WEAPON_GROUPS.map(group => [group.key, group.label, "weapons"])),
        rankRows("skills", SKILL_GROUPS.flatMap(group => group.skills.map(([key,label,ability]) => [key,label,ability])))],
      physicalFields: [["height","Altura"],["hair","Cabelo"],["weight","Peso"],["gender","Gênero"],["skin","Pele"],["age","Idade"]].map(([key,label])=>({key,label,value:draft.physical[key]})),
      customizationSections: CUSTOMIZATION_SECTIONS.map(section => {
        const options = catalog.customization[section.id].map(doc => ({ uuid: doc.uuid,
          name: String(doc.name ?? "").replace(/\s*\(\d+\s*pontos?\)/i, "").trim(), img: doc.img,
          desc: String(doc.system?.description?.value ?? "").trim(),
          picked: draft.customization[section.id].includes(doc.uuid) }));
        // Defeitos vêm em 1/3/5 pontos: agrupa quando TODOS pontuam (flag do
        // importador ou sufixo "(N pontos)" no nome).
        const porNome = new Map(catalog.customization[section.id].map(doc => [doc.uuid, doc]));
        const grupos = new Map();
        const todosComPontos = options.length > 0 && options.every(item =>
          pontosDoItem(porNome.get(item.uuid)) > 0);
        const groups = todosComPontos
          ? [...options.reduce((mapa, item) => {
              const n = pontosDoItem(porNome.get(item.uuid));
              mapa.set(n, [...(mapa.get(n) ?? []), item]);
              return mapa;
            }, new Map()).entries()].sort((a, b) => a[0] - b[0])
            .map(([pontos, lista]) => ({ rotulo: `${pontos} ${pontos > 1 ? "Pontos" : "Ponto"}`,
              options: lista.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) }))
          : [];
        // Defeitos convertidos em Proficiência: cada 2 Pontos de Defeito
        // = 1 Ponto de Proficiência na ficha (sobe arma/salvaguarda/perícia).
        const pontosSelecionados = section.id === "jj-flaws"
          ? draft.customization["jj-flaws"].reduce((total, uuid) =>
              total + pontosDoItem(porNome.get(uuid)), 0)
          : 0;
        // Penalidade de Vida/Energia: botões de escolha quando ela está marcada.
        const escolhaVital = section.id === "jj-variant-penalties" ? {
          ativa: draft.customization["jj-variant-penalties"].includes(penalidadeVitalUuid(catalog)),
          vida: draft.penalidadeVital === "vida", energia: draft.penalidadeVital === "energia" } : null;
        return { ...section,
          label: section.id === "jj-variant-penalties" ? "Desvantagens" : section.label,
          count: draft.customization[section.id].length, options, groups,
          ...(section.id === "jj-flaws" ? { notaDefeitos: pontosSelecionados > 0
            ? `Cada 2 Pontos de Defeito = 1 Ponto de Proficiência na ficha. Selecionados: ${pontosSelecionados} ponto(s) → +${Math.floor(pontosSelecionados / CONVERSAO_DEFEITO)} de Proficiência.`
            : "Cada 2 Pontos de Defeito = 1 Ponto de Proficiência na ficha (sobe arma, salvaguarda e perícia)." } : {}),
          ...(escolhaVital ? { escolhaVital } : {}) };
      })
    });
    return context;
  }

  _onRender(context, options) {
    super._onRender(context, options);
    if (!this._mounted) { this.element.style.zIndex = String(++ApplicationV2._maxZ); this._mounted = true; }
    this.element.querySelectorAll("[data-creation-field]").forEach(field => {
      const key = field.dataset.creationField;
      const live = key.startsWith("abilities.") || key === "name";
      field.addEventListener(key === "primary" ? "change" : "input", () => {
        if (this.busy || this.creationClosed) return;
        this.captureInputs();
        if (key === "primary") {
          this.errors = [];
          this.render();
          return;
        }
        saveCreationDraft(this.actor, this.draft);
        if (live) {
          this.errors = [];
          this.refreshInputValidation();
        }
      });
    });
    const search = this.element.querySelector("[data-creation-search]");
    search?.addEventListener("input", () => { this.search = search.value; clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(async () => {
        const focused = document.activeElement === search;
        const step = this.draft.step;
        const selection = focused ? [search.selectionStart, search.selectionEnd] : null;
        this.captureInputs();
        await this.render();
        if (focused && this.draft.step === step) {
          const current = this.element?.querySelector("[data-creation-search]");
          if (document.activeElement === document.body) current?.focus({preventScroll: true});
          if (current && document.activeElement === current && selection) current.setSelectionRange(...selection);
        }
        const match = this.tree?.mapa.nos.find(node => node.searchMatch);
        if (this.draft.step === 1 && match) this.mapView.focus(match.nome);
      }, 180); });
    if (this.draft.step === 1) {
      this.mapView.mount(this.element, context.tree.mapa, this.category);
      if (this._focusMap) { this.mapView.focus(this._focusMap);this._focusMap = null; }
    } else this.mapView.destroy();
    this.element.querySelectorAll("[data-creation-drop]").forEach(zone => {
      zone.addEventListener("dragover", event => { event.preventDefault(); zone.classList.add("drag-hover"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("drag-hover"));
      zone.addEventListener("drop", event => this.onDrop(event, zone));
    });
  }

  changeStep(index) {
    if (this.busy || !Number.isInteger(index) || index < 0 || index > 2) return;
    this.captureInputs();
    this.errors = index > this.draft.step ? validateCreation(this.draft, this.catalog, index - 1) : [];
    if (this.errors.length) { this.render(); return; }
    clearTimeout(this._searchTimer);
    this.draft.step = index; this.search = ""; this.render();
  }
  static onStep(event,target) { this.changeStep(Number(target.dataset.step)); }
  static onNext() { this.changeStep(this.draft.step + 1); }
  static onBack() { this.changeStep(this.draft.step - 1); }
  static onCancel() { this.captureInputs(); return this.close(); }
  static onBackground(event,target) {
    if (this.busy) return;
    const uuid = target.dataset.uuid || null;
    if (uuid && !this.catalog.backgrounds.some(doc => doc.uuid === uuid && doc.type === "background")) return;
    this.captureInputs();this.draft.background=uuid;this.errors=[];this.render();
  }
  static onSpecies(event, target) {
    if (this.busy) return;
    const uuid = target.dataset.uuid || null;
    if (uuid && !this.catalog.species?.some(doc => doc.uuid === uuid && doc.type === "race")) return;
    this.captureInputs();
    this.draft.species = uuid;
    this.errors = [];
    return this.render();
  }
  static onStyle(event,target) {
    if(this.busy)return;this.captureInputs();const style=this.catalog.styles.find(doc=>doc.uuid===target.dataset.uuid);if(!style)return;
    chooseCreationStyle(this.draft,style);this.errors=[];this.focus=null;
    const available=Array.from(this.catalog.graph.porNome.values()).find(node=>node.caminho&&evaluateCreationSpecialization(this.draft,style,node).estado==="disponivel");
    if(available)this.category=available.categoria;this.render();
  }
  static onPath(event,target) {
    if(this.busy)return;this.captureInputs();chooseCreationPath(this.draft,target.dataset.caminho||null);this.errors=[];this.render();
  }
  static onAbility(event, target) {
    if (this.busy) return;
    this.captureInputs();
    const { key } = target.dataset;
    const delta = Number(target.dataset.delta);
    const remaining = this.attributeBudget - rankSpent(this.draft.abilities);
    if (!ABILITY_KEYS.includes(key) || ![-1, 1].includes(delta) || !this.canChangeAbility(key, delta, remaining)) return;
    this.draft.abilities[key] += delta;
    this.errors = [];
    this.render();
  }
  static onRank(event,target) { if(this.busy)return;this.captureInputs();if(allocateCreationRank(this.draft,this.style,target.dataset.category,target.dataset.key,Number(target.dataset.rank),this.catalog)){this.errors=[];this.render();} }
  static onSpecialization(event,target) { if(this.busy)return;this.captureInputs();const node=this.catalog.graph.porNome.get(target.dataset.name ?? target.dataset.nome);
    if(toggleCreationSpecialization(this.draft,this.style,node,this.catalog)){this.errors=[];this.focus=node.nome;this.render();} }
  static onCategory(event,target) { if(this.busy)return;this.captureInputs();this.category=target.dataset.category ?? target.dataset.categoria;this.search="";this.focus=null;this.render(); }
  static onFocus(event,target) { if(this.busy)return;this.captureInputs();this.focus=target.dataset.name ?? target.dataset.nome ?? null;this.render(); }
  static onRequirement(event,target) {
    if(this.busy)return;
    const node=this.catalog.graph.porNome.get(target.dataset.nome);if(!node)return;
    this.captureInputs();this.category=node.categoria;this.focus=node.nome;this.search="";this._focusMap=node.nome;this.render();
  }
  static onZoomIn() { this.mapView.zoomAt(this.mapView.zoom * 1.2); }
  static onZoomOut() { this.mapView.zoomAt(this.mapView.zoom / 1.2); }
  static onMapFit() { this.mapView.fit(); }
  static onMapReset() { this.mapView.reset(); }
  static async onCustomization(event, target) {
    if (this.busy || this.creationClosed) return;
    const { category, uuid } = target.dataset;
    const items = this.draft.customization[category];
    if (!items) return;
    const index = items.indexOf(uuid);
    if (index < 0) {
      const doc = this.catalog.customization[category]?.find(item => item.uuid === uuid);
      if (doc) return this.addCustomization(doc, category);
      return;
    }
    this.captureInputs();
    items.splice(index, 1);
    delete this.draft.customizacaoNomes?.[uuid];
    if (category === "jj-variant-penalties" && uuid === penalidadeVitalUuid(this.catalog)) this.draft.penalidadeVital = null;
    this.errors = [];
    return this.render();
  }

  /** Escolha do lado da penalidade variante Vida −2 / Energia Base −4. */
  onPenalidadeVital(event, target) {
    if ( this.busy || !["vida", "energia"].includes(target.dataset.valor) ) return;
    this.draft.penalidadeVital = target.dataset.valor;
    this.errors = [];
    this.render();
  }

  async addCustomization(doc, category) {
    if (this.busy || this.creationClosed) return;
    const items = this.draft.customization[category];
    const catalog = this.catalog.customization[category];
    if (!items || !catalog) return;
    if (!doc?.uuid || doc.testUserPermission?.(game.user, "OBSERVER") === false) {
      ui.notifications.warn("Este item não está mais disponível para seleção.");
      return;
    }
    if (creationCustomizationCategory(doc) !== category) {
      ui.notifications.warn("Escolha um item classificado como Defeito.");
      return;
    }
    if (items.includes(doc.uuid)) return;
    const limit = limiteDaSecao(category);
    if (items.length >= limit) {
      ui.notifications.warn(`A criação permite até ${limit} Defeitos.`);
      return;
    }
    // Inputs may have changed while the picker was open or the compendium was loading.
    this.captureInputs();
    if (!catalog.some(item => item.uuid === doc.uuid)) catalog.push(doc);
    items.push(doc.uuid);
    this.draft.customizacaoNomes[doc.uuid] = doc.name;
    this.errors = [];
    return this.render();
  }
  static async onBrowseCustomization(event, target) {
    if (this.busy || this.creationClosed) return;
    const { category } = target.dataset;
    const allowed = (this.catalog.customization[category] ?? []).map(item => item.uuid).filter(uuid => uuid?.startsWith("Compendium."));
    if (!allowed.length) {
      ui.notifications.warn("Nenhum Defeito de compêndio está disponível. Os Defeitos do mundo aparecem nesta etapa.");
      return;
    }
    try {
      const uuid = await game.dnd5e.applications.CompendiumBrowser.selectOne({ filters: { locked: {
        types: new Set(["feat"]), arbitrary: [{ k: "uuid", o: "in", v: allowed }]
      } } });
      if (uuid && !this.creationClosed) await this.addCustomization(await resolveCreationDocument(uuid), category);
    } catch (error) {
      if (!this.creationClosed) ui.notifications.error("Não foi possível abrir ou ler o seletor de Defeitos. Tente novamente.");
      console.warn("Immortals Legacy | Falha no seletor de Defeitos.", error);
    }
  }
  async onDrop(event, zone) {
    event.preventDefault();
    zone.classList.remove("drag-hover");
    if (this.busy || this.creationClosed) return;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data.type !== "Item" || !data.uuid) {
      ui.notifications.warn("Arraste um item classificado como Defeito.");
      return;
    }
    try {
      await this.addCustomization(await resolveCreationDocument(data.uuid), zone.dataset.creationDrop);
    } catch (error) {
      if (!this.creationClosed) ui.notifications.error("Não foi possível ler o Defeito arrastado. Tente novamente.");
      console.warn("Immortals Legacy | Falha ao adicionar Defeito arrastado.", error);
    }
  }
  pickImage(field) { if(this.busy)return;this.captureInputs();const Picker=foundry.applications.apps.FilePicker.implementation;
    new Picker({type:"image",current:this.draft[field],callback:path=>{if(!this.busy&&!this.creationClosed){
      this.captureInputs();this.draft[field]=path;this.render();
    }}}).browse(); }
  static onProfile() { this.pickImage("img"); }
  static onToken() { this.pickImage("tokenImg"); }
  static onCopyPortrait() { if(this.busy)return;this.captureInputs();this.draft.tokenImg=this.draft.img;this.render(); }
  static async onFinish() {
    if(this.busy)return;this.captureInputs();this.errors=validateCreation(this.draft,this.catalog);
    if(this.errors.length){this.draft.step=this.errors[0].step;this.render();return;}
    clearTimeout(this._searchTimer);this.busy=true;
    try { await this.render();
      // The advancement choices use the native preview manager above this fullscreen creator.
      const creatorElement = this.element;
      if (creatorElement) creatorElement.style.visibility = "hidden";
      let result;
      try { result = await commitCreation(this.actor,structuredClone(this.draft),this.catalog,{resolve:resolveCreationDocument}); }
      finally { if (creatorElement) creatorElement.style.visibility = ""; }
      if (!result) { this.busy=false;await this.render();return; }
      this.busy=false;await this.close({completed:true});ui.notifications.info(`${this.actor.name}: criação concluída.`);this.actor.sheet?.render({force:true});
    } catch(error) { this.busy=false;this.errors=[{step:this.draft.step,message:error.message}];this.render(); }
  }
  async close(options={}) {
    if(this.busy&&!options.completed)return this;
    if(!options.completed)this.captureInputs();
    this.creationClosed = true;
    clearTimeout(this._searchTimer);
    this.mapView.destroy();
    if(options.completed)clearCreationDraft(this.actor);else saveCreationDraft(this.actor,this.draft);
    await super.close(options);openApps.delete(this.actor.id);
    if(!options.completed)this.actor.sheet?.render({force:true});
    return this;
  }
  bringToFront() { if(this.element)this.element.style.zIndex=String(++ApplicationV2._maxZ);return this; }
}

export function openCharacterCreation(actor) {
  if (!Ruleset.isV2() || !canStartCreation(actor)) return;
  const existing=openApps.get(actor.id);
  if(existing){existing.bringToFront();existing.element?.focus();return existing;}
  const app=new JujutsuCharacterCreation(actor);openApps.set(actor.id,app);
  actor.sheet?.close();
  app.render({force:true}).catch(async error=>{await app.close();ui.notifications.error(`Não foi possível abrir a criação: ${error.message}`);});
  return app;
}
