#!/usr/bin/env bash
# Bundle the Lambda handler with pinned project dependencies for deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! test -d node_modules; then
  echo "Run npm install before packaging Lambda" >&2
  exit 1
fi
npx esbuild lambda/index.mjs --bundle --platform=node --target=node22 --format=esm --outfile=lambda/dist/index.mjs
(cd lambda/dist && zip -q -j ../../uptime-lambda.zip index.mjs)
echo "Lambda ZIP created: uptime-lambda.zip"
echo "Lambda handler setting: index.handler"
