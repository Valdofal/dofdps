import { CHAR, ELEMENTS, PRYSMARADITE_TYPE_ID, SUPERTYPE, elementById } from "./constants.js";
import { aggregateBuild, computeDptForSpell, computeDptForWeapon, computeSheet, damageLinesOf, itemCriterionsSatisfied } from "./damage.js";
import type { Sheet, StatTotals } from "./damage.js";
import { getItemById, getItemSet, getItemTypeMap, getItemsUpToLevel, getSpellAtLevel } from "./dofusdb.js";
import type { DamageTarget, ItemSet, RawItem, SlotKey, SpellLevel } from "./types.js";
import { ALL_SLOTS, DOFUS_SLOTS } from "./types.js";

type Build = Partial<Record<SlotKey, RawItem>>;

interface ResolvedTarget extends DamageTarget {
  spellLevel?: SpellLevel;
}

const VIOLATION_PENALTY = 1e7;
const CONSTRAINT_K_PA = 8000;
const CONSTRAINT_K_PM = 8000;
const CONSTRAINT_K_CRIT = 300;

/** -1 (dégâts du meilleur élément) résolu via le choix explicite de l'utilisateur — jamais deviné. */
function elementOverrideId(target: DamageTarget): number | undefined {
  return target.element ? ELEMENTS.find((e) => e.key === target.element)?.id : undefined;
}

function buildElementWeights(build: Build, targets: ResolvedTarget[]): Record<number, number> {
  const w: Record<number, number> = {};
  for (const t of targets) {
    let elId: number | null = null;
    if (t.type === "spell" && t.spellLevel) {
      elId = damageLinesOf(t.spellLevel.effects)[0]?.elementId ?? null;
    } else if (t.type === "weapon" && build.arme) {
      elId = damageLinesOf(build.arme.effects)[0]?.elementId ?? null;
    }
    if (elId === null) continue;
    if (elId === -1) elId = elementOverrideId(t) ?? 1;
    const statChar = elementById(elId).statChar;
    w[statChar] = (w[statChar] ?? 0) + 1;
  }
  if (!Object.keys(w).length) w[CHAR.FORCE] = 1;
  return w;
}

export interface ScoreDetail {
  score: number;
  sheet: Sheet;
  totals: StatTotals;
  dptByTarget: { label: string; elementKey: string; apCost: number; hitDamage: number }[];
  violations: string[];
  activeSets: { id: number; name: string; count: number }[];
}

function scoreBuild(
  build: Build,
  itemSets: Map<number, ItemSet>,
  targets: ResolvedTarget[],
  level: number,
  constraints: { minPA?: number; minPM?: number; minCritPct?: number },
): ScoreDetail {
  const agg = aggregateBuild(build, itemSets);
  const elementWeights = buildElementWeights(build, targets);
  const sheet = computeSheet(agg.totals, level, elementWeights);

  const violations: string[] = [];
  for (const item of agg.itemsUsed) {
    if (!itemCriterionsSatisfied(item, sheet, agg.totals, agg.pk)) violations.push(item.name);
  }

  // Règles structurelles du jeu, vérifiées ici (et pas seulement au niveau des pools de
  // candidats) pour que la passe 2-opt — qui change 2 emplacements à la fois — ne puisse pas
  // produire un build illégal en contournant les exclusions habituelles.
  const idCounts = new Map<number, number>();
  for (const item of agg.itemsUsed) idCounts.set(item.id, (idCounts.get(item.id) ?? 0) + 1);
  for (const [, count] of idCounts) if (count > 1) violations.push("objet en double");
  const prysmaraditeCount = agg.itemsUsed.filter((it) => it.typeId === PRYSMARADITE_TYPE_ID).length;
  if (prysmaraditeCount > 1) violations.push("plusieurs Prysmaradites");

  const dptByTarget: ScoreDetail["dptByTarget"] = [];
  let scoreTotal = 0;
  for (const t of targets) {
    const res =
      t.type === "spell" && t.spellLevel
        ? computeDptForSpell(t.spellLevel, agg.totals, sheet, elementOverrideId(t))
        : t.type === "weapon" && build.arme
          ? computeDptForWeapon(build.arme, agg.totals, sheet, elementOverrideId(t))
          : null;
    if (res) {
      dptByTarget.push({
        label: res.label,
        elementKey: res.elementKey,
        apCost: res.apCost,
        hitDamage: res.hitDamage,
      });
      scoreTotal += res.hitDamage;
    }
  }

  let penalty = violations.length * VIOLATION_PENALTY;
  if (constraints.minPA && sheet.PA < constraints.minPA) penalty += CONSTRAINT_K_PA * (constraints.minPA - sheet.PA);
  if (constraints.minPM && sheet.PM < constraints.minPM) penalty += CONSTRAINT_K_PM * (constraints.minPM - sheet.PM);
  if (constraints.minCritPct && sheet.critPctItems < constraints.minCritPct)
    penalty += CONSTRAINT_K_CRIT * (constraints.minCritPct - sheet.critPctItems);

  return { score: scoreTotal - penalty, sheet, totals: agg.totals, dptByTarget, violations, activeSets: agg.activeSets };
}

// ---------------------------------------------------------------------------
// Pools par emplacement
// ---------------------------------------------------------------------------
interface Pools {
  amulette: RawItem[];
  arme: RawItem[];
  bouclier: RawItem[];
  ceinture: RawItem[];
  bottes: RawItem[];
  chapeau: RawItem[];
  cape: RawItem[];
  anneau: RawItem[];
  familier: RawItem[];
  dofus: RawItem[];
}

function prescore(item: RawItem, elementWeights: Record<number, number>): number {
  let s = 0;
  for (const e of item.effects) {
    if (e.characteristic < 0) {
      // ligne de dégâts (arme) : approx via moyenne du dé
      s += ((e.from + e.to) / 2) * 2;
      continue;
    }
    const v = (e.from + e.to) / 2;
    if (elementWeights[e.characteristic]) s += v * 20 * elementWeights[e.characteristic];
    else if (e.characteristic === CHAR.PA) s += v * 4000;
    else if (e.characteristic === CHAR.PM) s += v * 2500;
    else if (e.characteristic === CHAR.DOMMAGES) s += v * 6;
    else if (([CHAR.DMG_TERRE, CHAR.DMG_FEU, CHAR.DMG_EAU, CHAR.DMG_AIR, CHAR.DMG_NEUTRE] as number[]).includes(e.characteristic)) s += v * 5;
    else if (e.characteristic === CHAR.CRIT_PCT) s += v * 25;
    else if (e.characteristic === CHAR.PUISSANCE) s += v * 3;
    else if (e.characteristic === CHAR.VITALITE) s += v * 0.4;
    else s += v * 0.1;
  }
  return s;
}

const POOL_SIZE = 500;

function topN(items: RawItem[], elementWeights: Record<number, number>, n: number): RawItem[] {
  return [...items].sort((a, b) => prescore(b, elementWeights) - prescore(a, elementWeights)).slice(0, n);
}

/** `topN`, puis réintègre tous les autres membres d'une panoplie dès que l'un d'eux est dans le
 * top-N : `prescore` juge un objet seul, donc il sous-évalue systématiquement ce qui ne brille
 * qu'en combinaison (bonus de panoplie) — et l'élaguer sur ce seul critère l'exclurait à tort. */
async function topNWithSets(all: RawItem[], elementWeights: Record<number, number>, n: number): Promise<RawItem[]> {
  const top = topN(all, elementWeights, n);
  const topIds = new Set(top.map((it) => it.id));
  const setIds = new Set(top.filter((it) => it.itemSetId >= 0).map((it) => it.itemSetId));
  const extra: RawItem[] = [];
  for (const setId of setIds) {
    const set = await getItemSet(setId);
    if (!set) continue;
    for (const id of set.itemIds) {
      if (topIds.has(id)) continue;
      const item = all.find((it) => it.id === id);
      if (item) {
        extra.push(item);
        topIds.add(id);
      }
    }
  }
  return [...top, ...extra];
}

/** Beaucoup d'objets (familiers, dofus, variantes cosmétiques) partagent des effets identiques
 * au bonus de panoplie près : inutile de tous les tester, ils sont interchangeables pour le
 * score. Un seul représentant par signature (le moins exigeant en niveau, jamais pire). */
function dedupeItems(items: RawItem[]): RawItem[] {
  const bySignature = new Map<string, RawItem>();
  for (const item of items) {
    const effectsSig = [...item.effects]
      .sort((a, b) => a.characteristic - b.characteristic || a.effectId - b.effectId || a.elementId - b.elementId)
      .map((e) => `${e.characteristic}:${e.effectId}:${e.elementId}:${e.from}:${e.to}`)
      .join(",");
    // typeId : sans lui, deux objets d'EMPLACEMENTS différents (ex : une ceinture et une cape
    // d'une même panoplie 2/2) aux effets identiques fusionnaient en un seul représentant, faisant
    // disparaître l'un des deux emplacements du pool et rendant le bonus de panoplie inatteignable.
    // criticalHitBonus/criticalHitProbability : deux armes différentes (noms distincts) peuvent
    // partager tout le reste mais différer sur ces stats, qui influent directement sur les dégâts
    // (computeDptForWeapon) — sans elles, la moins bonne des deux pouvait être gardée arbitrairement.
    const sig = `${item.typeId}|${item.itemSetId}|${item.apCost}|${item.range}|${item.twoHanded}|${item.criticalHitBonus}|${item.criticalHitProbability}|${effectsSig}`;
    const existing = bySignature.get(sig);
    if (!existing || item.level < existing.level) bySignature.set(sig, item);
  }
  return [...bySignature.values()];
}

/** Plancher de niveau relatif : au-delà de 100 niveaux sous le niveau demandé, un objet a
 * quasi toujours un équivalent strictement meilleur plus haut — l'exclure fait gagner un temps
 * de recherche significatif sans coût réel de qualité. Sans effet en dessous du niveau 100. */
function withLevelFloor(items: RawItem[], level: number): RawItem[] {
  const floor = Math.max(1, level - 100);
  return items.filter((it) => it.level >= floor);
}

async function buildPools(level: number, elementWeights: Record<number, number>): Promise<Pools> {
  const [rawItems, typeMap] = await Promise.all([getItemsUpToLevel(level), getItemTypeMap()]);
  const items = dedupeItems(withLevelFloor(rawItems, level));
  const bySuper = (st: number) => items.filter((it) => typeMap.get(it.typeId) === st);

  // Le `level` d'un familier reflète son élevage, pas sa puissance (tous plafonnent très bas,
  // souvent ≤20) : le plancher de niveau générique les exclurait tous à tort. Pool séparé, sans
  // ce filtre — juste dédoublonné.
  const familierPoolSource = dedupeItems(rawItems).filter((it) => typeMap.get(it.typeId) === SUPERTYPE.FAMILIER);

  const [amulette, arme, bouclier, ceinture, bottes, chapeau, cape, anneau, familier, dofus] = await Promise.all([
    topNWithSets(bySuper(SUPERTYPE.AMULETTE), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.ARME), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.BOUCLIER), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.CEINTURE), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.BOTTES), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.CHAPEAU), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.CAPE), elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.ANNEAU), elementWeights, POOL_SIZE),
    topNWithSets(familierPoolSource, elementWeights, POOL_SIZE),
    topNWithSets(bySuper(SUPERTYPE.DOFUS_TROPHEE), elementWeights, POOL_SIZE * 2),
  ]);

  return { amulette, arme, bouclier, ceinture, bottes, chapeau, cape, anneau, familier, dofus };
}

function candidatesForSlot(slot: SlotKey, pools: Pools, build: Build): (RawItem | null)[] {
  if (slot === "amulette") return pools.amulette;
  if (slot === "arme") return pools.arme;
  if (slot === "bouclier") return build.arme?.twoHanded ? [null] : [null, ...pools.bouclier];
  if (slot === "ceinture") return pools.ceinture;
  if (slot === "bottes") return pools.bottes;
  if (slot === "chapeau") return pools.chapeau;
  if (slot === "cape") return pools.cape;
  if (slot === "anneau1" || slot === "anneau2") {
    const otherSlot = slot === "anneau1" ? "anneau2" : "anneau1";
    const otherId = build[otherSlot]?.id;
    return pools.anneau.filter((it) => it.id !== otherId);
  }
  if (slot === "familier") return [null, ...pools.familier];
  if (DOFUS_SLOTS.includes(slot)) {
    const others = DOFUS_SLOTS.filter((s) => s !== slot);
    const usedIds = new Set(others.map((s) => build[s]?.id).filter((x): x is number => x !== undefined));
    const otherHasPrysmaradite = others.some((s) => build[s]?.typeId === PRYSMARADITE_TYPE_ID);
    return [
      null,
      ...pools.dofus.filter(
        (it) => !usedIds.has(it.id) && !(otherHasPrysmaradite && it.typeId === PRYSMARADITE_TYPE_ID),
      ),
    ];
  }
  return [null];
}

async function preloadItemSets(pools: Pools): Promise<Map<number, ItemSet>> {
  const ids = new Set<number>();
  for (const list of Object.values(pools)) for (const it of list) if (it.itemSetId >= 0) ids.add(it.itemSetId);
  const sets = await Promise.all([...ids].map((id) => getItemSet(id)));
  const map = new Map<number, ItemSet>();
  sets.forEach((s, i) => {
    if (s) map.set([...ids][i], s);
  });
  return map;
}

function seedAssign(
  pools: Pools,
  elementWeights: Record<number, number>,
  score: (item: RawItem) => number = (it) => prescore(it, elementWeights),
): Build {
  const build: Build = {};
  for (const slot of ALL_SLOTS) {
    const cands = candidatesForSlot(slot, pools, build);
    let best: RawItem | null = null;
    let bestScore = slot === "bouclier" || slot === "familier" || DOFUS_SLOTS.includes(slot) ? -1 : -Infinity;
    for (const c of cands) {
      const s = c ? score(c) : 0;
      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
    if (best) build[slot] = best;
  }
  return build;
}

// PRNG déterministe (mulberry32) : mêmes réglages ⇒ mêmes redémarrages ⇒ même résultat final,
// pas de dispersion d'un clic sur "Générer" à l'autre pour une requête identique.
function makeRng(seedStr: string): () => number {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RESTART_SEEDS = 40;

/** Redémarrages "à poids déformés" (repris de stuffopti) : converger sous un score aléatoirement
 * bruité explore des bassins que la seule recherche locale — qui ne bouge qu'un emplacement à la
 * fois — ne peut pas atteindre depuis le point de départ glouton. On juge toujours le résultat
 * sous le VRAI score ensuite (scoreBuild), le bruit ne sert qu'à diversifier le point de départ. */
function jitteredSeeds(pools: Pools, elementWeights: Record<number, number>, rng: () => number, n: number): Build[] {
  const seeds: Build[] = [];
  for (let i = 0; i < n; i++) {
    const noise = new Map<number, number>();
    const jitteredScore = (item: RawItem): number => {
      let f = noise.get(item.id);
      if (f === undefined) {
        f = 0.4 + rng() * 1.4; // ×[0.4, 1.8]
        noise.set(item.id, f);
      }
      return prescore(item, elementWeights) * f;
    };
    seeds.push(seedAssign(pools, elementWeights, jitteredScore));
  }
  return seeds;
}

function localSearch(
  build: Build,
  pools: Pools,
  itemSets: Map<number, ItemSet>,
  targets: ResolvedTarget[],
  level: number,
  constraints: { minPA?: number; minPM?: number; minCritPct?: number },
): { build: Build; detail: ScoreDetail } {
  let current = { ...build };
  let detail = scoreBuild(current, itemSets, targets, level, constraints);

  let improved = true;
  let guard = 0;
  while (improved && guard < 40) {
    improved = false;
    guard++;
    for (const slot of ALL_SLOTS) {
      const cands = candidatesForSlot(slot, pools, current);
      let bestItem = current[slot] ?? null;
      let bestDetail = detail;
      for (const cand of cands) {
        if ((current[slot]?.id ?? null) === (cand?.id ?? null)) continue;
        const trial = { ...current, [slot]: cand ?? undefined };
        if (!cand) delete trial[slot];
        const d = scoreBuild(trial, itemSets, targets, level, constraints);
        if (d.score > bestDetail.score) {
          bestDetail = d;
          bestItem = cand;
        }
      }
      if (bestDetail.score > detail.score) {
        if (bestItem) current[slot] = bestItem;
        else delete current[slot];
        detail = bestDetail;
        improved = true;
      }
    }
  }
  return { build: current, detail };
}

export interface OptimizeResult {
  build: Build;
  detail: ScoreDetail;
  targets: ResolvedTarget[];
}

export async function optimize(
  classId: number,
  level: number,
  targets: DamageTarget[],
  constraints: { minPA?: number; minPM?: number; minCritPct?: number },
): Promise<OptimizeResult> {
  const resolvedTargets: ResolvedTarget[] = await Promise.all(
    targets.map(async (t) => {
      if (t.type === "spell" && t.spellId) {
        const sl = await getSpellAtLevel(t.spellId, level);
        return { ...t, spellLevel: sl ?? undefined };
      }
      return { ...t };
    }),
  );

  // Arme précise sélectionnée par l'utilisateur (cible "weapon" avec weaponId) : verrouillée
  // dans le build, l'optimiseur ne cherche plus l'arme, seulement le reste.
  const lockedWeaponId = targets.find((t) => t.type === "weapon" && t.weaponId)?.weaponId;
  const lockedWeapon = lockedWeaponId ? await getItemById(lockedWeaponId, level) : null;
  if (lockedWeaponId && !lockedWeapon) throw new Error("Arme introuvable pour ce niveau");

  // Pondérations initiales : sorts + l'arme si elle est déjà verrouillée. Sans lui passer l'arme
  // ici, une cible "weapon" seule (sans sort) sur une arme Feu/Eau/Air retombait sur le défaut
  // Force (buildElementWeights) pour construire TOUS les pools hors arme — biaisant leur classement
  // par prescore vers la mauvaise caractéristique dès le départ (greedy/2-opt en pâtissent, la
  // recherche locale s'en remet en général car elle réévalue le vrai score sur tout le pool).
  const initialWeights = buildElementWeights(lockedWeapon ? { arme: lockedWeapon } : {}, resolvedTargets);
  const pools = await buildPools(level, initialWeights);
  if (lockedWeapon) pools.arme = [lockedWeapon];
  const itemSets = await preloadItemSets(pools);

  // multi-départs : greedy + (si l'arme n'est pas verrouillée) jusqu'à 5 meilleures armes forcées
  // + redémarrages bruités (RESTART_SEEDS), pour couvrir bien plus de combinaisons que le seul
  // point de départ glouton — déterministe : mêmes réglages ⇒ même seed RNG ⇒ même résultat.
  const rng = makeRng(JSON.stringify({ classId, level, targets, constraints }));
  const seeds: Build[] = [seedAssign(pools, initialWeights), ...jitteredSeeds(pools, initialWeights, rng, RESTART_SEEDS)];
  if (!lockedWeapon) {
    const topWeapons = topN(pools.arme, initialWeights, 5);
    for (const w of topWeapons) {
      const seed = seedAssign(pools, initialWeights);
      seed.arme = w;
      seeds.push(seed);
    }
  }

  let best: { build: Build; detail: ScoreDetail } | null = null;
  for (const seed of seeds) {
    const result = localSearch(seed, pools, itemSets, resolvedTargets, level, constraints);
    if (!best || result.detail.score > best.detail.score) best = result;
  }
  if (!best) throw new Error("Aucun build généré");

  // passe 2-opt allégée : couples d'emplacements, candidats restreints au top 12
  const slotsForTwoOpt = ALL_SLOTS;
  let improvedTwoOpt = true;
  let guard = 0;
  while (improvedTwoOpt && guard < 3) {
    improvedTwoOpt = false;
    guard++;
    for (let i = 0; i < slotsForTwoOpt.length; i++) {
      for (let j = i + 1; j < slotsForTwoOpt.length; j++) {
        const slotA = slotsForTwoOpt[i];
        const slotB = slotsForTwoOpt[j];
        const candsA = candidatesForSlot(slotA, pools, best.build).slice(0, 12);
        const candsB0 = candidatesForSlot(slotB, pools, best.build).slice(0, 12);
        for (const ca of candsA) {
          for (const cb of candsB0) {
            const trial: Build = { ...best.build };
            if (ca) trial[slotA] = ca;
            else delete trial[slotA];
            if (cb) trial[slotB] = cb;
            else delete trial[slotB];
            const d = scoreBuild(trial, itemSets, resolvedTargets, level, constraints);
            if (d.score > best.detail.score) {
              best = { build: trial, detail: d };
              improvedTwoOpt = true;
            }
          }
        }
      }
    }
  }

  return { build: best.build, detail: best.detail, targets: resolvedTargets };
}
