#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
# Clear only the dedicated output directory, never the source tree.
find dist -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp index.html app.js style.css dist/
