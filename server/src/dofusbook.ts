import { encodeFlatMap } from "./msgpack.js";
import type { RawItem, SlotKey } from "./types.js";

// Ordre des 16 emplacements dans le champ "5" du lien de partage DofusBook / dofus-stuffer.
// Reverse-engineered depuis un lien réel (MessagePack + base64 derrière `?stuff=`) : voir README.
// ⚠️ Les 6 emplacements Dofus/Trophée/Prysmaradite ne sont, dans notre pool, pas distingués par
// sous-type : on les place dans l'ordre sans garantie que la position exige un sous-type précis.
const DOFUSBOOK_SLOT_ORDER: SlotKey[] = [
  "cape",
  "chapeau",
  "ceinture",
  "bottes",
  "amulette",
  "anneau1",
  "anneau2",
  "dofus1",
  "dofus2",
  "dofus3",
  "dofus4",
  "dofus5",
  "dofus6",
  "bouclier",
  "arme",
  "familier",
];

export function buildDofusBookUrl(build: Partial<Record<SlotKey, RawItem>>, level: number): string {
  const ids = DOFUSBOOK_SLOT_ORDER.map((slot) => build[slot]?.id ?? 0);
  const buf = encodeFlatMap({ "2": Math.max(1, Math.floor(level)), "5": ids });
  const b64 = buf.toString("base64");
  return `https://www.dofusbook.net/fr/equipement/dofus-stuffer/objets?stuff=${encodeURIComponent(b64)}`;
}
