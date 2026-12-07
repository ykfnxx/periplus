#!/usr/bin/env bash
# Set AGENT_GEO_DATA_DIR, run this script, then import-photon.sh before starting Compose.
set -euo pipefail
: "${AGENT_GEO_DATA_DIR:?Set the absolute geo data directory}"
downloads="$AGENT_GEO_DATA_DIR/downloads"
roads="$AGENT_GEO_DATA_DIR/valhalla"
mkdir -p "$downloads" "$roads" "$AGENT_GEO_DATA_DIR/photon"
fetch() {
  if [[ ! -s "$2" ]]; then
    curl --fail --location --show-error --output "$2.part" "$1"
    mv "$2.part" "$2"
  fi
}
jar=photon-1.3.0.jar
fetch "https://github.com/komoot/photon/releases/download/1.3.0/$jar" "$downloads/$jar"
(cd "$downloads" && echo 'a89707c0045e4807b2a1180e132e68e108d998709f48b6c94b98a6e281f571a5  photon-1.3.0.jar' | sha256sum -c -)
for country in china japan singapore; do
  dump="photon-dump-$country-1.0-latest.jsonl.zst"
  fetch "https://download1.graphhopper.com/public/asia/$country/$dump" "$downloads/$dump"
done
fetch "https://raw.githubusercontent.com/OpenStreetMapSpeeds/schema/c9c6872d5ec656f5d290944b44eb1a103ed539fa/default_speeds.json" "$roads/default_speeds.json"
for city in Beijing Tokyo Singapore Paris Lyon; do
  fetch "https://download.bbbike.org/osm/bbbike/$city/$city.osm.pbf" "$roads/${city,,}.osm.pbf"
done
for region in china/shanghai china/zhejiang japan/kansai; do
  fetch "https://download.geofabrik.de/asia/$region-latest.osm.pbf" "$roads/${region##*/}.osm.pbf"
done
