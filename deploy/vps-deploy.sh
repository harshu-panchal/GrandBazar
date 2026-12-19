#!/usr/bin/env bash
# One-shot, re-runnable VPS deploy for GrandBazar (backend in Docker, SPA + TLS via host Nginx).
# Usage (as root, from the cloned repo):  CERTBOT_EMAIL=you@example.com bash deploy/vps-deploy.sh
# Pulls the latest code first; SKIP_PULL=1 deploys the current checkout as-is.
set -euo pipefail

DOMAIN="${DOMAIN:-zinto.in}"
REPO_DIR="${REPO_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
BACKEND="$REPO_DIR/backend"
FRONTEND="$REPO_DIR/frontend"
WEB_ROOT="/var/www/grandbazar"
ACME_ROOT="/var/www/letsencrypt"
NGINX_SITE="/etc/nginx/sites-enabled/grandbazar.conf"
CERT_DIR="/etc/letsencrypt/live/$DOMAIN"

step() { printf '\n==> %s\n' "$*"; }
die()  { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root"
command -v docker >/dev/null || die "docker is not installed (curl -fsSL https://get.docker.com | sh)"

if [ -z "${SKIP_PULL:-}" ]; then
  step "Pulling latest code"
  before="$(git -C "$REPO_DIR" rev-parse HEAD)"
  git -C "$REPO_DIR" pull --ff-only || die "git pull failed (local changes or diverged branch in $REPO_DIR?)"
  # The pull may have updated this script: restart once so the new version is what runs.
  [ "$(git -C "$REPO_DIR" rev-parse HEAD)" = "$before" ] || exec env SKIP_PULL=1 bash "$0" "$@"
fi

step "Checking env files"
ENV_FILE="$BACKEND/.env.production"
[ -f "$ENV_FILE" ] || die "$ENV_FILE is missing"
missing=""
for key in NODE_ENV MONGO_URI REDIS_PASSWORD JWT_SECRET MEDIA_SIGNING_SECRET BACKEND_PUBLIC_URL FRONTEND_URL; do
  grep -Eq "^${key}=.+" "$ENV_FILE" || missing="$missing $key"
done
[ -z "$missing" ] || die "set these in $ENV_FILE:$missing"
grep -Eq "^NODE_ENV=production$" "$ENV_FILE" || die "NODE_ENV must be production in $ENV_FILE"
grep -Eq "^REDIS_DISABLED=(true|1)" "$ENV_FILE" && die "remove REDIS_DISABLED from $ENV_FILE"
[ -f "$FRONTEND/.env.production" ] && grep -Eq "^VITE_API_URL=.+" "$FRONTEND/.env.production" \
  || die "set VITE_API_URL=https://$DOMAIN/api in $FRONTEND/.env.production"
chmod 600 "$ENV_FILE"

step "Preparing media directories"
mkdir -p /srv/grandbazar/uploads /srv/grandbazar/uploads_private "$WEB_ROOT" "$ACME_ROOT"
chown -R 1001:1001 /srv/grandbazar   # uid of the container's nodejs user
chmod 755 /srv/grandbazar /srv/grandbazar/uploads

step "Building and starting backend containers"
cd "$BACKEND"
dc() { docker compose -f docker-compose.prod.yml --env-file .env.production "$@"; }
dc config -q
dc up -d --build
printf 'Waiting for API readiness'
for _ in $(seq 1 60); do
  if curl -fs http://127.0.0.1:7000/health/ready >/dev/null; then echo " ready"; break; fi
  printf '.'; sleep 3
done
curl -fs http://127.0.0.1:7000/health/ready >/dev/null || { dc logs --tail 80 api; die "API did not become ready"; }

step "Building frontend"
cd "$FRONTEND"
docker run --rm -v "$FRONTEND":/app -w /app node:22-alpine sh -c "npm ci && npm run build"
# Assets first and no --delete: open tabs still need the previous build's hashed chunks.
rsync -a dist/assets/ "$WEB_ROOT/assets/"
rsync -a dist/ "$WEB_ROOT/"

step "Writing Nginx snippets"
mkdir -p /etc/nginx/snippets
cat > /etc/nginx/snippets/gb-proxy.conf <<'EOF'
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
EOF
cat > /etc/nginx/snippets/gb-security.conf <<'EOF'
add_header X-Content-Type-Options nosniff always;
add_header Referrer-Policy strict-origin-when-cross-origin always;
add_header Permissions-Policy "geolocation=(self)" always;
EOF

HTTP_BLOCK='server {
  listen 80; listen [::]:80;
  server_name __DOMAIN__ www.__DOMAIN__;
  location /.well-known/acme-challenge/ { root __ACME__; }
  location / { return 301 https://__DOMAIN__$request_uri; }
}'

render() { sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__ACME__#$ACME_ROOT#g" -e "s#__WEB__#$WEB_ROOT#g"; }

if [ ! -f "$CERT_DIR/fullchain.pem" ]; then
  step "Obtaining TLS certificate"
  [ -n "${CERTBOT_EMAIL:-}" ] || die "no certificate yet: re-run with CERTBOT_EMAIL=you@example.com"
  command -v certbot >/dev/null || apt-get install -y certbot
  printf '%s\n' "$HTTP_BLOCK" | render > "$NGINX_SITE"
  nginx -t && systemctl reload nginx
  certbot certonly --webroot -w "$ACME_ROOT" -d "$DOMAIN" -d "www.$DOMAIN" \
    --non-interactive --agree-tos -m "$CERTBOT_EMAIL" --deploy-hook "systemctl reload nginx"
fi

step "Writing full Nginx site"
{
printf '%s\n' "$HTTP_BLOCK"
cat <<'EOF'

upstream gb_api { server 127.0.0.1:7000; keepalive 32; }

map $http_user_agent $gb_is_bot {
  default 0;
  ~*(googlebot|bingbot|yandexbot|duckduckbot|baiduspider|facebookexternalhit|twitterbot|linkedinbot|slackbot|whatsapp|telegrambot|oai-searchbot|chatgpt-user|claudebot|perplexitybot) 1;
}
map $uri $gb_is_file { default 0; ~*\.[a-z0-9]+$ 1; }
map "$gb_is_bot$gb_is_file" $gb_seo_render { default 0; "10" 1; }
map $http_upgrade $gb_conn_upgrade { default upgrade; '' close; }

server {
  listen 443 ssl; listen [::]:443 ssl; http2 on;
  server_name www.__DOMAIN__;
  ssl_certificate     /etc/letsencrypt/live/__DOMAIN__/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/__DOMAIN__/privkey.pem;
  return 301 https://__DOMAIN__$request_uri;
}

server {
  listen 443 ssl; listen [::]:443 ssl; http2 on;
  server_name __DOMAIN__;
  ssl_certificate     /etc/letsencrypt/live/__DOMAIN__/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/__DOMAIN__/privkey.pem;

  root __WEB__;
  include /etc/nginx/snippets/gb-security.conf;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

  location /api/ {
    client_max_body_size 25m;
    include /etc/nginx/snippets/gb-proxy.conf;
    proxy_set_header Connection "";
    proxy_pass http://gb_api;
  }

  location /socket.io/ {
    include /etc/nginx/snippets/gb-proxy.conf;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $gb_conn_upgrade;
    proxy_read_timeout 3600s;
    proxy_pass http://gb_api;
  }

  location ~ ^/(robots\.txt|sitemap\.xml|sitemaps/|health/ready) {
    include /etc/nginx/snippets/gb-proxy.conf;
    proxy_pass http://gb_api;
  }

  location /uploads/ {
    alias /srv/grandbazar/uploads/;
    try_files $uri =404;
    add_header Cache-Control "public, max-age=2592000, immutable";
    add_header Cross-Origin-Resource-Policy cross-origin;
    include /etc/nginx/snippets/gb-security.conf;
  }

  location /assets/ {
    try_files $uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
    include /etc/nginx/snippets/gb-security.conf;
  }

  location ~ ^/(index\.html|firebase-messaging-sw\.js)$ {
    add_header Cache-Control "no-cache";
    include /etc/nginx/snippets/gb-security.conf;
  }

  location / {
    error_page 418 = @gb_seo;
    if ($gb_seo_render) { return 418; }
    try_files $uri $uri/ /index.html;
  }

  location @gb_seo {
    include /etc/nginx/snippets/gb-proxy.conf;
    proxy_pass http://gb_api;
  }
}
EOF
} | render > "$NGINX_SITE.new"
mv "$NGINX_SITE.new" "$NGINX_SITE"
nginx -t && systemctl reload nginx

step "Closing unused CloudPanel services"
systemctl disable --now varnish 2>/dev/null || true
if ufw status 2>/dev/null | grep -q "Status: active"; then ufw deny 8443 >/dev/null; echo "ufw: 8443 blocked"
else echo "ufw inactive: block port 8443 in your VPS provider's firewall"; fi

step "Verifying"
check() { printf '%-34s %s\n' "$1" "$2"; }
check "https://$DOMAIN/"            "$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/")"
check "https://www.$DOMAIN/ -> apex" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.$DOMAIN/")"
check "/health/ready"               "$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/health/ready")"
check "/api/ (404 JSON is fine)"    "$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/api/")"
check "Googlebot gets HTML title"   "$(curl -s -A Googlebot "https://$DOMAIN/" | grep -c '<title>' || true)"
cd "$BACKEND" && dc ps
echo; echo "Done. Next: Razorpay webhooks, Firebase authorized domain, first admin bootstrap (see guide)."
