#!/usr/bin/env bash
set -euo pipefail

caddyfile=${1:?Specify the Caddyfile used by the caddy service}
upstream_file="$(dirname "$caddyfile")/periplus-beta-upstream.caddy"
registry=ghcr.io/ykfnxx/periplus-beta
release_tag="$registry:beta-ready"
public_health=https://beta.periplus.cc/api/health
public_livez=https://beta.periplus.cc/api/livez
failed_release=.failed-beta-release

exec 9> .beta-rollout.lock
flock 9

read -r directive upstream < "$upstream_file"
case "$directive $upstream" in
  'reverse_proxy 127.0.0.1:3002')
    active_project=periplus
    active_port=3002
    candidate_project=periplus-next
    candidate_port=4616
    ;;
  'reverse_proxy 127.0.0.1:4616')
    active_project=periplus-next
    active_port=4616
    candidate_project=periplus
    candidate_port=3002
    ;;
  *) printf 'Unrecognized upstream in %s\n' "$upstream_file" >&2; exit 1 ;;
esac

live_version() {
  curl --fail --silent --max-time 5 "$1" | jq -er 'select(.status == "alive") | .version | strings'
}

ready_version() {
  curl --fail --silent --max-time 5 "$1" | jq -er 'select(.status == "ready") | .version | strings'
}

wait_for_version() {
  local deadline=$((SECONDS + 90))
  while (( SECONDS < deadline )); do
    if [[ $(ready_version "$1") == "$2" ]]; then
      return 0
    fi
    sleep 3
  done
  printf '%s did not become ready at %s\n' "$1" "$2" >&2
  return 1
}

switch_upstream() {
  local staging_file
  staging_file=$(mktemp "${upstream_file}.XXXXXX") || return
  printf 'reverse_proxy 127.0.0.1:%s\n' "$1" > "$staging_file" &&
    chmod 0644 "$staging_file" &&
    mv "$staging_file" "$upstream_file" &&
    caddy validate --config "$caddyfile" --adapter caddyfile &&
    systemctl reload caddy
}

compose() {
  local project=$1 port=$2
  shift 2
  PERIPLUS_IMAGE="$image" PERIPLUS_HOST_PORT="$port" \
    docker compose --project-name "$project" --file rollout-compose.yaml "$@"
}

active_version=$(live_version "http://127.0.0.1:$active_port/api/livez")
if [[ $(live_version "$public_livez") != "$active_version" ]]; then
  printf 'Public beta does not match the configured upstream on port %s\n' "$active_port" >&2
  exit 1
fi

docker pull --quiet "$release_tag" >/dev/null
image=$(docker image inspect --format '{{json .RepoDigests}}' "$release_tag" | \
  jq -er --arg prefix "$registry@" 'map(select(startswith($prefix)))[0]')
revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")
if [[ ! $revision =~ ^[0-9a-f]{40}$ ]]; then
  printf 'Missing or invalid commit label on %s\n' "$image" >&2
  exit 1
fi
if [[ $revision == "$active_version" ]] || [[ -f $failed_release && $(< "$failed_release") == "$image" ]]; then
  exit 0
fi

start_attempted=false
switch_attempted=false
restore_after_failure() {
  local status=$?
  if (( status == 0 )); then
    return
  fi
  if $switch_attempted; then
    if ! switch_upstream "$active_port" || ! wait_for_version "$public_health" "$active_version"; then
      printf 'Unable to confirm a return to port %s. Both containers were left running.\n' "$active_port" >&2
      return
    fi
    printf 'Restored the previous version %s on port %s\n' "$active_version" "$active_port" >&2
  fi
  printf '%s\n' "$image" > "$failed_release"
  if $start_attempted; then
    compose "$candidate_project" "$candidate_port" rm -f -s web
  fi
  docker image prune -f >/dev/null || true
}
trap restore_after_failure EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

# The previous app must remain compatible with the new schema during rollout and rollback.
compose "$candidate_project" "$candidate_port" run --rm --no-deps web sh -ec '
  : "${DATABASE_URL_UNPOOLED:?Set the direct database URL for migrations}"
  exec env DATABASE_URL="$DATABASE_URL_UNPOOLED" node node_modules/prisma/build/index.js migrate deploy
'
start_attempted=true
compose "$candidate_project" "$candidate_port" up -d --no-deps web
wait_for_version "http://127.0.0.1:$candidate_port/api/health" "$revision"

switch_attempted=true
switch_upstream "$candidate_port"
wait_for_version "$public_health" "$revision"
sleep 10
if [[ $(ready_version "$public_health") != "$revision" ]]; then
  printf 'Public beta failed its second readiness check at %s\n' "$revision" >&2
  exit 1
fi

trap - EXIT
compose "$active_project" "$active_port" stop --timeout 30 web
rm -f "$failed_release"
# Keep the stopped previous container's image for instant rollback, and prune older dangling releases.
docker image prune -f >/dev/null || true
printf 'Deployed %s (%s) to port %s\n' "$revision" "$image" "$candidate_port"
