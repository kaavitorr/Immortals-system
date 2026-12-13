/**
 * Mixin used to add support for registering documents in the dependents registry.
 * @template {foundry.abstract.Document} T
 * @param {typeof T} Base  The base document class to wrap.
 * @returns {typeof DependentDocument}
 * @mixin
 */
export default function DependentDocumentMixin(Base) {
  class DependentDocument extends Base {
    /** @inheritDoc */
    prepareData() {
      super.prepareData();
      const dependency = this.flags?.["Immortals-system"]?.dependentOn;
      if ( dependency && this.uuid ) {
        dnd5e.registry.dependents.track(dependency, this);
      }
    }

    /* -------------------------------------------- */

    /** @inheritDoc */
    _onDelete(options, userId) {
      super._onDelete(options, userId);
      const dependency = this.flags?.["Immortals-system"]?.dependentOn;
      if ( dependency && this.uuid ) {
        dnd5e.registry.dependents.untrack(dependency, this);
      }
    }
  }
  return DependentDocument;
}
