import { useEffect, useMemo, useState } from "react";
import "./App.css";
import {
  getClasses,
  getSpells,
  postOptimize,
  searchWeapons,
  type ClassSummary,
  type DamageTarget,
  type OptimizeResponse,
  type SpellSummary,
  type WeaponSummary,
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
  meilleur: "Meilleur élément",
};

type FixedElement = "terre" | "feu" | "eau" | "air";
const PICKABLE_ELEMENTS: FixedElement[] = ["terre", "feu", "eau", "air"];

export default function App() {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classId, setClassId] = useState<number | null>(null);
  const [level, setLevel] = useState(200);

  const [spells, setSpells] = useState<SpellSummary[]>([]);
  const [spellsLoading, setSpellsLoading] = useState(false);
  const [selectedSpells, setSelectedSpells] = useState<Set<number>>(new Set());
  // Choix d'élément pour les sorts "meilleur élément" sélectionnés (requis pour calculer).
  const [spellElementChoice, setSpellElementChoice] = useState<Record<number, FixedElement>>({});

  const [weaponQuery, setWeaponQuery] = useState("");
  const [weaponResults, setWeaponResults] = useState<WeaponSummary[]>([]);
  const [weaponSearching, setWeaponSearching] = useState(false);
  const [selectedWeapon, setSelectedWeapon] = useState<WeaponSummary | null>(null);
  const [weaponElementChoice, setWeaponElementChoice] = useState<FixedElement>("terre");

  const [minPA, setMinPA] = useState<string>("");
  const [minPM, setMinPM] = useState<string>("");
  const [minCrit, setMinCrit] = useState<string>("");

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
    setSelectedSpells(new Set());
    getSpells(classId, level)
      .then(setSpells)
      .catch((e) => setError(e.message))
      .finally(() => setSpellsLoading(false));
  }, [classId, level]);

  // Une arme choisie à un niveau donné peut ne plus être équipable si le niveau change.
  useEffect(() => {
    setSelectedWeapon(null);
    setWeaponQuery("");
    setWeaponResults([]);
  }, [level]);

  useEffect(() => {
    const q = weaponQuery.trim();
    if (q.length < 2) {
      setWeaponResults([]);
      return;
    }
    setWeaponSearching(true);
    const timer = setTimeout(() => {
      searchWeapons(q, level)
        .then(setWeaponResults)
        .catch((e) => setError(e.message))
        .finally(() => setWeaponSearching(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [weaponQuery, level]);

  const targetsCount = selectedSpells.size + (selectedWeapon ? 1 : 0);

  const canSubmit = classId !== null && targetsCount > 0 && !loading;

  async function handleSubmit() {
    if (classId === null) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const targets: DamageTarget[] = [
        ...[...selectedSpells].map((spellId) => ({
          type: "spell" as const,
          spellId,
          element: spellElementChoice[spellId],
        })),
        ...(selectedWeapon
          ? [
              {
                type: "weapon" as const,
                weaponId: selectedWeapon.id,
                element: selectedWeapon.elementKey === "meilleur" ? weaponElementChoice : undefined,
              },
            ]
          : []),
      ];
      const res = await postOptimize({
        classId,
        level,
        targets,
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
    return `Vitalité ${Math.round(s.vitalite)} · PV ${Math.round(s.pv)}`;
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
            <span>Arme (facultatif)</span>
            {selectedWeapon ? (
              <div className="selected-weapon">
                <span className="target-name">⚔ {selectedWeapon.name} <small>(niv. {selectedWeapon.level})</small></span>
                {selectedWeapon.elementKey === "meilleur" && (
                  <select
                    className="element-select"
                    value={weaponElementChoice}
                    onChange={(e) => setWeaponElementChoice(e.target.value as FixedElement)}
                    title="Cette arme tape sur le meilleur élément : choisis lequel utiliser pour le calcul"
                  >
                    {PICKABLE_ELEMENTS.map((el) => (
                      <option key={el} value={el}>
                        {ELEMENT_LABELS[el]}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="chip-remove"
                  onClick={() => {
                    setSelectedWeapon(null);
                    setWeaponQuery("");
                  }}
                  title="Retirer cette arme"
                >
                  ✕
                </button>
              </div>
            ) : (
              <div className="weapon-search">
                <input
                  type="text"
                  placeholder="Chercher une arme par nom…"
                  value={weaponQuery}
                  onChange={(e) => setWeaponQuery(e.target.value)}
                />
                {weaponSearching && <p className="hint">Recherche…</p>}
                {weaponResults.length > 0 && (
                  <div className="weapon-results">
                    {weaponResults.map((w) => (
                      <button
                        type="button"
                        className="weapon-result-row"
                        key={w.id}
                        onClick={() => {
                          setSelectedWeapon(w);
                          setWeaponElementChoice("terre");
                          setWeaponQuery("");
                          setWeaponResults([]);
                        }}
                      >
                        {w.elementKey && <span className={`elchip el-${w.elementKey}`}>{ELEMENT_LABELS[w.elementKey]}</span>}{" "}
                        {w.name} <small>(niv. {w.level})</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <p className="hint small">
              L'arme choisie est verrouillée dans le stuff : l'optimiseur cherche le reste de
              l'équipement pour maximiser ses dégâts.
            </p>
          </div>

          <div className="field">
            <span>Sorts</span>
            {spellsLoading && <p className="hint">Chargement des sorts…</p>}
            <div className="spell-list">
              {spells.map((s) => {
                const checked = selectedSpells.has(s.spellId);
                return (
                  <label className="target-row" key={s.spellId}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedSpells((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) {
                            next.add(s.spellId);
                            if (s.elementKey === "meilleur") setSpellElementChoice((p) => ({ ...p, [s.spellId]: "terre" }));
                          } else next.delete(s.spellId);
                          return next;
                        })
                      }
                    />
                    <span className={`elchip el-${s.elementKey}`}>{ELEMENT_LABELS[s.elementKey]}</span>
                    <span className="target-name">
                      {s.name} <small>({s.apCost} PA, portée {s.range})</small>
                    </span>
                    {checked && s.elementKey === "meilleur" && (
                      <select
                        className="element-select"
                        value={spellElementChoice[s.spellId] ?? "terre"}
                        onChange={(e) =>
                          setSpellElementChoice((prev) => ({ ...prev, [s.spellId]: e.target.value as FixedElement }))
                        }
                        title="Ce sort tape sur le meilleur élément : choisis lequel utiliser pour le calcul"
                      >
                        {PICKABLE_ELEMENTS.map((el) => (
                          <option key={el} value={el}>
                            {ELEMENT_LABELS[el]}
                          </option>
                        ))}
                      </select>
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

              <div className="stats-recap">
                <div className="stats-col">
                  <div className="stat-row">
                    <span>PA</span>
                    <b>{result.statsRecap.PA}</b>
                  </div>
                  <div className="stat-row">
                    <span>PM</span>
                    <b>{result.statsRecap.PM}</b>
                  </div>
                  <div className="stat-row">
                    <span>PO</span>
                    <b>{result.statsRecap.PO}</b>
                  </div>
                  <div className="stat-row">
                    <span>Critique</span>
                    <b>{result.statsRecap.critPct.toFixed(0)}%</b>
                  </div>
                  <div className="stat-row">
                    <span>Force</span>
                    <b>{Math.round(result.statsRecap.force)}</b>
                  </div>
                  <div className="stat-row">
                    <span>Intelligence</span>
                    <b>{Math.round(result.statsRecap.intelligence)}</b>
                  </div>
                  <div className="stat-row">
                    <span>Chance</span>
                    <b>{Math.round(result.statsRecap.chance)}</b>
                  </div>
                  <div className="stat-row">
                    <span>Agilité</span>
                    <b>{Math.round(result.statsRecap.agilite)}</b>
                  </div>
                  <div className="stat-row">
                    <span>Puissance</span>
                    <b>{Math.round(result.statsRecap.puissance)}</b>
                  </div>
                </div>
                <div className="stats-col">
                  <div className="stat-row">
                    <span>Dommages (combinés)</span>
                    <b>{Math.round(result.statsRecap.dommagesCombines)}</b>
                  </div>
                  <div className="stat-row">
                    <span>Dommages critiques</span>
                    <b>{Math.round(result.statsRecap.domCritiques)}</b>
                  </div>
                  <div className="stat-row">
                    <span>% Dommages Sorts</span>
                    <b>{result.statsRecap.pctDoSorts}%</b>
                  </div>
                  <div className="stat-row">
                    <span>% Dommages Armes</span>
                    <b>{result.statsRecap.pctDoArmes}%</b>
                  </div>
                  <div className="stat-row muted" title="Dépend de la portée réelle du coup au combat (mêlée = à 1 case) : non simulé, affiché à titre informatif seulement.">
                    <span>% Dommages Mêlée</span>
                    <b>{result.statsRecap.pctDoMelee}%</b>
                  </div>
                  <div className="stat-row muted" title="Dépend de la portée réelle du coup au combat : non simulé, affiché à titre informatif seulement.">
                    <span>% Dommages Distance</span>
                    <b>{result.statsRecap.pctDoDistance}%</b>
                  </div>
                </div>
              </div>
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
                        <b>{Math.round(d.hitDamage)}</b> dégâts ({d.apCost} PA)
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
