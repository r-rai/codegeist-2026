# AGENTS.md

Shared local setup, lint, format, and verification reference for coding agents and contributors working in `codegeist-2026` (**SignetGate**).

- **Agent installation & repo guide:** [docs/AGENT-SETUP.md](docs/AGENT-SETUP.md)
- **Implementation, configuration & testing guide (with screenshots):** [docs/IMPLEMENTATION-GUIDE.md](docs/IMPLEMENTATION-GUIDE.md)
- **Dual-agent workflows & swarm locks:** [CLAUDE.md](CLAUDE.md) · [GEMINI.md](GEMINI.md) · [docs/HANDOFF.md](docs/HANDOFF.md)

## Prerequisites & 60-Second Local Setup
Requires **Node.js `>= 22`**, **npm `>= 10`**, **Git**, and **Python 3** (zero runtime env vars, zero API keys, zero external egress).

```bash
bash scripts/quickstart.sh          # npm ci (root + frontend), 175 smoke tests, frontend build, sets .githooks
npm run bench -- --check            # Verifies 5/5 seed scenarios (200 runs each)
npm --prefix frontend run dev       # Offline Demo Mode at http://localhost:5173 (Recorded Run)
```

## Local Lint & Format Commands (Biome)
- Root lint check: `npm run lint`
- Root format check: `npm run format:check`
- Root auto-format: `npm run format`
- Frontend lint check: `npm --prefix frontend run lint`
- Frontend format check: `npm --prefix frontend run format:check`
- Frontend auto-format: `npm --prefix frontend run format`

## Verification Gate & Tests
- Fast gate (pre-commit / Stop hooks — secrets, placeholders, Biome lint & format, typecheck, smoke tests): `VERIFY_FAST=1 bash scripts/verify.sh`
- Full gate (CI parity — adds production builds): `bash scripts/verify.sh`
- Pre-submit gate (adds README/DEVPOST placeholder, image, artifact, LICENSE, and `.env.example` checks): `VERIFY_SUBMIT=1 bash scripts/verify.sh`
- Harness self-test (required after editing `scripts/` or `.github/workflows/verify.yml`): `bash scripts/test-gate.sh`
- Typecheck & smoke tests: `npm run typecheck` · `npm run test:smoke` · `npm run test:report` · `npm --prefix frontend run typecheck` · `npm --prefix frontend run build`
- Optional Forge CLI checks: `forge lint` · `npm --prefix frontend run build && forge deploy -e development` · `forge eligibility -e production`

## Key Locks & Rules
- `src/` holds Forge handlers + zero-dep kernel (`src/engine/`, frozen `contracts.ts`) and belongs to **Worker 1** (`frontend/` → **Worker 2**; `seed/`, `tests/`, `scripts/app/`, `docs/assets/`, `README.md` → **Worker 3**).
- Never copy `src/engine/` into `frontend/`; import via `@signet/engine`.
- Never bypass `.githooks/` or read `.env`; never add placeholder demo strings (`foo`, `John Doe`, `TODO: implement`).
- Live verification uses **strict Maker-Checker** (`reporter !== approver`); use a second Jira account to approve tickets in live tests.
