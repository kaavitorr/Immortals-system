/**
 * Run offline with Foundry closed. Only system-owned item packs with migration markers are touched.
 * The database lock is held from inspection through verification, with a backup before each batch.
 */
import { ClassicLevel } from "classic-level";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { migrateSystemFlags } from "../module/systems/system-flags.mjs";

const root = join(import.meta.dirname, "..");
const backup = join(root, "dist", "backups", "flags-" + Date.now());
const packs = ["geral", "equipamentos-ascension"];
const opened = new Map();

try {
  // Acquire both locks first. A busy pack must stop the operation before any record is written.
  for ( const pack of packs ) {
    const db = new ClassicLevel(join(root, "packs", pack), { createIfMissing: false });
    await db.open();
    opened.set(pack, db);
  }
  for ( const [pack, db] of opened ) {
    const before = [], edits = [];
    for await ( const [key, value] of db.iterator() ) {
      if ( !key.startsWith("!items!") ) continue;
      const source = JSON.parse(value);
      const current = source.flags?.["Immortals-system"];
      migrateSystemFlags(source);
      if ( current === source.flags?.["Immortals-system"] ) continue;
      before.push({ key, value });
      edits.push({ type: "put", key, value: JSON.stringify(source) });
    }
    if ( edits.length ) {
      await mkdir(backup, { recursive: true });
      const file = join(backup, pack + ".json");
      await writeFile(file, JSON.stringify(before), { flag: "wx" });
      console.log("Backup dos registros originais em", file);
      await db.batch(edits, { sync: true });
      for ( const { key, value } of edits ) {
        if ( await db.get(key) !== value ) throw new Error("Falha ao verificar o registro " + key);
      }
    }
    console.log(pack, edits.length, "registros convertidos");
  }
} finally {
  await Promise.all(Array.from(opened.values(), db => db.close()));
}
