# Déployer DofDPS : front sur Vercel, API sur EC2

## 1. API sur EC2 (ce que tu dois faire toi-même)

Je n'ai pas d'accès à ton compte AWS depuis cet environnement — ces étapes sont à faire depuis
la console AWS / ton terminal.

1. **Créer l'instance** — pas besoin d'installer/configurer AWS CLI en local : ouvre
   **AWS CloudShell** (icône terminal en haut à droite de la console AWS, déjà authentifié avec
   ton compte), colle le contenu de [`server/deploy/create-ec2-cloudshell.sh`](./server/deploy/create-ec2-cloudshell.sh)
   et exécute-le. Il crée une paire de clés SSH, un security group (22/80/443) et une instance
   `t3.micro` Ubuntu 22.04, puis affiche l'IP publique et la commande SSH.
   - Pense à télécharger le fichier `dofdps-key.pem` depuis CloudShell (menu *Actions > Download
     file*) avant de fermer la session — c'est la seule fois où AWS le donne.
   - Si tu préfères le faire à la main dans la console EC2 plutôt qu'en script : même AMI
     (Ubuntu 22.04/24.04 LTS), ports 22/80/443 ouverts sur le security group.
   - Un nom de domaine pointant vers l'IP publique est recommandé pour le HTTPS (sinon Vercel en
     HTTPS ne pourra pas appeler une API en HTTP nu).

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
