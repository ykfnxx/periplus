#!/usr/bin/env bash
set -euo pipefail

fixture="$RUNNER_TEMP/periplus-rollout"
mkdir -p "$fixture/bin"
export ROLLOUT_FIXTURE="$fixture"

docker run -d --name rehearsal-postgres --publish 172.17.0.1:5432:5432 \
  -e POSTGRES_USER=rehearsal -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=rehearsal \
  postgres:17-alpine
docker run -d --name rehearsal-registry --publish 127.0.0.1:15000:5000 registry:2
for attempt in {1..45}; do
  if docker exec rehearsal-postgres pg_isready -h 127.0.0.1 -U rehearsal -d rehearsal >/dev/null &&
    curl -fsS http://127.0.0.1:15000/v2/ >/dev/null; then
    break
  fi
  sleep 1
done

docker tag rehearsal-new 127.0.0.1:15000/periplus-beta:beta-ready
docker push 127.0.0.1:15000/periplus-beta:beta-ready

cp deploy/lightsail/compose.yaml "$fixture/rollout-compose.yaml"
sed -e 's|ghcr.io/ykfnxx/periplus-beta|127.0.0.1:15000/periplus-beta|' \
  -e 's|https://beta.periplus.cc/api/health|http://127.0.0.1:3001/api/health|' \
  deploy/lightsail/rollout.sh > "$fixture/rollout.sh"

cd "$fixture"
cat > web.env <<ENV
DATABASE_URL=postgresql://rehearsal:rehearsal@172.17.0.1:5432/rehearsal?schema=public
DATABASE_URL_UNPOOLED=postgresql://rehearsal:rehearsal@172.17.0.1:5432/rehearsal?schema=public
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
BETTER_AUTH_URL=http://127.0.0.1:3001
PERIPLUS_STORAGE_SCHEME=fs
PERIPLUS_STORAGE_ROOT=/app/uploads
ENV
cat > Caddyfile <<'CADDY'
{
  auto_https off
}
http://127.0.0.1:3001 {
  @rehearsalFailure header X-Rehearsal-Health failed
  respond @rehearsalFailure 503
  import periplus-beta-upstream.caddy
}
CADDY
printf '%s\n' 'reverse_proxy 127.0.0.1:3002' > periplus-beta-upstream.caddy

export PERIPLUS_IMAGE=rehearsal-old PERIPLUS_HOST_PORT=3002
docker compose --project-name periplus --file rollout-compose.yaml run --rm --no-deps web \
  node node_modules/prisma/build/index.js migrate deploy
docker compose --project-name periplus --file rollout-compose.yaml up -d --no-deps web

docker run -d --name rehearsal-caddy --network host --volume "$fixture:$fixture:ro" \
  --entrypoint caddy caddy:2.6.2-alpine run --config "$fixture/Caddyfile" --adapter caddyfile
cat > bin/caddy <<'SH'
#!/usr/bin/env bash
exec docker exec rehearsal-caddy caddy "$@"
SH
cat > bin/systemctl <<'SH'
#!/usr/bin/env bash
set -euo pipefail
test "$*" = 'reload caddy'
caddy reload --config "$ROLLOUT_FIXTURE/Caddyfile" --adapter caddyfile
if [[ -f .inject-first-cutover ]] && grep -q ':4616$' periplus-beta-upstream.caddy; then
  rm .inject-first-cutover
  printf '0\n' > .candidate-probes
fi
SH
cat > bin/curl <<'SH'
#!/usr/bin/env bash
set -euo pipefail
if [[ -f .candidate-probes && ${!#} == 'http://127.0.0.1:3001/api/health' ]]; then
  if [[ $(< .candidate-probes) == 1 ]]; then
    rm .candidate-probes
    exec /usr/bin/curl -H 'X-Rehearsal-Health: failed' "$@"
  fi
  printf '1\n' > .candidate-probes
fi
exec /usr/bin/curl "$@"
SH
chmod +x bin/caddy bin/systemctl bin/curl
export PATH="$fixture/bin:$PATH"
cd "$GITHUB_WORKSPACE"
node scripts/rollout-rehearsal.mjs
