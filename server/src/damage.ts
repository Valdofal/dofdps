import { ADAPTIVE_DAMAGE_EFFECT_IDS, CHAR, DAMAGE_EFFECT_TO_ELEMENT, STAT_TIERS, elementById } from "./constants.js";
import { computePkFromCounts, evalCriterions, parseCriterions } from "./criterions.js";
import type { ItemSet, RawEffect, RawItem, SlotKey, SpellLevel } from "./types.js";

export type StatTotals = Record<number, number>;

export interface AggregatedBuild {
  totals: StatTotals;
  pk: number;
  activeSets: { id: number; name: string; count: number }[];
  itemsUsed: RawItem[];
}

function diceAverage(effect: RawEffect): number {
  // Sur les objets/panoplies, from/to sont déjà résolus. Sur les sorts, on lit diceNum/diceSide
  // en amont dans dofusdb.ts -> stockés ici dans from/to (voir getSpellLevels).
  if (effect.to <= effect.from) return effect.from;
  return (effect.from + effect.to) / 2;
}

export function addEffects(totals: StatTotals, effects: RawEffect[]): void {
  for (const e of effects) {
    if (e.characteristic < 0) continue; // ligne de dégâts, pas un bonus de caractéristique
    totals[e.characteristic] = (totals[e.characteristic] ?? 0) + diceAverage(e);
  }
}

export function aggregateBuild(items: Partial<Record<SlotKey, RawItem>>, itemSets: Map<number, ItemSet>): AggregatedBuild {
  const totals: StatTotals = {};
  const countBySet = new Map<number, number>();
  const itemsUsed = Object.values(items).filter((x): x is RawItem => !!x);

  for (const item of itemsUsed) {
    addEffects(totals, item.effects);
    if (item.itemSetId >= 0) countBySet.set(item.itemSetId, (countBySet.get(item.itemSetId) ?? 0) + 1);
  }

  const activeSets: { id: number; name: string; count: number }[] = [];
  for (const [setId, count] of countBySet.entries()) {
    if (count < 2) continue;
    const set = itemSets.get(setId);
    if (!set) continue;
    const bonus = set.bonusesByCount[count];
    if (bonus) addEffects(totals, bonus);
    activeSets.push({ id: setId, name: set.name, count });
  }

  const pk = computePkFromCounts(countBySet);
  return { totals, pk, activeSets, itemsUsed };
}

export function investedPoints(level: number): number {
  return Math.max(0, (level - 1) * 5);
}

/** Convertit un nombre de "points bruts" en valeur de caractéristique, selon les paliers de coût
 * (1:1 jusqu'à 100 de stat, puis 2:1 jusqu'à 200, 3:1 jusqu'à 300, 4:1 au-delà). */
export function pointsToStatValue(rawPoints: number): number {
  let remaining = Math.max(0, rawPoints);
  let value = 0;
  for (let i = 0; i < STAT_TIERS.length && remaining > 0; i++) {
    const [tierStart, cost] = STAT_TIERS[i];
    const tierEnd = STAT_TIERS[i + 1]?.[0] ?? Infinity;
    const tierCapacity = tierEnd - tierStart; // en points de stat
    const costToFillTier = tierCapacity === Infinity ? Infinity : tierCapacity * cost;
    if (remaining >= costToFillTier) {
      value += tierCapacity;
      remaining -= costToFillTier;
    } else {
      value += remaining / cost;
      remaining = 0;
    }
  }
  return Math.floor(value);
}

export interface Sheet {
  level: number;
  PA: number;
  PM: number;
  critPctItems: number;
  vitalite: number;
  pv: number;
  statByChar: Record<number, number>; // caractéristique -> valeur finale (objets + points investis)
}

/** `elementWeights`: poids par characteristic-id de la stat primaire visée (Force/Int/Chance/Agi),
 * utilisé pour répartir les points de caractéristiques entre éléments joués. */
export function computeSheet(
  totals: StatTotals,
  level: number,
  elementWeights: Record<number, number>,
): Sheet {
  const paBase = level >= 100 ? 7 : 6;
  const PA = Math.min(12, paBase + (totals[CHAR.PA] ?? 0));
  const PM = Math.min(6, 3 + (totals[CHAR.PM] ?? 0));

  const rawPoints = investedPoints(level);
  const weightSum = Object.values(elementWeights).reduce((a, b) => a + b, 0) || 1;

  const statByChar: Record<number, number> = {};
  for (const [charIdStr, w] of Object.entries(elementWeights)) {
    const charId = Number(charIdStr);
    const invested = pointsToStatValue((rawPoints * w) / weightSum);
    statByChar[charId] = (totals[charId] ?? 0) + invested;
  }

  return {
    level,
    PA,
    PM,
    critPctItems: totals[CHAR.CRIT_PCT] ?? 0,
    vitalite: totals[CHAR.VITALITE] ?? 0,
    pv: 50 + 5 * level + (totals[CHAR.VITALITE] ?? 0),
    statByChar,
  };
}

export interface StatsRecap {
  PA: number;
  PM: number;
  PO: number;
  critPct: number;
  force: number;
  intelligence: number;
  chance: number;
  agilite: number;
  puissance: number;
  /** Somme des bonus de dégâts fixes : "Dommages" générique + les 5 bonus par élément — affichage
   * "combiné" façon récap DofusBook, PAS ce qui est réellement appliqué (seul l'élément joué par
   * chaque sort/arme compte dans le calcul, voir sumDamageLines). */
  dommagesCombines: number;
  domCritiques: number;
  /** Appliqués au calcul (voir sumDamageLines, kind spell/weapon). */
  pctDoSorts: number;
  pctDoArmes: number;
  /** PAS appliqués au calcul : dépendraient de la portée réelle du coup au combat (mêlée = à 1
   * case), qu'on ne simule pas ici. Affichés à titre informatif seulement. */
  pctDoMelee: number;
  pctDoDistance: number;
}

export function buildStatsRecap(totals: StatTotals, sheet: Sheet): StatsRecap {
  const statOrRaw = (char: number) => sheet.statByChar[char] ?? totals[char] ?? 0;
  return {
    PA: sheet.PA,
    PM: sheet.PM,
    PO: totals[CHAR.PORTEE] ?? 0,
    critPct: sheet.critPctItems,
    force: statOrRaw(CHAR.FORCE),
    intelligence: statOrRaw(CHAR.INTELLIGENCE),
    chance: statOrRaw(CHAR.CHANCE),
    agilite: statOrRaw(CHAR.AGILITE),
    puissance: totals[CHAR.PUISSANCE] ?? 0,
    dommagesCombines:
      (totals[CHAR.DOMMAGES] ?? 0) +
      (totals[CHAR.DMG_TERRE] ?? 0) +
      (totals[CHAR.DMG_FEU] ?? 0) +
      (totals[CHAR.DMG_EAU] ?? 0) +
      (totals[CHAR.DMG_AIR] ?? 0) +
      (totals[CHAR.DMG_NEUTRE] ?? 0),
    domCritiques: totals[CHAR.DO_CRITIQUES] ?? 0,
    pctDoSorts: totals[CHAR.DO_SORTS_PCT] ?? 0,
    pctDoArmes: totals[CHAR.DO_ARMES_PCT] ?? 0,
    pctDoMelee: totals[CHAR.DO_MELEE_PCT] ?? 0,
    pctDoDistance: totals[CHAR.DO_DISTANCE_PCT] ?? 0,
  };
}

export interface DptResult {
  label: string;
  elementKey: string;
  apCost: number;
  normalHit: number;
  critHit: number;
  critChancePct: number;
  /** Dégâts moyens d'UN lancer du sort/coup d'arme : (1-%crit)×normal + %crit×critique. */
  hitDamage: number;
}

/** elementId = -1 signifie "dégâts du meilleur élément" (effectId 2822/2828) : l'élément réel
 * n'est connu qu'au moment du calcul, une fois les caractéristiques du build disponibles. */
export function damageLinesOf(effects: RawEffect[]): { avg: number; elementId: number }[] {
  return effects
    .filter(
      (e) =>
        e.characteristic < 0 && (DAMAGE_EFFECT_TO_ELEMENT[e.effectId] !== undefined || ADAPTIVE_DAMAGE_EFFECT_IDS.has(e.effectId)),
    )
    .map((e) => ({
      avg: diceAverage(e),
      elementId: DAMAGE_EFFECT_TO_ELEMENT[e.effectId] ?? -1,
    }))
    .sort((a, b) => b.avg - a.avg);
}

/** "Dégâts du meilleur élément" (elementId -1) dépend de TOUTES les stats du build à la fois
 * (Force/Int/Chance/Agi), donc de tous les objets simultanément — un auto-calcul romprait
 * l'indépendance par élément sur laquelle repose tout le pool/scoring. Choix plus simple : c'est
 * l'utilisateur qui indique quel élément ce sort/arme doit taper (comme un sort à élément fixe
 * une fois le choix fait). `elementOverride` est ignoré si la ligne n'est pas adaptative. */
function resolveElement(elementId: number, elementOverride?: number): ReturnType<typeof elementById> {
  return elementById(elementId === -1 ? (elementOverride ?? 1 /* Terre par défaut */) : elementId);
}

/** Certains sorts/armes ont PLUSIEURS lignes de dégâts dans des éléments différents en même
 * temps (ex : Épée Maudite du Saigneur Guerrier — neutre + terre + ...), pas juste une ligne
 * "principale" — les ignorer sous-comptait fortement leurs dégâts réels. On somme toutes les
 * lignes, chacune avec la caractéristique/le bonus fixe de SON élément ; le bonus de dégâts
 * critiques (`Do.Critiques`) ne s'applique qu'une fois par coup, pas par ligne. */
function sumDamageLines(
  normalLines: { avg: number; elementId: number }[],
  critLines: { avg: number; elementId: number }[],
  totals: StatTotals,
  sheet: Sheet,
  elementOverride: number | undefined,
  kind: "spell" | "weapon",
): { normalHit: number; critHit: number; primaryElementKey: string } {
  const pui = totals[CHAR.PUISSANCE] ?? 0;
  let normalHit = 0;
  let critHit = 0;
  for (const line of normalLines) {
    const el = resolveElement(line.elementId, elementOverride);
    // sheet.statByChar ne contient une entrée QUE pour l'élément "actif" (celui de la ligne
    // principale, voir buildElementWeights) — les points investis n'y sont répartis que pour lui.
    // Mais la stat brute des objets (totals), elle, s'applique quel que soit l'élément joué : sans
    // ce repli, une ligne secondaire dans un autre élément (ex : Arc de Culbutœuf, vol eau/air en
    // plus de la ligne neutre) ignorait complètement la Chance/Agilité des objets équipés.
    const stat = sheet.statByChar[el.statChar] ?? totals[el.statChar] ?? 0;
    const flat = (totals[CHAR.DOMMAGES] ?? 0) + (totals[el.dmgChar] ?? 0);
    const mult = 1 + (stat + pui) / 100;
    const critAvg = critLines.find((l) => l.elementId === line.elementId)?.avg ?? line.avg;
    normalHit += line.avg * mult + flat;
    critHit += critAvg * mult + flat;
  }
  critHit += totals[CHAR.DO_CRITIQUES] ?? 0;
  // %Dommages Sorts / %Dommages Armes (caractéristiques distinctes, non ambiguës selon le type de
  // cible) : multiplicatif sur le total du coup, y compris le bonus de dégâts critiques.
  const typePct = kind === "spell" ? (totals[CHAR.DO_SORTS_PCT] ?? 0) : (totals[CHAR.DO_ARMES_PCT] ?? 0);
  const typeMult = 1 + typePct / 100;
  normalHit *= typeMult;
  critHit *= typeMult;
  const primaryElementKey = resolveElement(normalLines[0].elementId, elementOverride).key;
  return { normalHit, critHit, primaryElementKey };
}

export function computeDptForSpell(
  spellLevel: SpellLevel,
  totals: StatTotals,
  sheet: Sheet,
  elementOverride?: number,
): DptResult | null {
  const normalLines = damageLinesOf(spellLevel.effects);
  if (!normalLines.length) return null;
  const critLines = damageLinesOf(spellLevel.criticalEffects);
  const { normalHit, critHit, primaryElementKey } = sumDamageLines(normalLines, critLines, totals, sheet, elementOverride, "spell");

  const c = Math.min(100, spellLevel.criticalHitProbability + sheet.critPctItems) / 100;
  const hitDamage = (1 - c) * normalHit + c * critHit;

  return {
    label: spellLevel.spellName,
    elementKey: primaryElementKey,
    apCost: spellLevel.apCost,
    normalHit,
    critHit,
    critChancePct: c * 100,
    hitDamage,
  };
}

export function computeDptForWeapon(
  weapon: RawItem,
  totals: StatTotals,
  sheet: Sheet,
  elementOverride?: number,
): DptResult | null {
  const lines = damageLinesOf(weapon.effects);
  if (!lines.length || !weapon.apCost) return null;
  const { normalHit, critHit: critHitBase, primaryElementKey } = sumDamageLines(lines, [], totals, sheet, elementOverride, "weapon");
  const critHit = critHitBase + (weapon.criticalHitBonus ?? 0);

  const c = Math.min(100, (weapon.criticalHitProbability ?? 0) + sheet.critPctItems) / 100;
  const hitDamage = (1 - c) * normalHit + c * critHit;

  return {
    label: weapon.name,
    elementKey: primaryElementKey,
    apCost: weapon.apCost,
    normalHit,
    critHit,
    critChancePct: c * 100,
    hitDamage,
  };
}

/** true si l'objet est équipable au vu du build complet (conditions de port §4bis stuffopti). */
export function itemCriterionsSatisfied(
  item: RawItem,
  sheet: Sheet,
  totals: StatTotals,
  pk: number,
): boolean {
  const ast = parseCriterions(item.criterions);
  if (!ast) return true;
  return evalCriterions(ast, (code) => {
    switch (code) {
      case "CS":
        return totals[CHAR.FORCE] ?? 0;
      case "CI":
        return totals[CHAR.INTELLIGENCE] ?? 0;
      case "CC":
        return totals[CHAR.CHANCE] ?? 0;
      case "CA":
        return totals[CHAR.AGILITE] ?? 0;
      case "CV":
        return totals[CHAR.VITALITE] ?? 0;
      case "CW":
        return totals[CHAR.SAGESSE] ?? 0;
      case "CP":
        return sheet.PA;
      case "CM":
        return sheet.PM;
      case "PK":
        return pk;
      default:
        return undefined;
    }
  });
}
