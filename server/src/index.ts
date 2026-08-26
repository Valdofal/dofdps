import "./proxy.js";
import cors from "cors";
import express from "express";
import { elementById } from "./constants.js";
import { buildStatsRecap, damageLinesOf } from "./damage.js";
import { buildDofusBookUrl } from "./dofusbook.js";
import { getBreeds, getSpellAtLevel, searchWeapons } from "./dofusdb.js";
import { optimize } from "./optimizer.js";
import type { OptimizeRequest } from "./types.js";

const app = express();
// CLIENT_ORIGIN restreint le CORS au domaine du front en prod (ex: https://dofdps.vercel.app).
// Non défini => tout accepté (pratique en dev local).
const clientOrigin = process.env.CLIENT_ORIGIN;
app.use(cors(clientOrigin ? { origin: clientOrigin.split(",").map((o) => o.trim()) } : undefined));
app.use(express.json());

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.get("/api/classes", async (_req, res) => {
  try {
    const breeds = await getBreeds();
    res.json(breeds.map((b) => ({ id: b.id, name: b.name })));
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "DofusDB indisponible" });
  }
});

app.get("/api/classes/:id/spells", async (req, res) => {
  try {
    const level = Number(req.query.level ?? 200);
    const breeds = await getBreeds();
    const breed = breeds.find((b) => b.id === Number(req.params.id));
    if (!breed) return res.status(404).json({ error: "Classe inconnue" });

    const spells = await Promise.all(breed.spellIds.map((id) => getSpellAtLevel(id, level)));
    const damageSpells = spells
      .filter((s): s is NonNullable<typeof s> => !!s)
      .map((s) => ({ s, line: damageLinesOf(s.effects)[0] }))
      .filter((x): x is { s: NonNullable<(typeof spells)[number]>; line: NonNullable<typeof x.line> } => !!x.line)
      .map(({ s, line }) => ({
        spellId: s.spellId,
        name: s.spellName,
        apCost: s.apCost,
        // "meilleur" = dégâts du meilleur élément (Force/Int/Chance/Agi) : le front doit demander
        // à l'utilisateur quel élément utiliser pour le calcul, impossible à déduire seul.
        elementKey: line.elementId === -1 ? "meilleur" : elementById(line.elementId).key,
        range: s.range,
      }));
    // dédoublonne par spellId (un sort peut apparaître via plusieurs grades déjà résolus identiques)
    const uniq = new Map(damageSpells.map((s) => [s.spellId, s]));
    res.json([...uniq.values()].sort((a, b) => a.name.localeCompare(b.name)));
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "DofusDB indisponible" });
  }
});

app.get("/api/weapons", async (req, res) => {
  try {
    const q = String(req.query.q ?? "");
    const level = Number(req.query.level ?? 200);
    if (q.trim().length < 2) return res.json([]);
    const weapons = await searchWeapons(q, level);
    res.json(
      weapons.map((w) => {
        const line = damageLinesOf(w.effects)[0];
        return {
          id: w.id,
          name: w.name,
          level: w.level,
          img: w.img,
          elementKey: !line ? null : line.elementId === -1 ? "meilleur" : elementById(line.elementId).key,
        };
      }),
    );
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "DofusDB indisponible" });
  }
});

app.post("/api/optimize", async (req, res) => {
  try {
    const body = req.body as OptimizeRequest;
    if (!body.classId || !body.level || !body.targets?.length) {
      return res.status(400).json({ error: "classId, level et au moins une cible (targets) sont requis" });
    }
    const result = await optimize(body.classId, body.level, body.targets, body.constraints ?? {});

    const slots = Object.fromEntries(
      Object.entries(result.build).map(([slot, item]) => [
        slot,
        item ? { id: item.id, name: item.name, level: item.level, img: item.img } : null,
      ]),
    );

    res.json({
      slots,
      sheet: result.detail.sheet,
      statsRecap: buildStatsRecap(result.detail.totals, result.detail.sheet),
      score: result.detail.score,
      dptByTarget: result.detail.dptByTarget,
      activeSets: result.detail.activeSets,
      violations: result.detail.violations,
      dofusbookUrl: buildDofusBookUrl(result.build, body.level),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Échec de l'optimisation", detail: (err as Error).message });
  }
});

const PORT = Number(process.env.PORT ?? 4000);
app.listen(PORT, () => console.log(`dofdps server listening on :${PORT}`));
