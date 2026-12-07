#!/usr/bin/env bash
# Run from the isolated development directory after fetching the three 1.0 dumps and jar.
set -euo pipefail
: "${AGENT_GEO_DATA_DIR:?Set the absolute geo data directory}"
: "${AGENT_DEV_DB_PASSWORD:?Set the isolated Compose database password}"
compose_file="$(cd "$(dirname "$0")/.." && pwd)/agent-dev-geo.compose.yml"
if [[ -n "$(ls -A "$AGENT_GEO_DATA_DIR/photon")" ]]; then
  echo 'Choose an empty Photon data directory for the import.' >&2
  exit 1
fi
for country in china japan singapore; do
  test -s "$AGENT_GEO_DATA_DIR/downloads/photon-dump-$country-1.0-latest.jsonl.zst"
done
# Each country file has one dump header; subsequent files contribute records only.
{
  zstd -dc "$AGENT_GEO_DATA_DIR/downloads/photon-dump-china-1.0-latest.jsonl.zst"
  for country in japan singapore; do
    zstd -dc "$AGENT_GEO_DATA_DIR/downloads/photon-dump-$country-1.0-latest.jsonl.zst" | tail -n +2
  done
} | docker compose -f "$compose_file" run --rm -T --no-deps photon import -j 4 -languages en,zh,ja,fr -import-file -
