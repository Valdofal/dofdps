# Déployer DofDPS : front sur Vercel, API sur EC2

## 1. API sur EC2 (ce que tu dois faire toi-même)

Je n'ai pas d'accès à ton compte AWS depuis cet environnement — ces étapes sont à faire depuis
la console AWS / ton terminal.

1. **Créer l'instance** (console EC2) :
   - AMI **Ubuntu 22.04 ou 24.04 LTS**, type `t4g.small` (ou `t4g.micro` si éligible free tier).
   - Security group : ouvrir les ports **22** (SSH, depuis ton IP), **80** (HTTP) et **443** (HTTPS).
   - Récupère l'IP publique (et un nom de domaine pointant dessus si tu en as un — recommandé
     pour le HTTPS, sinon Vercel en HTTPS ne pourra pas appeler une API en HTTP nu).

2. **Récupérer le code sur l'instance.** Deux options :
   - Si le push GitHub a été débloqué entre-temps (accès Claude → `Valdofal/dofdps`, voir plus
     bas) : `REPO_URL=https://github.com/Valdofal/dofdps.git`.
   - Sinon, en attendant : archive-le depuis ta machine (`git clone` local du repo une fois que
     tu y as accès) puis `scp` le dossier vers l'instance, et adapte `REPO_URL` en local path
     (`git clone` peut aussi cloner un chemin local monté sur l'instance).

3. **Lancer le script d'installation** (`server/deploy/setup-ec2.sh`), en SSH sur l'instance :

   ```bash
   REPO_URL=https://github.com/Valdofal/dofdps.git \
   CLIENT_ORIGIN=https://<ton-projet>.vercel.app \
   DOMAIN=api.tondomaine.com \
   sudo -E bash setup-ec2.sh
   ```

   - `CLIENT_ORIGIN` : l'URL Vercel du front une fois déployé (restreint le CORS ; peut être mis
     à jour plus tard en éditant `/etc/dofdps.env` puis `systemctl restart dofdps-api`).
   - `DOMAIN` : optionnel, active HTTPS automatique via Let's Encrypt (nécessite que le domaine
     pointe déjà vers l'IP de l'instance). Sans domaine, l'API reste en HTTP.

   Le script installe Node 22 (requis pour le cache SQLite natif), build le serveur, l'enregistre
   comme service systemd (`dofdps-api`, redémarre tout seul en cas de crash/reboot), et configure
   nginx en reverse proxy.

4. **Vérifier** : `curl http://<ip-ou-domaine>/api/health` doit renvoyer `{"ok":true}`. Logs :
   `journalctl -u dofdps-api -f` sur l'instance.

**Mises à jour futures** : re-exécuter `sudo -E bash setup-ec2.sh` (ou juste `git pull && npm ci
&& npm run build && sudo systemctl restart dofdps-api` depuis `/opt/dofdps/server`).

## 2. Front sur Vercel

1. Sur [vercel.com](https://vercel.com), importe le repo GitHub `Valdofal/dofdps` (nécessite que
   le repo soit poussé — bloqué pour l'instant côté accès GitHub de Claude, voir ci-dessous).
2. Configuration du projet Vercel :
   - **Root Directory** : `client`
   - **Build Command** : `npm run build` (défaut Vite, déjà correct)
   - **Output Directory** : `dist` (défaut)
   - **Variable d'environnement** : `VITE_API_BASE` = `https://api.tondomaine.com` (ou
     `http://<ip-ec2>` si pas de domaine/HTTPS — un front HTTPS Vercel appelant du HTTP se fera
     bloquer par le navigateur, donc un minimum de domaine + certbot est recommandé côté EC2).
3. Déployer. Une fois l'URL Vercel connue, mets-la dans `CLIENT_ORIGIN` côté EC2 (étape 1.3) et
   redémarre le service.

## Débloquer le push GitHub (préalable aux deux étapes ci-dessus)

```
remote: Claude doesn't have GitHub access to Valdofal/dofdps for your organization.
```

Un admin de l'organisation doit installer l'app Claude GitHub :
https://github.com/apps/claude/installations/select_target — ou reconnecter GitHub depuis
claude.ai (Settings → Connectors). Une fois fait, je peux pousser la branche et tu peux importer
le repo dans Vercel.
