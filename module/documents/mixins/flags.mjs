import { migrateSystemFlags } from "../../systems/system-flags.mjs";

/**
 * Mixin used to add system flags enforcement to types.
 * @template {foundry.abstract.Document} T
 * @param {typeof T} Base  The base document class to wrap.
 * @returns {typeof SystemFlags}
 * @mixin
 */
export default function SystemFlagsMixin(Base) {
  class SystemFlags extends Base {
    /**
     * Get the data model that represents system flags.
     * @type {typeof DataModel|null}
     * @abstract
     */
    get _systemFlagsDataModel() {
      return null;
    }

    /* -------------------------------------------- */

    /** @inheritDoc */
    static migrateData(source, options) {
      return super.migrateData(migrateSystemFlags(source), options);
    }

    /** @inheritDoc */
    prepareData() {
      super.prepareData();
      if ( ("Immortals-system" in this.flags) && this._systemFlagsDataModel ) {
        const scope = "Immortals-system";
        const values = this.flags[scope];
        const data = foundry.utils.deepClone(this._source.flags[scope] ?? {});
        const model = new this._systemFlagsDataModel(data, { parent: this });
        // Keep custom preferences outside the typed schema accessible through getFlag.
        for ( const [key, value] of Object.entries(values) ) {
          if ( !(key in model) ) model[key] = value;
        }
        this.flags[scope] = model;
      }
    }

    /* -------------------------------------------- */

    /** @inheritDoc */
    async setFlag(scope, key, value) {
      const Model = this._systemFlagsDataModel;
      if ( (scope === "Immortals-system") && Model && Model.schema.has(key.split(".")[0]) ) {
        const model = this.flags[scope] instanceof Model ? this.flags[scope]
          : new Model(foundry.utils.deepClone(this._source.flags?.[scope] ?? {}), { parent: this });
        const changes = foundry.utils.expandObject({ [key]: value });
        const diff = model.updateSource(changes, { dryRun: true });
        return this.update({ flags: { [scope]: diff } });
      }
      return super.setFlag(scope, key, value);
    }
  }
  return SystemFlags;
}
