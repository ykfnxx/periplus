#!/usr/bin/env bash
set -euo pipefail

source_sha=$(git rev-parse --verify "${1:?Pass the source commit SHA}^{commit}")

# Build from tracked files so private runner configuration stays outside the context.
git archive "$source_sha" | docker build --platform linux/amd64 \
  --build-arg "PERIPLUS_RELEASE_SHA=$source_sha" \
  --build-arg NEXT_PUBLIC_PERIPLUS_APP_URL=https://beta.periplus.cc \
  --build-arg NEXT_PUBLIC_PERIPLUS_MANUAL_RECEIPTS=true \
  -t "periplus:$source_sha" -
