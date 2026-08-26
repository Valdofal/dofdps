#!/usr/bin/env bash
# Script d'installation du backend DofDPS sur une instance EC2/Lightsail Ubuntu 22.04+ fraîche.
# À exécuter EN SSH sur l'instance (pas depuis ta machine), en root ou via sudo.
#
# Usage :
#   REPO_URL=https://github.com/<toi>/dofdps.git \
#   CLIENT_ORIGIN=https://ton-front.vercel.app \
#   DOMAIN=api.tondomaine.com \            # optionnel : active HTTPS via certbot si fourni
#   sudo -E bash setup-ec2.sh
#
# Sans DOMAIN, l'API reste en HTTP sur le port 80 (via nginx) à l'IP publique de l'instance —
# suffisant pour tester, mais un navigateur bloquera un front HTTPS (Vercel) appelant une API HTTP.

set -euo pipefail

REPO_URL="${REPO_URL:?Il faut définir REPO_URL (ex: https://github.com/toi/dofdps.git)}"
CLIENT_ORIGIN="${CLIENT_ORIGIN:-}"
DOMAIN="${DOMAIN:-}"
APP_DIR="/opt/dofdps"

echo "==> Paquets système"
apt-get update -y
apt-get install -y curl git nginx

echo "==> Node.js 22 (requis pour node:sqlite)"
if ! command -v node >/dev/null || [[ "$(node -v)" < "v22" ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "==> Récupération du code"
if [[ -d "$APP_DIR/.git" ]]; then
  git -C "$APP_DIR" pull
else
  git clone "$REPO_URL" "$APP_DIR"
fi

echo "==> Build du serveur"
cd "$APP_DIR/server"
npm ci
npm run build

echo "==> Permissions (le service tourne en www-data, doit pouvoir écrire le cache SQLite)"
mkdir -p "$APP_DIR/server/data"
chown -R www-data:www-data "$APP_DIR"

echo "==> Fichier d'environnement (/etc/dofdps.env)"
{
  echo "PORT=4000"
  [[ -n "$CLIENT_ORIGIN" ]] && echo "CLIENT_ORIGIN=$CLIENT_ORIGIN"
} > /etc/dofdps.env

echo "==> Service systemd"
cp "$APP_DIR/server/deploy/dofdps-api.service" /etc/systemd/system/dofdps-api.service
systemctl daemon-reload
systemctl enable --now dofdps-api
systemctl restart dofdps-api

echo "==> nginx (reverse proxy :80 -> :4000)"
SERVER_NAME="${DOMAIN:-_}"
sed "s/__SERVER_NAME__/$SERVER_NAME/" "$APP_DIR/server/deploy/nginx-dofdps.conf" > /etc/nginx/sites-available/dofdps
ln -sf /etc/nginx/sites-available/dofdps /etc/nginx/sites-enabled/dofdps
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

if [[ -n "$DOMAIN" ]]; then
  echo "==> HTTPS via certbot pour $DOMAIN"
  apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" || \
    echo "certbot a échoué (DNS pas encore propagé ?) — relance plus tard : certbot --nginx -d $DOMAIN"
fi

echo "==> OK. Test :"
echo "   curl http://localhost:4000/api/health"
[[ -n "$DOMAIN" ]] && echo "   curl https://$DOMAIN/api/health"
echo "Logs : journalctl -u dofdps-api -f"
