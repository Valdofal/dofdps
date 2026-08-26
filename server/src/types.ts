export interface RawEffect {
  characteristic: number; // -1 = ligne de dégâts pure (voir elementId + effectId)
  elementId: number;
  from: number;
  to: number;
  effectId: number;
}

export interface RawItem {
  id: number;
  name: string;
  level: number;
  typeId: number;
  itemSetId: number;
  criterions: string;
  img?: string;
  effects: RawEffect[];
  // arme uniquement
  apCost?: number;
  range?: number;
  minRange?: number;
  criticalHitBonus?: number;
  criticalHitProbability?: number;
  twoHanded?: boolean;
  isSaleable?: boolean;
  hasSource?: boolean;
}

export interface ItemType {
  id: number;
  superTypeId: number;
  name: string;
}

export interface ItemSet {
  id: number;
  name: string;
  itemIds: number[];
  // bonusesByCount[n] = effets totaux (pas incrémentaux) pour n objets équipés (n>=2)
  bonusesByCount: Record<number, RawEffect[]>;
}

export interface Breed {
  id: number;
  name: string;
  spellIds: number[];
}

export interface SpellLevel {
  spellId: number;
  spellName: string;
  grade: number;
  apCost: number;
  range: number;
  minRange: number;
  rangeCanBeBoosted: boolean;
  criticalHitProbability: number;
  minPlayerLevel: number;
  /** 0 = pas de limite ; sinon nombre max de lancers de CE sort par tour, indépendant du PA
   * disponible (beaucoup de sorts ne se relancent pas juste parce qu'il reste du PA). */
  maxCastPerTurn: number;
  effects: RawEffect[]; // dégâts en effectId (pas characteristic)
  criticalEffects: RawEffect[];
}

export type SlotKey =
  | "amulette"
  | "arme"
  | "bouclier"
  | "ceinture"
  | "bottes"
  | "chapeau"
  | "cape"
  | "anneau1"
  | "anneau2"
  | "familier"
  | "dofus1"
  | "dofus2"
  | "dofus3"
  | "dofus4"
  | "dofus5"
  | "dofus6";

export const DOFUS_SLOTS: SlotKey[] = ["dofus1", "dofus2", "dofus3", "dofus4", "dofus5", "dofus6"];

export const ALL_SLOTS: SlotKey[] = [
  "amulette",
  "arme",
  "bouclier",
  "ceinture",
  "bottes",
  "chapeau",
  "cape",
  "anneau1",
  "anneau2",
  "familier",
  ...DOFUS_SLOTS,
];

export interface DamageTarget {
  type: "spell" | "weapon";
  spellId?: number; // requis si type === "spell"
  weaponId?: number; // requis si type === "weapon" : arme précise, verrouillée dans le stuff
  /** Uniquement pour un sort/arme "meilleur élément" (adaptatif) : quel élément l'utilisateur
   * a choisi pour ce calcul. Ignoré pour un sort à élément fixe. */
  element?: "terre" | "feu" | "eau" | "air";
}

export interface Constraints {
  minPA?: number;
  minPM?: number;
  minCritPct?: number;
}

export interface OptimizeRequest {
  classId: number;
  level: number;
  targets: DamageTarget[];
  constraints?: Constraints;
}
