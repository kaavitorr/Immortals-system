import { creationDraft } from "./creation-model-2.mjs";

const drafts = new WeakMap();
const VERSION = 1;

function storageKey(actor) {
  const world = globalThis.game?.world?.id;
  const user = globalThis.game?.user?.id;
  const id = actor.uuid ?? actor.id;
  return world && user && id ? JSON.stringify(["Immortals-system.creation2", world, user, id]) : null;
}

/** A draft belongs to the current browser tab. It never updates the actor document. */
export function restoreCreationDraft(actor) {
  const fresh = creationDraft(actor);
  const key = storageKey(actor);
  let saved = drafts.get(actor);
  try {
    if (key) {
      const stored = JSON.parse(globalThis.sessionStorage?.getItem(key) ?? "null");
      if (stored?.version === VERSION) saved = stored.draft;
    }
  } catch { /* A restricted browser still supports in-page drafts. */ }
  if (!saved || !Number.isInteger(saved.step) || saved.step < 0 || saved.step > 2) return fresh;

  // A world may switch the optional saving throw rule between two visits.
  const proficiencies = Object.fromEntries(Object.entries(fresh.proficiencies).map(([group, defaults]) => [group,
    Object.fromEntries(Object.keys(defaults).map(id => [id, saved.proficiencies?.[group]?.[id] ?? defaults[id]]))
  ]));
  return structuredClone({ ...fresh, ...saved, proficiencies });
}

export function saveCreationDraft(actor, draft) {
  drafts.set(actor, structuredClone(draft));
  const key = storageKey(actor);
  try {
    if (key) globalThis.sessionStorage?.setItem(key, JSON.stringify({ version: VERSION, draft }));
  } catch { /* Keep the in-page draft when storage is unavailable. */ }
}

export function clearCreationDraft(actor) {
  drafts.delete(actor);
  const key = storageKey(actor);
  try {
    if (key) globalThis.sessionStorage?.removeItem(key);
  } catch { /* The actor's completion flag prevents reopening a completed draft. */ }
}
