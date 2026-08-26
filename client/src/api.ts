export interface ClassSummary {
  id: number;
  name: string;
}

export type ElementKey = "neutre" | "terre" | "feu" | "eau" | "air" | "meilleur";

export interface SpellSummary {
  spellId: number;
  name: string;
  apCost: number;
  elementKey: ElementKey;
  range: number;
}

export interface WeaponSummary {
  id: number;
  name: string;
  level: number;
  img?: string;
  elementKey: ElementKey | null;
}

export interface DamageTarget {
  type: "spell" | "weapon";
  spellId?: number;
  weaponId?: number;
  /** Requis si la cible est "meilleur élément" : quel élément utiliser pour le calcul. */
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

export interface ItemSlot {
  id: number;
  name: string;
  level: number;
  img?: string;
}

export interface Sheet {
  level: number;
  PA: number;
  PM: number;
  critPctItems: number;
  vitalite: number;
  pv: number;
  statByChar: Record<string, number>;
}

export interface DptEntry {
  label: string;
  elementKey: string;
  apCost: number;
  hitDamage: number;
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
  dommagesCombines: number;
  domCritiques: number;
  pctDoSorts: number;
  pctDoArmes: number;
  pctDoMelee: number;
  pctDoDistance: number;
}

export interface OptimizeResponse {
  slots: Record<string, ItemSlot | null>;
  sheet: Sheet;
  statsRecap: StatsRecap;
  score: number;
  dptByTarget: DptEntry[];
  activeSets: { id: number; name: string; count: number }[];
  violations: string[];
  dofusbookUrl: string;
}

// En local, VITE_API_BASE est vide : /api/* passe par le proxy Vite (vite.config.ts) vers :4000.
// En prod (front et back déployés séparément, ex. Vercel + EC2), VITE_API_BASE pointe vers
// l'URL publique de l'API (ex. https://api.mondomaine.com) — à définir au build du front.
const API_BASE = import.meta.env.VITE_API_BASE ?? "";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Erreur HTTP ${res.status}`);
  }
  return res.json();
}

export function getClasses(): Promise<ClassSummary[]> {
  return fetch(`${API_BASE}/api/classes`).then((r) => json(r));
}

export function getSpells(classId: number, level: number): Promise<SpellSummary[]> {
  return fetch(`${API_BASE}/api/classes/${classId}/spells?level=${level}`).then((r) => json(r));
}

export function searchWeapons(q: string, level: number): Promise<WeaponSummary[]> {
  return fetch(`${API_BASE}/api/weapons?q=${encodeURIComponent(q)}&level=${level}`).then((r) => json(r));
}

export function postOptimize(body: OptimizeRequest): Promise<OptimizeResponse> {
  return fetch(`${API_BASE}/api/optimize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => json(r));
}
