# AGENTS.md

Shared local verification, lint, and formatting commands for coding agents and contributors working in `codegeist-2026` (SignetGate). See `CLAUDE.md` and `GEMINI.md` for full dual-agent workflow and swarm lock rules.

## Local Lint & Format Commands (Biome)
- Root lint check: `npm run lint`
- Root format check: `npm run format:check`
- Root auto-format: `npm run format`
- Frontend lint check: `npm --prefix frontend run lint`
- Frontend format check: `npm --prefix frontend run format:check`
- Frontend auto-format: `npm --prefix frontend run format`

## Verification Gate & Tests
- Fast gate (pre-commit / Stop hooks — runs secrets, placeholders, Biome lint & format, typecheck, smoke tests): `VERIFY_FAST=1 bash scripts/verify.sh`
- Full gate (CI parity — adds production builds): `bash scripts/verify.sh`
- Harness self-test (required after editing `scripts/` or `.github/workflows/verify.yml`): `bash scripts/test-gate.sh`
- Typecheck & smoke tests: `npm run typecheck` · `npm run test:smoke` · `npm --prefix frontend run typecheck` · `npm --prefix frontend run build`
