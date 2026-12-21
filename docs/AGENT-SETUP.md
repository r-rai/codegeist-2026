# SignetGate — Agent Installation & Repository Setup Guide

This guide gives coding agents and contributors everything needed to clone, configure, build, verify, and test **SignetGate** locally without Atlassian credentials—plus the optional Forge CLI workflow for cloud deployment.

For product configuration, Atlassian module behavior, and screenshot-backed testing walkthroughs, see [docs/IMPLEMENTATION-GUIDE.md](IMPLEMENTATION-GUIDE.md). For dual-agent workflow and write locks, see [CLAUDE.md](../CLAUDE.md) and [GEMINI.md](../GEMINI.md).

---

## 1. Prerequisites

| Tool | Required Version | Purpose |
| :--- | :--- | :--- |
| **Node.js** | `>= 22` (matches `manifest.yml` `nodejs22.x`) | Forge runtime parity, kernel, Vitest, Vite, Biome |
| **npm** | `>= 10` | Separate lockfiles at root and `frontend/` |
| **Git** | Any modern version | Repo checkout and `.githooks/` activation |
| **Python 3** | `>= 3.10` | `scripts/guard-check.py` and `VERIFY_SUBMIT=1` checks |
| **Atlassian Forge CLI (`@forge/cli`)** | Optional (only for cloud deploy/lint) | `forge lint`, `forge deploy`, `forge install`, `forge tunnel` |
| **Ruff** | Optional (only for full `test-gate.sh` Python cases) | `scripts/test-gate.sh` skips Python-with-ruff pass cases automatically when absent |

---

## 2. 60-Second Local Setup (Zero Credentials)

SignetGate has **zero runtime environment variables**, **zero external network egress** (`permissions.external.fetch` is omitted from `manifest.yml`), and **\$0.00 product LLM spend**. You do not need a `.env` file or API keys to run tests, benchmarks, builds, or Demo Mode.

```bash
# 1. Clone the repository
git clone https://github.com/r-rai/codegeist-2026.git
cd codegeist-2026

# 2. Install root + frontend dependencies, run 175 smoke tests, and build frontend/dist
#    (Also configures git config core.hooksPath .githooks outside CI)
bash scripts/quickstart.sh

# 3. Verify deterministic benchmark parity (5/5 seed scenarios, 200 runs each)
npm run bench -- --check

# 4. Launch offline Demo Mode on http://localhost:5173
npm --prefix frontend run dev
```

If an agent runs in a headless environment or needs a bound loopback port for automated browser QA:

```bash
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

### Environment Variables (`.env.example`)
- Runtime Forge app: **none** (reads zero env vars).
- Optional CI / headless Forge deploys only: `FORGE_EMAIL` and `FORGE_API_TOKEN` (never commit `.env`; locally prefer `forge login`).
- Interactive timeout budget (`10s`) is a code constant (`HYDRATE_DEADLINE_MS` in `src/adapter/hydrate.ts`), not an env var.

---

## 3. Repository Map & Architectural Invariants

```text
.
├── manifest.yml                    # Forge modules, Rovo agent/skill/actions, scopes (no external egress)
├── package.json                    # Root npm package: Forge deps, kernel, Vitest, Biome, tsx
├── biome.json                      # Shared Biome lint/format config (double quotes, 2 spaces, width 100)
├── tsconfig.json                   # Root TypeScript config
├── src/                            # Worker 1 (event override: Forge handlers live here)
│   ├── engine/
│   │   ├── contracts.ts            # FROZEN SPEC §4 contract types (do not modify without review)
│   │   └── index.ts                # Zero-dep Web Crypto kernel: verify(), Adapton, NetPlumber, DIFC, Honeywords
│   ├── adapter/
│   │   ├── parse.ts                # Pure ADF parser, Maker-Checker, TOCTOU changelog, currency/locale guards
│   │   └── hydrate.ts              # Forge asUser() REST I/O, 10s deadline, PolicyCache, lazy history fetch
│   ├── index.ts                    # Resolvers, contextStatusHandler, workflowValidatorHandler
│   ├── rovo.ts                     # 4 Rovo actions (verify-approval, simulate-what-if, audit-policy-impact, post-audit-stamp)
│   ├── service.ts                  # Shared verifyLiveOrRecorded, postAuditComment, auditPolicyBlastRadius
│   ├── store.ts                    # Forge KVS index + audit receipts (audit-receipt:<issue>) + issue property (signetgate)
│   ├── sample-policy.ts            # ADF builders for Finance / Support (v1→v2) / HR presets
│   ├── summary.ts                  # Plain-text summaries, escalation brief, Audit Stamp ADF, FallbackKind
│   ├── presentation.ts             # Shared human-readable labels, operators, and currency formatting
│   ├── deadline.ts                 # Shared Promise.race timeout helper with timer cleanup
│   ├── concurrency.ts              # Bounded concurrency helper (mapWithConcurrency)
│   └── skills/signet-policy-audit/ # Reusable rovo:skill SKILL.md
├── frontend/                       # Worker 2 (own package.json & lockfile)
│   ├── vite.config.ts              # base: './', @signet/engine -> ../src/engine alias
│   ├── public/signetgate-icon.svg  # Bundled icon referenced by manifest.yml
│   └── src/
│       ├── App.tsx                 # Main panel, Confluence routing, Demo Mode switcher, Guided Tour state
│       └── components/             # CompactVerdictView, ConfluencePolicyView, GuidedTour, MelangeFold,
│                                   # QuickSetupCard, ScentedCounterfactual, SketchyFrame, VerdictIndicator, etc.
├── seed/demo-data.json             # 5 fictional scenarios: FIN-408, SUP-219, HR-088, MKT-114, OPS-307
├── tests/smoke/                    # 16 Vitest suites (175 tests) covering engine, adapter, governance, UI helpers
├── scripts/
│   ├── quickstart.sh               # Fresh-clone bootstrap (npm ci x2, smoke tests, frontend build)
│   ├── verify.sh                   # 0-token gate (secrets, placeholders, Biome, typecheck, build, smoke, submit)
│   ├── test-gate.sh                # Harness self-test
│   ├── cleanup-for-submit.sh       # Pre-submit worktree / templates check
│   └── app/bench.ts                # Benchmark regenerator & --check verifier
├── docs/
│   ├── USER-GUIDE.md               # End-user guide: policies, approvals, verdicts, troubleshooting
│   ├── IMPLEMENTATION-GUIDE.md     # Config, module reference, Rovo/workflow setup, screenshot walkthrough
│   ├── AGENT-SETUP.md              # This guide
│   ├── SPEC.md / GOALS.md          # Frozen CP0 spec, contracts, locks, checkpoint goals
│   ├── HANDOFF.md / AGENT-LOG.md   # Dual-agent rolling baton and append-only log
│   ├── DEMO-SCRIPT.md              # Timed 2:35 demo script
│   ├── DEVPOST-SUBMISSION.md       # Devpost submission copy
│   ├── assets/                     # Committed screenshots, bench.json, smoke-report.json
│   └── probes/                     # Scrubbed ADF probes & Runs on Atlassian eligibility output
├── .githooks/                      # pre-commit (VERIFY_FAST=1) and commit-msg (freeze P0: guard)
├── .agents/ & .claude/             # Native hooks, permissions, and shared skills
├── AGENTS.md                       # Concise root agent quick-reference
├── CLAUDE.md / GEMINI.md           # Role-specific dual-agent rules
└── PRIVACY.md                      # Published privacy policy referenced by Developer Console
```

### Critical Invariants
1. **Single kernel, zero copies:** `frontend/` imports `src/engine` via the `@signet/engine` Vite/TS alias (`frontend/vite.config.ts`). Never duplicate kernel code into `frontend/src/`.
2. **Browser-compatible Web Crypto only:** `src/engine/` must stay zero-dependency and use only `globalThis.crypto.subtle` (no `node:` imports) so it runs identically in Node 22 Forge workers and browsers.
3. **Always build frontend before Forge deploy:** `manifest.yml` serves `frontend/dist` as the `main` resource. Run `npm --prefix frontend run build` before `forge deploy`.
4. **Frozen contracts:** Do not change `src/engine/contracts.ts`, `manifest.yml` module keys (`signet-panel`, `verify-approval`, `signet-auditor`), or `seed/demo-data.json` schema without a `docs/HANDOFF.md` decision line and review.
5. **Production parity:** Keep `src/`, `frontend/`, `manifest.yml`, and `seed/demo-data.json` unchanged if you only intend to update docs/assets while matching an already-deployed production version.

---

## 4. 3-Worker Write Locks & Dual-Agent Workflow

| Owner | Allowed Paths |
| :--- | :--- |
| **Worker 1 (Backend / Forge)** | `src/` (event override), `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/` |
| **Worker 2 (Frontend)** | `frontend/` only (incl. `frontend/package.json` + lockfile) |
| **Worker 3 (QA & Docs)** | `seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate workflows, `docs/assets/`, `README.md` |
| **Unowned harness** | `scripts/{verify.sh,guard-check.py,turn-snapshot.py,kickoff.sh,test-gate.sh,cleanup-for-submit.sh}`, `scripts/*.txt`, `.github/workflows/verify.yml` (edits must pass `bash scripts/test-gate.sh`) |

- **Checkout protocol:** Antigravity owns `main` (or `workspace: "share"` checkouts); Claude works in `.claude/worktrees/*` on `claude/*` branches and merges only after review.
- **Staging discipline:** Never run `git add -A` on a shared checkout; stage only your locked paths.
- **Cross-lock edits:** Add a 1-line note under `## Requests` in `docs/HANDOFF.md`.

---

## 5. Verification & Testing Matrix for Agents

### Automated Checks (Offline, Zero Credentials)

| Check | Command | Expected Output |
| :--- | :--- | :--- |
| **Fresh bootstrap** | `bash scripts/quickstart.sh` | Exits `0` (`npm ci` ×2, `175` tests, Vite build) |
| **Smoke & contract tests** | `npm run test:smoke` | `175 passed` across 16 files in `tests/smoke/` |
| **Refresh smoke JSON report** | `npm run test:report` | Updates `docs/assets/smoke-report.json` (paths stripped of cwd) |
| **Benchmark parity** | `npm run bench -- --check` | `reproduced 5/5 (committed 5/5)` |
| **Regenerate benchmark** | `npm run bench` | Updates `docs/assets/bench.json` (200 runs/scenario) |
| **Biome lint (root / frontend)** | `npm run lint` · `npm --prefix frontend run lint` | `0` errors (warnings/info allowed) |
| **Biome format check** | `npm run format:check` · `npm --prefix frontend run format:check` | `0` formatting diffs |
| **Biome auto-format** | `npm run format` · `npm --prefix frontend run format` | Formats in place |
| **TypeScript typecheck** | `npm run typecheck` · `npm --prefix frontend run typecheck` | Exits `0` |
| **Frontend production build** | `npm --prefix frontend run build` | Builds `frontend/dist/` cleanly |
| **Fast gate (pre-commit parity)** | `VERIFY_FAST=1 bash scripts/verify.sh` | Secrets, HANDOFF headings, placeholders, Biome, typecheck, smoke |
| **Full gate (CI parity)** | `bash scripts/verify.sh` | Fast gate + production `frontend/` build |
| **Pre-submit gate** | `VERIFY_SUBMIT=1 bash scripts/verify.sh` | Full gate + README/DEVPOST placeholder, image, artifact, LICENSE & `.env` checks |
| **Harness self-test** | `bash scripts/test-gate.sh` | Required after modifying `scripts/` or `.github/workflows/verify.yml` |
| **Pre-submit cleanup check** | `bash scripts/cleanup-for-submit.sh --skip-verify` | Checks dangling worktrees, dirty tree, and leftover `templates/` |

### Browser QA Checklist (Offline Demo Mode)
Open `http://127.0.0.1:5173` and verify:
1. **First-time Guided Tour:** Clear `localStorage.removeItem("signetgate.tour.v1")` and reload → 4-step tour opens automatically on `FIN-408`. Step through `1/4 → 4/4` (`Finish`), reload (stays dismissed), click `Tour` in header (replays), press `Esc` (closes).
2. **All 5 seeded verdicts:** `FIN-408` (`Blocked`), `SUP-219` (`Blocked`, retired rule `B-2.1-r3`), `HR-088` (`Verified`, text edit only), `MKT-114` (`Stale`), `OPS-307` (`Blocked`). Every Demo Mode scenario shows the `Recorded Run` badge.
3. **Interactive controls:** What-if simulator slider and `Test limit` / `Reset` buttons update the verdict deterministically; `Verification details & audit trail` and `Technical provenance` accordions toggle cleanly; `Copy escalation brief` copies or shows manual copy fallback.
4. **Viewport & health checks:** Zero console errors, zero failed `4xx/5xx` requests, and `document.documentElement.scrollWidth <= window.innerWidth` at `1440×900`, `390×844`, and `360×844`.

### Optional Atlassian Forge CLI Workflow (Cloud Sites Only)
Requires `@forge/cli` and `forge login` (or `FORGE_EMAIL` / `FORGE_API_TOKEN`):

```bash
# Validate manifest.yml, handlers, and scopes
forge lint

# Always rebuild frontend/dist before deploying
npm --prefix frontend run build && forge deploy -e development

# Install or upgrade on a Jira + Confluence Cloud site
forge install --site <your-site>.atlassian.net --product jira --environment development
forge install --site <your-site>.atlassian.net --product confluence --environment development

# Check Runs on Atlassian eligibility on production
forge eligibility -e production
```

> **Note:** On a live site, `forge tunnel` forwards Forge function invocations locally for interactive debugging. Never deploy scope changes after sharing a link without coordinating re-consent.

---

## 6. Guardrails & Common Pitfalls

- **Automated hooks:** `.githooks/pre-commit` runs `VERIFY_FAST=1 bash scripts/verify.sh`; `.githooks/commit-msg` enforces `P0:` prefixes after a `freeze` tag; `.agents/hooks.json` and `.claude/settings.json` block secret exposure, `.env` reads, destructive git commands, and hook bypasses (`--no-verify`). Never bypass them.
- **No placeholder strings:** `scripts/verify.sh` scans `src/`, `frontend/`, `seed/`, `scripts/app/`, and `tests/` for `"asdf"`, `"foo"`, `"test123"`, `Lorem ipsum`, `John Doe`, `user@example.com`, and `TODO: implement`. Use realistic fictional fixtures from `seed/demo-data.json`.
- **Two-account live testing:** Strict Maker-Checker unconditionally rejects `Approved` comments from the Jira ticket reporter. Live tests that expect `Blocked`, `Stale`, or `Verified` must comment `Approved` from a **second Jira account**.
- **Shared Confluence space requirement:** `createAndLinkSamplePolicy` intentionally skips personal Confluence spaces (`~*`). A fresh cloud site needs at least one writable global/shared Confluence space.
- **HANDOFF line limit:** Keep `docs/HANDOFF.md` under 60 lines (gate warns above 80) and never delete its four required `##` headings.
- **No local `ruff`:** If `ruff` is not installed locally, `scripts/test-gate.sh` skips Python-with-ruff pass cases automatically while CI installs `ruff` and runs all cases.
