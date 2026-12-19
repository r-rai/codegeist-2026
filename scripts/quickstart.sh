#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ -z "${CI:-}" ] && command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1 && [ -d "$ROOT/.githooks" ]; then
  git config core.hooksPath .githooks || true
fi

npm ci
npm --prefix frontend ci
npm run test:smoke
npm --prefix frontend run build

echo "Quickstart checks passed. Run: npm --prefix frontend run dev"
