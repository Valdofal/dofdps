# DofDPS — optimiseur de stuff Dofus par dégâts

Génère le meilleur stuff Dofus (armure + arme) pour **maximiser les dégâts sur les sorts et/ou
l'arme que tu choisis** — pas selon des stats génériques comme les outils habituels. Données
d'objets/sorts en direct depuis [DofusDB](https://dofusdb.fr) (mises en cache localement en
SQLite). Une fois le stuff trouvé, un lien **"Ouvrir dans DofusBook"** permet de le visualiser/
l'éditer sans avoir à réimplémenter tout DofusBook.

## Démarrer

```bash
cd server && npm install && npm run dev   # API sur :4000, cache SQLite dans server/data/
cd client && npm install && npm run dev   # UI sur :5173 (proxy /api -> :4000)
```

Déploiement en prod (front Vercel + API EC2) : voir [DEPLOY.md](./DEPLOY.md).

Le premier appel pour un niveau donné va chercher les objets sur DofusDB (quelques secondes) ;
les appels suivants tapent uniquement dans le cache SQLite local (`server/data/cache.sqlite`).

## Comment ça marche

- **`server/src/dofusdb.ts` + `db.ts`** : client DofusDB (API FeathersJS, pagination `$limit=50`)
  avec cache SQLite (`node:sqlite`, natif Node ≥ 22, pas de dépendance native à compiler). Une
  "ligne de flottaison" de niveau évite de re-télécharger les objets déjà en cache.
- **`server/src/damage.ts`** : formule de dégâts (vérifiée sur deux sources indépendantes +
  recoupée sur de vrais sorts de l'API) :

  ```
  DégâtsNormaux    = BaseDégâts     × (1 + (Stat_élément + Puissance)/100) + DommagesFixes
  DégâtsCritiques  = BaseDégâtsCrit × (1 + (Stat_élément + Puissance)/100) + DommagesFixes + DommagesCritiques
  DégâtsParCoup    = (1 - %crit) × DégâtsNormaux + %crit × DégâtsCritiques
  DégâtsParTour    = DégâtsParCoup × (PA disponibles / coût PA du sort)
  ```

  Terre & Neutre → Force, Feu → Intelligence, Eau → Chance, Air → Agilité. Les deux métriques
  (par coup / par tour) sont renvoyées ; l'objectif par défaut de l'optimiseur est "par coup".
- **`server/src/criterions.ts`** : évaluateur des conditions de port (`criterions`, ex.
  `CS>89&CI>89`), pour ne jamais proposer un objet inéquipable.
- **`server/src/optimizer.ts`** : algorithme heuristique — pools par emplacement (élagués par
  pré-score), plusieurs départs (glouton + meilleures armes forcées), recherche locale
  (hill-climbing par emplacement) jusqu'à convergence, puis une passe **2-opt** (couples
  d'emplacements) pour sortir des optimums locaux évidents. Contraintes utilisateur (PA/PM/%crit
  minimum) appliquées en pénalité graduée pour garder un gradient exploitable.
- **`server/src/dofusbook.ts` + `msgpack.ts`** : export vers DofusBook. Le format du lien de
  partage (`?stuff=...`) a été **reverse-engineered** à partir d'un lien réel généré par
  dofus-stuffer : c'est du MessagePack (map `{2: niveau, 5: [16 ids d'objets]}`) encodé en
  base64. Vérifié **octet pour octet** contre l'exemple fourni. ⚠️ Les 6 emplacements
  Dofus/Trophée/Prysmaradite ne sont pas distingués par sous-type dans notre pool ; si DofusBook
  attend un sous-type précis à une position donnée, un ajustement manuel peut être nécessaire.

## Limites connues

- Un seul sort/arme "représentatif" par cible (pas de rotation multi-sorts par tour).
- Pas de forgemagie/exo, pas de montures (`/mounts`, endpoint séparé — non intégré).
- Anneaux dupliqués autorisés (approximation : les objets "uniques" ne sont pas détectés).
- La passe 2-opt est bornée (top 12 candidats par emplacement) pour rester rapide (~20-30 s) ;
  ce n'est pas une preuve d'optimalité globale, juste un renforcement de la recherche locale.
