import { useEffect, useMemo, useState } from "react";
import "./App.css";
import {
  getClasses,
  getSpells,
  postOptimize,
  type ClassSummary,
  type OptimizeResponse,
  type SpellSummary,
} from "./api";

const SLOT_ORDER = [
  "chapeau",
  "cape",
  "amulette",
  "anneau1",
  "anneau2",
  "ceinture",
  "bottes",
  "bouclier",
  "arme",
  "familier",
  "dofus1",
  "dofus2",
  "dofus3",
  "dofus4",
  "dofus5",
  "dofus6",
] as const;

const SLOT_LABELS: Record<string, string> = {
  chapeau: "Chapeau",
  cape: "Cape",
  amulette: "Amulette",
  anneau1: "Anneau",
  anneau2: "Anneau",
  ceinture: "Ceinture",
  bottes: "Bottes",
  bouclier: "Bouclier",
  arme: "Arme",
  familier: "Familier",
  dofus1: "Dofus / Trophée",
  dofus2: "Dofus / Trophée",
  dofus3: "Dofus / Trophée",
  dofus4: "Dofus / Trophée",
  dofus5: "Dofus / Trophée",
  dofus6: "Dofus / Trophée",
};

const ELEMENT_LABELS: Record<string, string> = {
  neutre: "Neutre",
  terre: "Terre",
  feu: "Feu",
  eau: "Eau",
  air: "Air",
};

export default function App() {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classId, setClassId] = useState<number | null>(null);
  const [level, setLevel] = useState(200);

  const [spells, setSpells] = useState<SpellSummary[]>([]);
  const [spellsLoading, setSpellsLoading] = useState(false);
  const [selectedSpells, setSelectedSpells] = useState<Record<number, number>>({}); // spellId -> poids
  const [weaponWeight, setWeaponWeight] = useState<number | null>(1); // null = décoché

  const [minPA, setMinPA] = useState<string>("");
  const [minPM, setMinPM] = useState<string>("");
  const [minCrit, setMinCrit] = useState<string>("");
  const [objective, setObjective] = useState<"hit" | "turn">("hit");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OptimizeResponse | null>(null);

  useEffect(() => {
    getClasses()
      .then((cs) => {
        setClasses(cs);
        if (cs.length) setClassId(cs[0].id);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (classId === null) return;
    setSpellsLoading(true);
    setSelectedSpells({});
    getSpells(classId, level)
      .then(setSpells)
      .catch((e) => setError(e.message))
      .finally(() => setSpellsLoading(false));
  }, [classId, level]);

  const targetsCount = Object.keys(selectedSpells).length + (weaponWeight !== null ? 1 : 0);

  const canSubmit = classId !== null && targetsCount > 0 && !loading;

  async function handleSubmit() {
    if (classId === null) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const targets = [
        ...Object.entries(selectedSpells).map(([spellId, weight]) => ({
          type: "spell" as const,
          spellId: Number(spellId),
          weight,
        })),
        ...(weaponWeight !== null ? [{ type: "weapon" as const, weight: weaponWeight }] : []),
      ];
      const res = await postOptimize({
        classId,
        level,
        targets,
        objective,
        constraints: {
          minPA: minPA ? Number(minPA) : undefined,
          minPM: minPM ? Number(minPM) : undefined,
          minCritPct: minCrit ? Number(minCrit) : undefined,
        },
      });
      setResult(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const statLine = useMemo(() => {
    if (!result) return null;
    const s = result.sheet;
    return `PA ${s.PA} · PM ${s.PM} · %Crit (objets) ${s.critPctItems.toFixed(0)}% · Vitalité ${Math.round(s.vitalite)} · PV ${Math.round(s.pv)}`;
  }, [result]);

  return (
    <div className="page">
      <header className="header">
        <h1>
          DofDPS <span className="tag">optimiseur de stuff par dégâts</span>
        </h1>
        <p className="sub">
          Choisis ta classe, ton niveau, et les sorts/armes sur lesquels tu veux taper fort. L'algorithme
          (recherche locale multi-départs + passe 2-opt) cherche le meilleur stuff équipable, à partir des
          vraies données <a href="https://dofusdb.fr" target="_blank" rel="noreferrer">DofusDB</a>.
        </p>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <div className="layout">
        <section className="panel config">
          <h2>Configuration</h2>

          <label className="field">
            <span>Classe</span>
            <select value={classId ?? ""} onChange={(e) => setClassId(Number(e.target.value))}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Niveau</span>
            <input
              type="number"
              min={1}
              max={200}
              value={level}
              onChange={(e) => setLevel(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
            />
          </label>

          <div className="field">
            <span>Objectif à maximiser</span>
            <div className="objective-toggle">
              <label>
                <input type="radio" checked={objective === "hit"} onChange={() => setObjective("hit")} />
                Dégâts d'un coup
              </label>
              <label>
                <input type="radio" checked={objective === "turn"} onChange={() => setObjective("turn")} />
                Dégâts sur le tour (PA)
              </label>
            </div>
          </div>

          <div className="field">
            <span>Cibles de dégâts</span>
            <label className="target-row">
              <input
                type="checkbox"
                checked={weaponWeight !== null}
                onChange={(e) => setWeaponWeight(e.target.checked ? 1 : null)}
              />
              <span className="target-name">⚔ Dégâts de l'arme équipée</span>
              {weaponWeight !== null && (
                <input
                  className="weight-input"
                  type="number"
                  min={1}
                  max={10}
                  value={weaponWeight}
                  onChange={(e) => setWeaponWeight(Number(e.target.value) || 1)}
                  title="Poids dans l'objectif"
                />
              )}
            </label>

            {spellsLoading && <p className="hint">Chargement des sorts…</p>}
            <div className="spell-list">
              {spells.map((s) => {
                const checked = s.spellId in selectedSpells;
                return (
                  <label className="target-row" key={s.spellId}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedSpells((prev) => {
                          const next = { ...prev };
                          if (e.target.checked) next[s.spellId] = 1;
                          else delete next[s.spellId];
                          return next;
                        })
                      }
                    />
                    <span className={`elchip el-${s.elementKey}`}>{ELEMENT_LABELS[s.elementKey]}</span>
                    <span className="target-name">
                      {s.name} <small>({s.apCost} PA, portée {s.range})</small>
                    </span>
                    {checked && (
                      <input
                        className="weight-input"
                        type="number"
                        min={1}
                        max={10}
                        value={selectedSpells[s.spellId]}
                        onChange={(e) =>
                          setSelectedSpells((prev) => ({ ...prev, [s.spellId]: Number(e.target.value) || 1 }))
                        }
                        title="Poids dans l'objectif"
                      />
                    )}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="field constraints">
            <span>Contraintes minimales (optionnel)</span>
            <div className="constraints-grid">
              <label>
                PA ≥
                <input type="number" min={4} max={12} value={minPA} onChange={(e) => setMinPA(e.target.value)} />
              </label>
              <label>
                PM ≥
                <input type="number" min={2} max={6} value={minPM} onChange={(e) => setMinPM(e.target.value)} />
              </label>
              <label>
                %Crit ≥
                <input type="number" min={0} max={100} value={minCrit} onChange={(e) => setMinCrit(e.target.value)} />
              </label>
            </div>
          </div>

          <button className="go-btn" disabled={!canSubmit} onClick={handleSubmit}>
            {loading ? "Optimisation en cours… (~20-30 s)" : "Générer le stuff"}
          </button>
          {targetsCount === 0 && <p className="hint">Sélectionne au moins une cible de dégâts.</p>}
        </section>

        <section className="panel result">
          <h2>Résultat</h2>
          {!result && !loading && <p className="hint">Configure puis clique sur « Générer le stuff ».</p>}
          {loading && <p className="hint">Recherche du meilleur stuff sur le catalogue complet…</p>}

          {result && (
            <>
              {result.violations.length > 0 && (
                <div className="warning-banner">
                  ⚠ Conditions de port possiblement non satisfaites : {result.violations.join(", ")}
                </div>
              )}

              <p className="sheet-line">{statLine}</p>

              <div className="dpt-list">
                {result.dptByTarget.map((d, i) => (
                  <div className="dpt-card" key={i}>
                    <div className="dpt-name">
                      <span className={`elchip el-${d.elementKey}`}>{ELEMENT_LABELS[d.elementKey]}</span>
                      {d.label}
                    </div>
                    <div className="dpt-numbers">
                      <span>
                        <b>{Math.round(d.hitDamage)}</b> dégâts / coup
                      </span>
                      <span>
                        <b>{Math.round(d.dpt)}</b> dégâts / tour ({d.castsPerTurn.toFixed(1)}× à {d.apCost} PA)
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {result.activeSets.length > 0 && (
                <div className="sets">
                  <b>Panoplies actives :</b>{" "}
                  {result.activeSets.map((s) => `${s.name} (${s.count})`).join(", ")}
                </div>
              )}

              <div className="slots-grid">
                {SLOT_ORDER.map((slot) => {
                  const item = result.slots[slot];
                  return (
                    <div className={`slot-card ${!item ? "empty" : ""}`} key={slot}>
                      <div className="slot-label">{SLOT_LABELS[slot]}</div>
                      {item ? (
                        <>
                          {item.img && <img src={item.img} alt={item.name} loading="lazy" />}
                          <div className="slot-name">{item.name}</div>
                          <div className="slot-level">Niv. {item.level}</div>
                        </>
                      ) : (
                        <div className="slot-name muted">—</div>
                      )}
                    </div>
                  );
                })}
              </div>

              <a className="export-btn" href={result.dofusbookUrl} target="_blank" rel="noreferrer">
                Ouvrir dans DofusBook ↗
              </a>
              <p className="hint small">
                Lien généré automatiquement (format reverse-engineered) : si l'ouverture échoue ou place mal un
                Dofus/Trophée/Prysmaradite, ajuste manuellement dans DofusBook.
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
