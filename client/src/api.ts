export interface ClassSummary {
  id: number;
  name: string;
}

export interface SpellSummary {
  spellId: number;
  name: string;
  apCost: number;
  elementKey: "neutre" | "terre" | "feu" | "eau" | "air";
  range: number;
}

export interface DamageTarget {
  type: "spell" | "weapon";
  spellId?: number;
  weight: number;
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
  objective?: "hit" | "turn";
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
  dpt: number;
  castsPerTurn: number;
}

export interface OptimizeResponse {
  slots: Record<string, ItemSlot | null>;
  sheet: Sheet;
  score: number;
  dptByTarget: DptEntry[];
  activeSets: { id: number; name: string; count: number }[];
  violations: string[];
  dofusbookUrl: string;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Erreur HTTP ${res.status}`);
  }
  return res.json();
}

export function getClasses(): Promise<ClassSummary[]> {
  return fetch("/api/classes").then((r) => json(r));
}

export function getSpells(classId: number, level: number): Promise<SpellSummary[]> {
  return fetch(`/api/classes/${classId}/spells?level=${level}`).then((r) => json(r));
}

export function postOptimize(body: OptimizeRequest): Promise<OptimizeResponse> {
  return fetch("/api/optimize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => json(r));
}
