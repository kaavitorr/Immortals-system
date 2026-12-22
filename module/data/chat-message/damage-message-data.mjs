import aggregateDamageRolls from "../../dice/aggregate-damage-rolls.mjs";
import RollMessageData from "./roll-message-data.mjs";

const { StringField } = foundry.data.fields;

/**
 * @import { DamageMessageSystemData } from "./_types.mjs";
 */

/**
 * Data stored in a damage chat message.
 * @extends {RollMessageData<DamageMessageSystemData>}
 * @mixes DamageMessageSystemData
 */
export default class DamageMessageData extends RollMessageData {

  /* -------------------------------------------- */
  /*  Model Configuration                         */
  /* -------------------------------------------- */

  /** @inheritDoc */
  static defineSchema() {
    return {
      ...super.defineSchema(),
      onSave: new StringField({ blank: false, initial: null, nullable: true, required: false })
    };
  }

  /* -------------------------------------------- */

  /** @inheritDoc */
  static metadata = Object.freeze(foundry.utils.mergeObject(super.metadata, {
    template: "systems/Immortals-system/templates/chat/damage-card.hbs"
  }, { inplace: false }));

  /* -------------------------------------------- */
  /*  Properties                                  */
  /* -------------------------------------------- */

  /** @override */
  get canApplyDamage() {
    return true;
  }

  /* -------------------------------------------- */

  /**
   * Whether the results of this message should be applied as healing rather than damage.
   * @type {boolean}
   */
  get isHealing() {
    return false;
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /**
   * Marshal salient properties for this damage roll.
   * @param {Activity} [activity]  The associated activity.
   * @returns {{ [css]: string, label: string }[]}
   * @protected
   */
  _getDamageProperties(activity) {
    activity ??= this.parent.getAssociatedActivity();
    const { isSpell=false } = activity ?? {};
    const isCritical = this.parent.rolls[0]?.isCritical === true;
    const isWeapon = this.item?.type === "weapon";
    const props = new Set(this.parent.rolls.flatMap(r => r.options.properties ?? []));
    const tags = [];
    if ( isCritical ) tags.push({ css: "critical", label: _loc("DND5E.Critical") });
    if ( isSpell ) tags.push({ label: _loc(CONFIG.Item.typeLabels.spell) });
    else if ( isWeapon ) tags.push({ label: _loc(CONFIG.Item.typeLabels.weapon) });
    tags.push(...Array.from(props, p => ({ label: CONFIG.DND5E.itemProperties[p]?.label })).filter(p => p.label));
    return tags;
  }

  /* -------------------------------------------- */

  // Apply the same per-type minimum to both the displayed total and its detail.
  getDisplayRolls() {
    return CONFIG.DND5E.aggregateDamageDisplay ? aggregateDamageRolls(this.parent.rolls) : this.parent.rolls;
  }

  /** @override */
  async _prepareContext(options) {
    if ( !this.parent.isContentVisible ) return { isPrivate: true };
    const activity = this.parent.getAssociatedActivity();
    const context = {
      isPrivate: false,
      rows: {
        properties: {
          entries: this._getDamageProperties(activity),
          icon: "fa-solid fa-tag",
          label: "DND5E.CHATMESSAGE.Row.Properties"
        }
      },
      showTray: game.user.isGM || dnd5e.settings.allowPlayerDamageTray,
      total: this.getDisplayRolls().reduce((total, roll) => total + Math.max(0, roll.total), 0)
    };

    const item = this.parent.getAssociatedItem();
    if ( item ) context.header = {
      item,
      activity: this.activity,
      subtitle: [this.activity.name, activity?.damageFlavor].filterJoin(" • ")
    };
    if ( this.onSave ) {
      context.onSave = _loc(`DND5E.SAVE.FIELDS.damage.onSave.${this.onSave.capitalize()}`);
    }

    return context;
  }
}
