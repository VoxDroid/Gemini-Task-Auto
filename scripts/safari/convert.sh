#!/usr/bin/env bash
set -euo pipefail

# Converts the built Safari MV3 web extension (dist-targets/safari) into a
# macOS Safari Web Extension Xcode project using Apple's official converter.
# Requires macOS with Xcode Command Line Tools installed.

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: Safari Web Extension Xcode conversion requires macOS with Xcode." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOURCE_DIR="${ROOT_DIR}/dist-targets/safari"
OUT_DIR="${ROOT_DIR}/safari-xcode"

if [[ ! -d "${SOURCE_DIR}" ]]; then
  echo "Missing ${SOURCE_DIR}. Run 'npm run build' first." >&2
  exit 1
fi

rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

xcrun safari-web-extension-converter "${SOURCE_DIR}" \
  --project-location "${OUT_DIR}" \
  --app-name "Gemini-Task-Auto" \
  --bundle-identifier "dev.voxdroid.Gemini-Task-Auto" \
  --macos-only \
  --no-open \
  --no-prompt \
  --force

echo "Generated macOS Safari Xcode project in: ${OUT_DIR}/Gemini-Task-Auto"
