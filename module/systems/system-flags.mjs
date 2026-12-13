// Historical data is read directly. Never pass an inactive namespace to Foundry's flag API.
const previousScope = "JujutsuLegacy";
const scope = "Immortals-system";

/** Read a document or plain serialized data, giving each current flag precedence, including false and zero. */
export function systemFlags(document) {
  const flags = document?.flags;
  const current = flags?.[scope];
  const previous = flags?.[previousScope];
  return previous ? { ...previous, ...current } : current;
}

/** Normalize mutable document source before validation or cloning. Leave other packages untouched. */
export function migrateSystemFlags(source) {
  if ( source?.flags?.[previousScope] ) {
    source.flags[scope] = systemFlags(source);
    delete source.flags[previousScope];
  }
  return source;
}

/** Effect changes store the target field as a string, independently of the effect's own flags. */
export function systemFlagPath(key) {
  const prefix = `flags.${previousScope}.`;
  return key?.startsWith(prefix) ? `flags.${scope}.${key.slice(prefix.length)}` : key;
}
