#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

npm ci
npm --prefix frontend ci
npm run test:smoke
npm --prefix frontend run build

echo "Quickstart checks passed. Run: npm --prefix frontend run dev"
