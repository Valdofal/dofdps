import { DOFUSDB_BASE, SUPERTYPE } from "./constants.js";
import { db, getMeta, setMeta } from "./db.js";
import type { Breed, ItemSet, RawEffect, RawItem, SpellLevel } from "./types.js";

const PAGE_LIMIT = 50;

async function fetchJson(path: string, params: Record<string, string | number>): Promise<any> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const url = `${DOFUSDB_BASE}${path}?${qs.toString()}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`DofusDB ${path} -> HTTP ${res.status}`);
  return res.json();
}

/** Pagine automatiquement (le `$limit` DofusDB plafonne à 50). `rawQuery` porte les clés déjà
 * encodées (ex: "typeId[$in][]=2") car URLSearchParams gère mal les tableaux imbriqués. */
async function fetchAll(path: string, rawQuery: string): Promise<any[]> {
  const out: any[] = [];
  let skip = 0;
  for (;;) {
    const sep = rawQuery ? "&" : "";
    const url = `${DOFUSDB_BASE}${path}?${rawQuery}${sep}$limit=${PAGE_LIMIT}&$skip=${skip}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`DofusDB ${path} -> HTTP ${res.status}`);
    const json = (await res.json()) as { data: any[]; total: number };
    out.push(...json.data);
    skip += json.data.length;
    // Certains endpoints (ex: /spell-variants, réponses imbriquées plus lourdes) plafonnent la
    // taille de page réelle EN DESSOUS de $limit sans le signaler autrement que par `total` :
    // une page plus courte que demandée ne veut donc pas forcément dire "dernière page".
    if (json.data.length === 0 || skip >= json.total) break;
  }
  return out;
}

function isAdminOrGM(name: string, criterions: string): boolean {
  return /PX=/.test(criterions) || /\((mj|admin)\)/i.test(name);
}

function toRawEffects(effects: any[]): RawEffect[] {
  return (effects ?? []).map((e) => ({
    characteristic: e.characteristic ?? -1,
    elementId: e.elementId ?? -1,
    from: e.from ?? 0,
    to: e.to ?? 0,
    effectId: e.effectId ?? -1,
  }));
}

// ---------------------------------------------------------------------------
// item-types / item-super-types : mapping typeId -> superTypeId (cache SQLite, ~200 lignes)
// ---------------------------------------------------------------------------
let itemTypeMemCache: Map<number, number> | null = null;

export async function getItemTypeMap(): Promise<Map<number, number>> {
  if (itemTypeMemCache) return itemTypeMemCache;
  if (!getMeta("itemTypesFetched")) {
    const rows = await fetchAll("/item-types", "");
    const insert = db.prepare("INSERT OR REPLACE INTO item_types (id, superTypeId) VALUES (?, ?)");
    db.exec("BEGIN");
    for (const r of rows) insert.run(r.id, r.superTypeId);
    db.exec("COMMIT");
    setMeta("itemTypesFetched", "1");
  }
  const rows = db.prepare("SELECT id, superTypeId FROM item_types").all() as { id: number; superTypeId: number }[];
  itemTypeMemCache = new Map(rows.map((r) => [r.id, r.superTypeId]));
  return itemTypeMemCache;
}

const RELEVANT_SUPERTYPES = new Set(Object.values(SUPERTYPE));

async function getRelevantTypeIds(): Promise<number[]> {
  const map = await getItemTypeMap();
  return [...map.entries()].filter(([, st]) => RELEVANT_SUPERTYPES.has(st as any)).map(([t]) => t);
}

// ---------------------------------------------------------------------------
// items (équipement) — cache SQLite avec "ligne de flottaison" de niveau : une fois les objets
// jusqu'au niveau N chargés, on ne refait un appel réseau que pour la tranche > N.
// ---------------------------------------------------------------------------
function rowToItem(json: string): RawItem {
  return JSON.parse(json) as RawItem;
}

async function ensureItemsFetchedUpTo(maxLevel: number): Promise<void> {
  const watermark = Number(getMeta("itemsWatermark") ?? "0");
  if (maxLevel <= watermark) return;

  const typeIds = await getRelevantTypeIds();
  const typeFilter = typeIds.map((t) => `typeId[$in][]=${t}`).join("&");
  const query = `${typeFilter}&level[$lte]=${maxLevel}&level[$gte]=${watermark + 1}`;
  const rows = await fetchAll("/items", query);

  const insert = db.prepare("INSERT OR REPLACE INTO items (id, level, typeId, json) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  for (const r of rows) {
    const name: string = r.name?.fr ?? "?";
    const criterions: string = r.criterions ?? "";
    if (isAdminOrGM(name, criterions)) continue;
    const hasSource =
      (r.dropMonsterIds?.length ?? 0) > 0 ||
      (r.dropSubAreaIds?.length ?? 0) > 0 ||
      (r.dropTemporisMonsterIds?.length ?? 0) > 0 ||
      !!r.hasRecipe ||
      (r.recipeIds?.length ?? 0) > 0 ||
      (r.questsThatReward?.length ?? 0) > 0 ||
      (r.achievementsThatReward?.length ?? 0) > 0 ||
      !!r.legendaryTreasureHuntThatReward;
    const obtainable = hasSource || r.isSaleable !== false;
    if (!obtainable) continue;

    const item: RawItem = {
      id: r.id,
      name,
      level: r.level,
      typeId: r.typeId,
      itemSetId: r.itemSetId ?? -1,
      criterions,
      img: r.img,
      effects: toRawEffects(r.effects),
      apCost: r.apCost,
      range: r.range,
      minRange: r.minRange,
      criticalHitBonus: r.criticalHitBonus,
      criticalHitProbability: r.criticalHitProbability,
      twoHanded: r.twoHanded,
      isSaleable: r.isSaleable,
      hasSource,
    };
    insert.run(item.id, item.level, item.typeId, JSON.stringify(item));
  }
  db.exec("COMMIT");
  setMeta("itemsWatermark", String(maxLevel));
}

export async function getItemsUpToLevel(maxLevel: number): Promise<RawItem[]> {
  await ensureItemsFetchedUpTo(maxLevel);
  const rows = db.prepare("SELECT json FROM items WHERE level <= ?").all(maxLevel) as { json: string }[];
  return rows.map((r) => rowToItem(r.json));
}

export async function getItemById(id: number, maxLevel: number): Promise<RawItem | null> {
  await ensureItemsFetchedUpTo(maxLevel);
  const row = db.prepare("SELECT json FROM items WHERE id = ?").get(id) as { json: string } | undefined;
  return row ? rowToItem(row.json) : null;
}

/** Armes dont le nom contient `query` (insensible à la casse), niveau <= maxLevel — pour la
 * recherche d'une arme précise à verrouiller dans le build. */
export async function searchWeapons(query: string, maxLevel: number, limit = 20): Promise<RawItem[]> {
  const items = await getItemsUpToLevel(maxLevel);
  const typeMap = await getItemTypeMap();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return items
    .filter((it) => typeMap.get(it.typeId) === SUPERTYPE.ARME && it.name.toLowerCase().includes(q))
    .sort((a, b) => b.level - a.level)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// item-sets — cache SQLite, chargement paresseux (un set à la fois, à la demande)
// ---------------------------------------------------------------------------
export async function getItemSet(id: number): Promise<ItemSet | null> {
  if (id < 0) return null;
  const cached = db.prepare("SELECT json FROM item_sets WHERE id = ?").get(id) as { json: string } | undefined;
  if (cached) return JSON.parse(cached.json) as ItemSet;

  const data = await fetchJson("/item-sets", { id });
  const row = data.data?.[0];
  if (!row) return null;
  const bonusesByCount: Record<number, RawEffect[]> = {};
  (row.effects ?? []).forEach((effectsAtTier: any[], idx: number) => {
    bonusesByCount[idx + 1] = toRawEffects(effectsAtTier);
  });
  const set: ItemSet = { id: row.id, name: row.name?.fr ?? "?", itemIds: (row.items ?? []).map((it: any) => it.id ?? it), bonusesByCount };
  db.prepare("INSERT OR REPLACE INTO item_sets (id, json) VALUES (?, ?)").run(id, JSON.stringify(set));
  return set;
}

// ---------------------------------------------------------------------------
// breeds (classes) — cache SQLite, ~20 lignes
// ---------------------------------------------------------------------------
let breedsMemCache: Breed[] | null = null;

/** `breeds.breedSpellsId` ne liste qu'UN id par emplacement de sort ; beaucoup de sorts ont une
 * variante alternative (ex: Fureur/Colère de Iop, Pandanlku/Main de Pandawa) recensée seulement
 * dans `/spell-variants` (champ `breedId` + `spellIds` par paire). Sans cette fusion, la variante
 * "2" de chaque paire est invisible — silencieusement absente de la liste de sorts de la classe. */
async function fetchVariantSpellIds(breedId: number): Promise<number[]> {
  const rows = await fetchAll("/spell-variants", `breedId=${breedId}`);
  return rows.flatMap((r) => (r.spellIds ?? []) as number[]);
}

export async function getBreeds(): Promise<Breed[]> {
  if (breedsMemCache) return breedsMemCache;
  if (!getMeta("breedsFetched")) {
    const rows = await fetchAll("/breeds", "");
    const insert = db.prepare("INSERT OR REPLACE INTO breeds (id, json) VALUES (?, ?)");
    db.exec("BEGIN");
    for (const r of rows) {
      const variantIds = await fetchVariantSpellIds(r.id);
      const spellIds = [...new Set([...(r.breedSpellsId ?? []), ...variantIds])];
      const breed: Breed = { id: r.id, name: r.name?.fr ?? r.shortName?.fr ?? `Classe ${r.id}`, spellIds };
      insert.run(breed.id, JSON.stringify(breed));
    }
    db.exec("COMMIT");
    setMeta("breedsFetched", "1");
  }
  const rows = db.prepare("SELECT json FROM breeds").all() as { json: string }[];
  breedsMemCache = rows.map((r) => JSON.parse(r.json) as Breed);
  return breedsMemCache;
}

// ---------------------------------------------------------------------------
// spell-levels — cache SQLite, chargement paresseux par sort
// ---------------------------------------------------------------------------
export async function getSpellLevels(spellId: number): Promise<SpellLevel[]> {
  const cached = db.prepare("SELECT json FROM spell_levels WHERE spellId = ?").get(spellId) as { json: string } | undefined;
  if (cached) return JSON.parse(cached.json) as SpellLevel[];

  const [rows, nameData] = await Promise.all([fetchAll("/spell-levels", `spellId=${spellId}`), fetchJson("/spells", { id: spellId })]);
  const name = nameData.data?.[0]?.name?.fr ?? `Sort ${spellId}`;
  const levels: SpellLevel[] = rows
    .map((r) => ({
      spellId,
      spellName: name,
      grade: r.grade,
      apCost: r.apCost,
      range: r.range,
      minRange: r.minRange,
      rangeCanBeBoosted: !!r.rangeCanBeBoosted,
      criticalHitProbability: r.criticalHitProbability ?? 0,
      minPlayerLevel: r.minPlayerLevel ?? 0,
      maxCastPerTurn: r.maxCastPerTurn ?? 0,
      effects: toRawEffects(r.effects),
      criticalEffects: toRawEffects(r.criticalEffect),
    }))
    .sort((a, b) => a.grade - b.grade);
  db.prepare("INSERT OR REPLACE INTO spell_levels (spellId, json) VALUES (?, ?)").run(spellId, JSON.stringify(levels));
  return levels;
}

/** Le grade du sort effectivement disponible à `level`. */
export async function getSpellAtLevel(spellId: number, level: number): Promise<SpellLevel | null> {
  const grades = await getSpellLevels(spellId);
  const usable = grades.filter((g) => g.minPlayerLevel <= level);
  return usable.length ? usable[usable.length - 1] : (grades[0] ?? null);
}
