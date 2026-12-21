#!/usr/bin/env bash
# Build one release and switch to it atomically; roll back if it does not answer. Runs on the VPS as user godpuja:
#   bash /srv/apps/godpuja/releases/<id>/deploy/remote-deploy.sh <id>
# The release must already be copied to /srv/apps/godpuja/releases/<id> (CI rsyncs it). Secrets: /srv/apps/godpuja/.env
set -euo pipefail
APP=/srv/apps/godpuja
ID="${1:?usage: remote-deploy.sh <release-id>}"
REL="$APP/releases/$ID"
cd "$REL"
ln -sfn "$APP/.env" .env   # Next and the scripts read .env from the project dir

npm ci --no-audit --no-fund
npm run build   # SITE_URL is baked into headers/canonicals at build time

switch() { ln -sfn "$1" "$APP/current.tmp" && mv -T "$APP/current.tmp" "$APP/current"; sudo systemctl restart godpuja; }
PREV=$(readlink -f "$APP/current" || true)
switch "$REL"

for _ in $(seq 1 45); do
  if curl -fs -o /dev/null --max-time 5 http://127.0.0.1:3001/; then
    echo "Deployed $ID"
    # keep the 3 newest releases (current is the newest)
    ls -1dt "$APP"/releases/*/ | tail -n +4 | xargs -r rm -rf
    exit 0
  fi
  sleep 2
done

echo "Health check failed for $ID" >&2
if [ -n "$PREV" ] && [ -d "$PREV" ] && [ "$PREV" != "$REL" ]; then
  switch "$PREV"
  echo "Rolled back to $PREV" >&2
fi
exit 1
