
#!/usr/bin/env bash
# Package the AWS Lambda monitoring worker for deployment.
#
# Run from the project root:
# bash cloud/aws/scripts/package-lambda.sh

set -euo pipefail

# Resolve the project root regardless of the caller's directory.
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"

SOURCE="$PROJECT_ROOT/cloud/aws/lambda/index.mjs"
DIST="$PROJECT_ROOT/cloud/aws/lambda/dist"
OUTPUT="$PROJECT_ROOT/uptime-lambda.zip"

cd "$PROJECT_ROOT"

if [[ ! -f "$SOURCE" ]]; then
  echo "ERROR: Lambda source file not found: $SOURCE" >&2
  exit 1
fi

if [[ ! -x node_modules/.bin/esbuild ]]; then
  echo "ERROR: esbuild is not installed." >&2
  echo "Install it before packaging: npm install -D esbuild@^0.25" >&2
  exit 1
fi

mkdir -p "$DIST"

# Bundle application dependencies into one deployable Lambda file.
./node_modules/.bin/esbuild "$SOURCE" \
  --bundle \
  --platform=node \
  --target=node22 \
  --format=esm \
  --outfile="$DIST/index.mjs"

# Create the Lambda deployment artifact at the project root.
rm -f "$OUTPUT"
(
  cd "$DIST"
  zip -q -j "$OUTPUT" index.mjs
)

echo "Lambda ZIP created: $OUTPUT"
echo "Lambda handler: index.handler"
