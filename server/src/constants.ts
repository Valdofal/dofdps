// Ids vérifiés contre l'API DofusDB (https://api.dofusdb.fr) le 2026-08-26.
// Deux tables DIFFÉRENTES à ne jamais confondre :
//  - CHAR.*      : `effects[].characteristic` sur les objets/panoplies (bonus d'équipement)
//  - DAMAGE_EFFECT_TO_ELEMENT : `effects[].effectId` sur les sorts/armes (lignes de dégâts)

export const CHAR = {
  PA: 1,
  FORCE: 10,
  VITALITE: 11,
  SAGESSE: 12,
  CHANCE: 13,
  AGILITE: 14,
  INTELLIGENCE: 15,
  DOMMAGES: 16,
  CRIT_PCT: 18,
  PORTEE: 19,
  PM: 23,
  PUISSANCE: 25,
  INVOCATIONS: 26,
  RES_PCT_TERRE: 33,
  RES_PCT_FEU: 34,
  RES_PCT_EAU: 35,
  RES_PCT_AIR: 36,
  RES_PCT_NEUTRE: 37,
  PODS: 40,
  INITIATIVE: 44,
  PROSPECTION: 48,
  SOINS: 49,
  RES_FIXE_TERRE: 54,
  RES_FIXE_FEU: 55,
  RES_FIXE_EAU: 56,
  RES_FIXE_AIR: 57,
  RES_FIXE_NEUTRE: 58,
  FUITE: 78,
  TACLE: 79,
  RETRAIT_PA: 82,
  RETRAIT_PM: 83,
  DO_CRITIQUES: 86,
  DMG_TERRE: 88,
  DMG_FEU: 89,
  DMG_EAU: 90,
  DMG_AIR: 91,
  DMG_NEUTRE: 92,
  // Bonus de dégâts en % par catégorie (vérifiés via /characteristics) : distincts des bonus fixes
  // ci-dessus, multiplicatifs sur le total, pas encore appliqués partout (voir damage.ts).
  DO_DISTANCE_PCT: 120,
  DO_ARMES_PCT: 122,
  DO_SORTS_PCT: 123,
  DO_MELEE_PCT: 125,
} as const;

export type ElementId = 0 | 1 | 2 | 3 | 4;

export interface ElementDef {
  id: ElementId;
  name: string;
  key: "neutre" | "terre" | "feu" | "eau" | "air";
  statChar: number;
  dmgChar: number;
}

// elementId (utilisé dans effects[].elementId côté objets, effectElement côté sorts)
export const ELEMENTS: ElementDef[] = [
  { id: 0, name: "Neutre", key: "neutre", statChar: CHAR.FORCE, dmgChar: CHAR.DMG_NEUTRE },
  { id: 1, name: "Terre", key: "terre", statChar: CHAR.FORCE, dmgChar: CHAR.DMG_TERRE },
  { id: 2, name: "Feu", key: "feu", statChar: CHAR.INTELLIGENCE, dmgChar: CHAR.DMG_FEU },
  { id: 3, name: "Eau", key: "eau", statChar: CHAR.CHANCE, dmgChar: CHAR.DMG_EAU },
  { id: 4, name: "Air", key: "air", statChar: CHAR.AGILITE, dmgChar: CHAR.DMG_AIR },
];

export function elementById(id: number): ElementDef {
  const e = ELEMENTS.find((e) => e.id === id);
  if (!e) throw new Error(`Élément inconnu: ${id}`);
  return e;
}

// effectId des lignes de DÉGÂTS (sorts en `effects[]`, armes en `effects[]` avec characteristic=-1).
// Deux familles, même ordre Ankama Eau/Terre/Air/Feu/Neutre dans les deux cas :
//  - 96-100 : dégâts purs
//  - 91-95  : "vol" (dégâts + soin au lanceur, ex. Extorsion du Sram, Cri du Corbac de l'Osamodas)
//    — reste un vrai sort de dégâts pour l'optimiseur, seul le soin annexe n'est pas modélisé.
export const DAMAGE_EFFECT_TO_ELEMENT: Record<number, ElementId> = {
  96: 3, // eau
  97: 1, // terre
  98: 4, // air
  99: 2, // feu
  100: 0, // neutre
  91: 3, // vol eau
  92: 1, // vol terre
  93: 4, // vol air
  94: 2, // vol feu
  95: 0, // vol neutre
};
export const DAMAGE_EFFECT_IDS = Object.keys(DAMAGE_EFFECT_TO_ELEMENT).map(Number);

// "Dégâts/vol du meilleur élément" (confirmé via /effects : descriptions 2822 et 2828) — le coup
// utilise la plus haute caractéristique parmi Force/Intelligence/Chance/Agilité, quel que soit
// l'élément normalement assigné. ~130 lignes de sorts concernées sur l'API, donc pas anecdotique.
// Dépend de tout le build à la fois (toutes les stats, donc tous les objets) : pas d'auto-calcul,
// c'est l'utilisateur qui choisit l'élément à la sélection du sort/arme (DamageTarget.element).
export const ADAPTIVE_DAMAGE_EFFECT_IDS = new Set([2822, 2828]);

// item-super-types Ankama -> notre découpage interne d'emplacements
export const SUPERTYPE = {
  AMULETTE: 1,
  ARME: 2,
  ANNEAU: 3,
  CEINTURE: 4,
  BOTTES: 5,
  BOUCLIER: 7,
  CHAPEAU: 10,
  CAPE: 11,
  FAMILIER: 12,
  DOFUS_TROPHEE: 13,
} as const;

// typeId (pas superTypeId) : un stuff ne peut porter qu'UNE seule Prysmaradite, contrairement
// aux Dofus/Trophées qui partagent les mêmes 6 emplacements sans cette limite.
export const PRYSMARADITE_TYPE_ID = 217;

// Paliers de coût des points de caractéristiques investis en montant de niveau.
// Identiques pour les 19 classes (vérifié via /breeds : statsPointsForX).
export const STAT_TIERS: [threshold: number, cost: number][] = [
  [0, 1],
  [100, 2],
  [200, 3],
  [300, 4],
];

// Codes des conditions de port (`criterions`), déduits par recoupement sur l'API.
export const CRITERION_CODE_TO_CHAR: Record<string, number> = {
  CS: CHAR.FORCE,
  CI: CHAR.INTELLIGENCE,
  CC: CHAR.CHANCE,
  CA: CHAR.AGILITE,
  CV: CHAR.VITALITE,
  CW: CHAR.SAGESSE,
  CP: CHAR.PA,
  CM: CHAR.PM,
};

export const DOFUSDB_BASE = "https://api.dofusdb.fr";
