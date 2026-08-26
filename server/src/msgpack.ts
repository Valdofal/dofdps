// Encodeur MessagePack minimal (juste ce qu'il faut : map plate de nombres/tableaux de nombres).
// Pas de dépendance externe : le format du lien de partage DofusBook (reverse-engineered depuis
// un lien réel généré par "dofus-stuffer") n'utilise que ces primitives.

function encodeUint(n: number): number[] {
  if (n < 0) throw new Error("uint négatif non supporté");
  if (n < 0x80) return [n]; // positive fixint
  if (n <= 0xff) return [0xcc, n];
  if (n <= 0xffff) return [0xcd, (n >> 8) & 0xff, n & 0xff];
  return [0xce, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function encodeStr(s: string): number[] {
  const bytes = Buffer.from(s, "utf8");
  if (bytes.length > 31) throw new Error("fixstr max 31 octets");
  return [0xa0 | bytes.length, ...bytes];
}

function encodeArray(values: number[]): number[] {
  const n = values.length;
  const header = n <= 15 ? [0x90 | n] : [0xdc, (n >> 8) & 0xff, n & 0xff];
  return [...header, ...values.flatMap(encodeUint)];
}

export type MsgpackValue = number | number[];

export function encodeFlatMap(obj: Record<string, MsgpackValue>): Buffer {
  const entries = Object.entries(obj);
  if (entries.length > 15) throw new Error("fixmap max 15 clés");
  const bytes: number[] = [0x80 | entries.length];
  for (const [k, v] of entries) {
    bytes.push(...encodeStr(k));
    bytes.push(...(Array.isArray(v) ? encodeArray(v) : encodeUint(v)));
  }
  return Buffer.from(bytes);
}
