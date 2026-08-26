import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Cache local léger (SQLite embarqué, node:sqlite) devant l'API DofusDB : l'optimiseur teste des
// milliers de combinaisons par requête, on ne peut pas se permettre un aller-retour réseau par
// candidat. Toutes les lectures pendant la recherche passent par ce cache, jamais par `fetch`.
const dataDir = fileURLToPath(new URL("../data", import.meta.url));
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(`${dataDir}/cache.sqlite`);

db.exec(`
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    level INTEGER NOT NULL,
    typeId INTEGER NOT NULL,
    json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_items_level ON items(level);
  CREATE INDEX IF NOT EXISTS idx_items_type ON items(typeId);

  CREATE TABLE IF NOT EXISTS item_types (
    id INTEGER PRIMARY KEY,
    superTypeId INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS item_sets (
    id INTEGER PRIMARY KEY,
    json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS breeds (
    id INTEGER PRIMARY KEY,
    json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS spell_levels (
    spellId INTEGER PRIMARY KEY,
    json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export function getMeta(key: string): string | undefined {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}

export function setMeta(key: string, value: string): void {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    key,
    value,
  );
}
