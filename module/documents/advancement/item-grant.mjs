import ItemGrantConfig from "../../applications/advancement/item-grant-config.mjs";
import ItemGrantFlow from "../../applications/advancement/item-grant-flow-v2.mjs";
import ItemGrantConfigurationData from "../../data/advancement/item-grant-data.mjs";
import Advancement from "./advancement.mjs";
import {grantSourceId,grantCurrencyUpdate,grantCurrencyReceipt,grantCurrencyLabel,grantItemQuantity,grantHasPendingBenefits} from "../../systems/advancement-grants.mjs";

/**
 * @import {
 *   ItemGrantAdvancementApplicationData, ItemGrantAdvancementReversalOptions, ItemGrantRetainedData
 * } from "./_types.mjs";
 */

/**
 * Advancement that automatically grants one or more items to the player. Presents the player with the option of
 * skipping any or all of the items.
 */
export default class ItemGrantAdvancement extends Advancement {

  /** @inheritDoc */
  static get metadata() {
    return foundry.utils.mergeObject(super.metadata, {
      dataModels: {
        configuration: ItemGrantConfigurationData
      },
      order: 40,
      icon: "icons/sundries/books/book-open-purple.webp",
      typeIcon: "systems/Immortals-system/icons/svg/item-grant.svg",
      title: _loc("DND5E.ADVANCEMENT.ItemGrant.Title"),
      hint: _loc("DND5E.ADVANCEMENT.ItemGrant.Hint"),
      apps: {
        config: ItemGrantConfig,
        flow: ItemGrantFlow
      }
    });
  }

  /* -------------------------------------------- */

  /**
   * The item types that are supported in Item Grant.
   * @type {Set<string>}
   */
  static VALID_TYPES = new Set(["feat", "spell", "consumable", "container", "equipment", "loot", "tool", "weapon"]);

  /* -------------------------------------------- */
  /*  Display Methods                             */
  /* -------------------------------------------- */

  /** @inheritDoc */
  configuredForLevel(level) {
    return !foundry.utils.isEmpty(this.value) && !grantHasPendingBenefits(this.configuration,this.value);
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  summaryForLevel(level, options={}) {
    const summary=this._itemSummaryForLevel(level,options);
    const currency=grantCurrencyLabel(this.configuration.currency);
    return summary+(currency ? `<span class="iw-advancement-currency">${currency}</span>` : "");
  }

  _itemSummaryForLevel(level, { configMode=false }={}) {
    // Link to compendium items
    if ( !this.value.added || configMode ) return this.configuration.items
      .map(i => [i, fromUuidSync(i.uuid)])
      .filter(([, _]) => _)
      .sort((lhs, rhs) => this.configuration.sorting === "m"
        ? lhs[0].sort - rhs[0].sort
        : lhs[1].name.localeCompare(rhs[1].name))
      .reduce((html, [i]) => html + dnd5e.utils.linkForUuid(i.uuid) + (grantItemQuantity(i)>1 ? ` <strong>×${grantItemQuantity(i)}</strong>` : ""), "");

    // Link to items on the actor
    else {
      return Object.keys(this.value.added).map(id => {
        const item = this.actor.items.get(id);
        return item?.toAnchor({classes: ["content-link"]}).outerHTML ?? "";
      }).join("");
    }
  }

  /* -------------------------------------------- */
  /*  Application Methods                         */
  /* -------------------------------------------- */

  /**
   * Location where the added items are stored for the specified level.
   * @param {number} level  Level being advanced.
   * @returns {string}
   */
  storagePath(level) {
    return "value.added";
  }

  /* -------------------------------------------- */

  /** @override */
  async apply(level, { ability, retainedData={}, selected, skipExisting=true }={}, options={}) {
    if ( options.initial ) {
      ability ??= retainedData.ability ?? this.value.ability ?? this.configuration.spell?.ability?.first();
      selected ??= this.configuration.items?.reduce((arr, { optional, uuid }) => {
        if ( !this.configuration.optional || !optional ) arr.push(uuid);
        return arr;
      }, []) ?? [];
    }
    selected ??= Object.keys(retainedData);

    const added = foundry.utils.getProperty(this, this.storagePath(level)) ?? {};
    if ( ability && (ability !== this.value?.ability) ) {
      for ( const id of Object.keys(added) ) {
        const item = this.actor.items.get(id);
        if ( item?.type === "spell" ) item.updateSource({ "system.ability": ability });
      }
    }

    const items = [];
    const itemUpdates = {};
    const existing = new Set(Object.values(added));
    for ( const uuid of selected ) {
      if ( existing.has(uuid) && skipExisting ) continue;
      let itemData = retainedData.items?.find(i => grantSourceId(i) === uuid);
      if ( !itemData ) {
        itemData = await this.createItemData(uuid);
        if ( !itemData ) continue;
      }
      if ( itemData.type === "spell" ) this.configuration.spell?.applySpellChanges(itemData, {
        ability: ability ?? this.value?.ability
      });

      items.push(itemData);
      itemUpdates[itemData._id] = uuid;
      options.firstCreatedItem ??= itemData._id;
    }

    const updates = {};
    const currency = grantCurrencyUpdate(this.actor,this.configuration.currency,this.value);
    if (Object.keys(currency).length) {
      this.actor.updateSource(currency);
      updates["value.currency"] = {...this.value.currency,...grantCurrencyReceipt(this.configuration.currency)};
    }
    if ( ability ) updates["value.ability"] = ability;
    if ( items.length ) {
      this.actor.updateSource({ items });
      updates[this.storagePath(level)] = itemUpdates;
    }
    this.updateSource(updates);

    return updates;
  }

  /* -------------------------------------------- */

  /** Quantities are authored on each grant, without modifying the compendium original. */
  async createItemData(uuid,id) {
    const data = await super.createItemData(uuid,id);
    const entry = this.configuration.items?.find(i=>i.uuid===uuid);
    if (data && entry && ["consumable","container","equipment","loot","tool","weapon"].includes(data.type)) {
      data.system ??= {}; data.system.quantity=grantItemQuantity(entry);
    }
    const rarity=this.configuration.grantRarity;
    if(data && Number.isInteger(rarity) && rarity>0){
      if(data.type==="weapon")data.system.refinement={...data.system.refinement,rarityLevel:rarity};
      else if(data.type==="equipment")data.system.armor={...data.system.armor,rarityLevel:rarity};
    }
    if(data?.flags?.["Immortals-system"]?.talentoQi && this.configuration.speciesTalents){
      const flags=data.flags["Immortals-system"];flags.speciesTalentGrant=true;flags.qiTalentManaged=true;flags.qiTalentId=flags.talentoQi.id;flags.especializacaoAdquirida=true;flags.featureSection="jj-talents";
    }
    return data;
  }

  /** @override */
  async automaticApplicationValue(level) {
    if ( this.configuration.optional
      || (this.configuration.spell?.ability?.size > 1)
      || this.configuration.items.some(i => i.optional) ) return false;
    return {
      ability: this.configuration.spell?.ability.first(),
      selected: this.configuration.items.map(({ uuid }) => uuid)
    };
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  restore(level, data, options={}) {
    const currency=grantCurrencyUpdate(this.actor,data.currency??this.configuration.currency,this.value);
    if(Object.keys(currency).length)this.actor.updateSource(currency);
    const receipt=data.currencyReceipt??data.currency;
    if(Object.keys(receipt??{}).length)this.updateSource({"value.currency":receipt});
    const updates = {...data.missingItemReceipt};
    for ( const item of data.items ?? [] ) {
      this.actor.updateSource({ items: [item] });
      updates[item._id] = grantSourceId(item);
    }
    this.updateSource({
      "value.ability": data.ability,
      [this.storagePath(level)]: updates
    });
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  reverse(level, options={}) {
    const keyPath = this.storagePath(level);
    const added = foundry.utils.getProperty(this.toObject(), keyPath) ?? {};
    let ids = options.uuid ? [Object.entries(added).find(([, v]) => v === options.uuid)?.[0]]
      : Object.keys(added);
    const receipt = !options.uuid ? {...this.value.currency} : {};
    const currency = !options.uuid ? grantCurrencyUpdate(this.actor,{},this.value,{reverse:true}) : {};
    const debited=Object.fromEntries(Object.entries(currency).map(([path,next])=>{const key=path.split(".").at(-1);return [key,Math.max(0,Number(this.actor.system.currency[key]??0)-next)];}));
    if(Object.keys(currency).length)this.actor.updateSource(currency);
    if ( !ids.length && !Object.keys(receipt).length ) return;

    const items = [];
    const missingItemReceipt = {};
    for ( const id of ids ) {
      const item = this.actor.items.get(id);
      if ( item ) {
        const data = item.toObject();
        // Some old grants kept the source only in the advancement's own receipt.
        if ( !grantSourceId(data) && added[id] ) {
          data.flags ??= {};
          (data.flags["Immortals-system"] ??= {}).sourceId = added[id];
        }
        items.push(data);
        const uuid = grantSourceId(data) ?? item.uuid;
        if ( uuid ) items[uuid] = data;
      }
      else if (typeof added[id] === "string") missingItemReceipt[id] = added[id];
      this.actor.items.delete(id);
      added[id] = _del;
    }

    this.actor.reset();
    if ( options.uuid ) this.updateSource({ [keyPath]: added });
    else this.updateSource({ [keyPath]: _del });
    if(!options.uuid && Object.keys(receipt).length)this.updateSource({"value.currency":_del});
    return { ability: this.value?.ability, items, missingItemReceipt, currency:debited, currencyReceipt:receipt };
  }

  /* -------------------------------------------- */

  /**
   * Verify that the provided item can be used with this advancement based on the configuration.
   * @param {Item5e} item                   Item that needs to be tested.
   * @param {object} config
   * @param {boolean} [config.strict=true]  Should an error be thrown when an invalid type is encountered?
   * @returns {boolean}                     Is this type valid?
   * @throws {Error}                        An error if the item is invalid and strict is `true`.
   */
  _validateItemType(item, { strict=true }={}) {
    if ( !item ) return false;
    if ( this.constructor.VALID_TYPES.has(item.type) ) return true;
    const type = _loc(CONFIG.Item.typeLabels[item.type]);
    if ( strict ) throw new Error(_loc("DND5E.ADVANCEMENT.ItemGrant.Warning.Type", { type }));
    return false;
  }
}
