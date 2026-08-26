// Évaluateur des conditions de port (`criterions`), grammaire déduite par recoupement sur
// l'API DofusDB (aucun endpoint ne documente ces codes). `|` (ou) < `&` (et) < atome, parenthèses.
// Ex. réel : "(CS>89&CI>89&CA>89)&(CP<12|CM<6)"
// Codes reconnus : CS/CI/CC/CA/CV/CW (caractéristiques), CP=PA, CM=PM, Pk=bonus de panoplie actifs.
// Codes inconnus (quêtes Qa/Qo/Qf, succès, abonnement PW/OS/BI/Sd/Sc/SG/PG/PS...) => réputés satisfaits.

type Node =
  | { kind: "and"; left: Node; right: Node }
  | { kind: "or"; left: Node; right: Node }
  | { kind: "atom"; code: string; op: string; value: number };

const ATOM_RE = /^([A-Za-z]{1,3})(>=|<=|>|<|=)(-?\d+)$/;

function tokenize(src: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  for (const ch of src) {
    if (ch === "&" || ch === "|" || ch === "(" || ch === ")") {
      if (cur) tokens.push(cur);
      cur = "";
      tokens.push(ch);
    } else if (ch === " ") {
      if (cur) tokens.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

class Parser {
  private pos = 0;
  constructor(private tokens: string[]) {}
  private peek() {
    return this.tokens[this.pos];
  }
  private next() {
    return this.tokens[this.pos++];
  }
  parseOr(): Node {
    let node = this.parseAnd();
    while (this.peek() === "|") {
      this.next();
      node = { kind: "or", left: node, right: this.parseAnd() };
    }
    return node;
  }
  parseAnd(): Node {
    let node = this.parseAtom();
    while (this.peek() === "&") {
      this.next();
      node = { kind: "and", left: node, right: this.parseAtom() };
    }
    return node;
  }
  parseAtom(): Node {
    const tok = this.next();
    if (tok === "(") {
      const inner = this.parseOr();
      if (this.peek() === ")") this.next();
      return inner;
    }
    const m = ATOM_RE.exec(tok ?? "");
    if (!m) return { kind: "atom", code: "__unknown__", op: "=", value: 0 };
    return { kind: "atom", code: m[1].toUpperCase(), op: m[2], value: Number(m[3]) };
  }
}

export function parseCriterions(src: string): Node | null {
  const cleaned = (src ?? "").trim();
  if (!cleaned) return null;
  try {
    return new Parser(tokenize(cleaned)).parseOr();
  } catch {
    return null;
  }
}

const KNOWN_CODES = new Set(["CS", "CI", "CC", "CA", "CV", "CW", "CP", "CM", "PK"]);

function compare(op: string, actual: number, expected: number): boolean {
  switch (op) {
    case ">":
      return actual > expected;
    case "<":
      return actual < expected;
    case ">=":
      return actual >= expected;
    case "<=":
      return actual <= expected;
    case "=":
      return actual === expected;
    default:
      return true;
  }
}

/** getValue(code) renvoie undefined pour un code non-connu => condition réputée satisfaite. */
export function evalCriterions(node: Node | null, getValue: (code: string) => number | undefined): boolean {
  if (!node) return true;
  if (node.kind === "and") return evalCriterions(node.left, getValue) && evalCriterions(node.right, getValue);
  if (node.kind === "or") return evalCriterions(node.left, getValue) || evalCriterions(node.right, getValue);
  if (node.code === "__unknown__" || !KNOWN_CODES.has(node.code)) return true;
  const actual = getValue(node.code);
  if (actual === undefined) return true;
  return compare(node.op, actual, node.value);
}

/** Nombre de bonus de panoplie actifs : Σ (pièces_équipées − 1) par panoplie, tel que défini
 * par le code `Pk` (ex : 3 pièces d'une panoplie + 3 pièces d'une autre = 4, pas 2). */
export function computePkFromCounts(countByItemSetId: Map<number, number>): number {
  let pk = 0;
  for (const count of countByItemSetId.values()) {
    if (count >= 2) pk += count - 1;
  }
  return pk;
}
