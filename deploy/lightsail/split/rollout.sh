#!/usr/bin/env bash
set -euo pipefail

service=${1:?Specify web or core}
image_ref=${2:?Specify a locally available image}
port=${3:?Specify the candidate loopback port}
caddyfile=${4:?Specify the active Caddyfile}
gateway=${PERIPLUS_GATEWAY_URL:?Set the public gateway origin}
internal_core=${PERIPLUS_INTERNAL_CORE_URL:?Set the private core gateway origin}
caddy_admin=${PERIPLUS_CADDY_ADMIN:?Set the Caddy admin address}
dir=$(dirname "$caddyfile")
upstream="$dir/$service.caddy"

case "$service" in
  web)
    peer=core
    direct_probe=/api/livez
    gateway_probe=/api/web/livez
    status=alive
    runtime_args=(-e "PERIPLUS_APP_URL=$gateway" -e "PERIPLUS_CORE_API_URL=$internal_core")
    ;;
  core)
    peer=web
    direct_probe=/api/health
    gateway_probe=$direct_probe
    status=ready
    core_env=${PERIPLUS_CORE_ENV_FILE:?Set the core runtime env file}
    upload_volume=${PERIPLUS_UPLOAD_VOLUME:?Set the persistent uploads volume}
    runtime_args=(--env-file "$core_env" -v "$upload_volume:/app/uploads")
    ;;
  *) printf 'Unknown service %s\n' "$service" >&2; exit 2 ;;
esac

exec 9>"$dir/rollout.lock"
flock 9

previous=$(cat "$upstream")
# The route comment records the active container, immutable image ID and version.
read -r _ active_address _ active_container _ active_revision <<<"$previous"
read -r _ peer_address _ peer_container _ peer_revision < "$dir/$peer.caddy"
read -r image revision < <(docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$image_ref")
if [[ -z "$revision" || "$revision" == "<no value>" ||
  "$active_address" == "127.0.0.1:$port" || "$peer_address" == "127.0.0.1:$port" ]]; then
  printf 'A labeled image and an unused candidate port are required\n' >&2
  exit 2
fi

reload() {
  caddy reload --config "$caddyfile" --adapter caddyfile --address "$caddy_admin"
}

wait_for_release() {
  local url=$1 expected=$2 expected_status=$3 deadline=$((SECONDS + 60))
  while (( SECONDS < deadline )); do
    if curl --fail --silent --max-time 3 "$url" | jq -e --arg revision "$expected" --arg status "$expected_status" '.version == $revision and .status == $status' >/dev/null; then
      return 0
    fi
    sleep 1
  done
  printf '%s did not report %s at %s\n' "$url" "$expected_status" "$expected" >&2
  return 1
}

write_upstream() {
  local staging
  staging=$(mktemp "$upstream.XXXXXX")
  printf '%s\n' "$1" > "$staging"
  chmod 0644 "$staging"
  mv "$staging" "$upstream"
}

if [[ "$service" == core ]]; then
  docker run --rm --network host --env-file "$core_env" "$image" sh -ec '
    : "${DATABASE_URL_UNPOOLED:?Set the direct database URL for migrations}"
    exec env DATABASE_URL="$DATABASE_URL_UNPOOLED" node node_modules/prisma/build/index.js migrate deploy
  '
fi

candidate=$(docker run -d --network host "${runtime_args[@]}" \
  -e HOSTNAME=127.0.0.1 -e "PORT=$port" "$image")
active_stopped=false
route_changed=false
restore() {
  local failed=$?
  if (( failed == 0 )); then return; fi
  # A failed core may already have accepted a planning turn after cutover.
  docker stop --timeout=-1 "$candidate"
  if $active_stopped; then docker start "$active_container"; fi
  if $route_changed; then
    write_upstream "$previous"
    reload
    wait_for_release "$gateway$gateway_probe" "$active_revision" "$status"
  fi
  docker rm "$candidate"
}
trap restore EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

wait_for_release "http://127.0.0.1:$port$direct_probe" "$revision" "$status"
test "$(docker inspect --format '{{.State.Running}}' "$candidate")" = true
if [[ "$service" == core ]]; then
  # Next stops accepting connections before it waits for pending responses.
  docker stop --timeout=-1 "$active_container"
  active_stopped=true
fi

route_changed=true
write_upstream "reverse_proxy 127.0.0.1:$port # $candidate $image $revision"
reload
if $active_stopped && [[ "$active_container" == "$peer_container" ]]; then
  # First cutover can leave the legacy image serving Web while core switches.
  docker start "$active_container"
  active_stopped=false
  wait_for_release "$gateway/api/web/livez" "$peer_revision" alive
fi
wait_for_release "$gateway$gateway_probe" "$revision" "$status"
trap - EXIT

if [[ "$service" == web && "$active_container" != "$peer_container" ]]; then
  docker stop --timeout=-1 "$active_container"
fi
printf 'Released %s %s (%s) on port %s\n' "$service" "$revision" "$image" "$port"
