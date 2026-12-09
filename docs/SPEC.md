# SignetGate — Hackathon Specification (`DRAFT — pending architect freeze`)

## 1. CP0 Rules, Track Archetype & Judging Digest
- **Hackathon Name & Deadline:** Codegeist 2026 (*"Build with context. Ship with confidence."*, `https://codegeist2026.devpost.com/`) — Submission deadline **December 22, 2026, 12:00 PM PST** (internal submit target: **December 21, 2026, 12:00 PM PST** — 24h buffer + Top-300 Developer Swag eligibility).
- **Format & Deliverable Profile:** `multiday` · `web-live-url` (Atlassian Forge Custom UI app with Forge Sharing Link + standalone local/hosted one-click `Demo Mode` for zero-friction evaluation).
- **CP0 Sources Digested:** Codegeist 2026 Devpost Overview (`https://codegeist2026.devpost.com/`), Official Rules (`https://codegeist2026.devpost.com/rules`), Resources (`https://codegeist2026.devpost.com/resources`), and Atlassian Forge / Rovo / `rovo:mcp` / Teamwork Graph / `@forge/llm` 2026 platform documentation.
- **Rules Conflict Table (*written rules win over verbal/video answers*):**
  | Topic | Written Rule | Verbal / Video / FAQ Note | Controlling Rule |
  | :--- | :--- | :--- | :--- |
  | Sharing Link vs. Marketplace Listing | Developer Console Sharing Links are blocked if paid licensing is declared or a public Marketplace listing is submitted. | Best Marketplace Published App is an optional bonus track ($1,500). | Keep app free & unpublished on Marketplace; prioritize working Forge Sharing Link for judge installation. |
  | Rovo Action Timeout & Payload | Docs specify 55s timeout and 5 MB payload for Forge `rovo:action` modules. | Rovo chat practically aborts/500s above ~20s or ~1 MB payloads. | Enforce Tier A `<10s` timeout and `<100 KB` payload ceiling on every Rovo action and UI resolver. |
  | External LLM API vs. "Runs on Atlassian" | Declaring `permissions.external.fetch` breaks "Runs on Atlassian" (RoA) trust boundaries. | Forge provides `@forge/llm` (no monthly free tier; per-token credits). | Zero external egress; run deterministic TypeScript engines locally/in-Forge with optional cached, token-capped `@forge/llm` for remediation prose only. |
  | Teamwork Graph & Rovo on Free Dev Sites | TWG scopes require Org Admin; `requestTeamworkGraph()` can return HTTP 200 empty arrays on unprovisioned sites. | Free developer sandboxes frequently have Rovo disabled by default. | Auto-detect live capabilities and degrade gracefully to Jira/Confluence REST + Forge KVS/`seed/demo-data.json` without crashing. |
  | Automation-Triggered Rovo Actions | Automation rules block mutating `actionVerb` (`CREATE`/`UPDATE`/`DELETE`/`TRIGGER`). | Read-only `GET` actions work reliably across chat and automation. | Keep all core verification `rovo:action` modules `GET` (read-only). |
- **Optional Track Toggles:**
  - **Sponsor Tracks (Max 2 external; using Atlassian platform bonus stack):** `Enabled (3 Atlassian platform bonus tracks)`
  - **Devpost Copy:** `Required`
  - **Hosted Live URL:** `Required (Forge Sharing Link + standalone Demo Mode preview)`
- **Primary Track:** **Apps for Business Teams** (\$15,000 1st / \$8,000 2nd / \$5,000 3rd + 2× Team '27 tickets for 1st).
- **Stacked Atlassian Bonus Tracks (3 — \$1,500 each):**
  1. **Best Agents** — `rovo:agent` + `rovo:skill` + `rovo:action` Compliance & Policy Auditor agent (`GET` read-only actions, `<10s` / `<100 KB`).
  2. **Best Atlassian MCP App** — Single `rovo:mcp` server module exposing deterministic verification tools via `tools:` with mandatory `app.rovo` metadata (`tag: "signet"`, `description` <= 100 chars, `keywords` total <= 50 chars).
  3. **Best Teamwork Graph Integration** — Teamwork Graph API traversal linking Confluence Policies <-> Jira Work Items <-> JSM Approval/Change Tickets, with silent-empty-response detection and graceful REST/KVS fallback.
- **Judging Criteria (Stage 1 Pass/Fail viability screen -> Stage 2 equally weighted, 20% each):**
  - **Technological Implementation (20%):** Genuine Forge app ("Runs on Atlassian", zero external egress), deterministic 4-paper verification kernel, `rovo:agent` + `rovo:mcp` + Teamwork Graph integration, and passing offline smoke tests.
  - **Design (20%):** Bespoke perceptual Custom UI lenses (Mélange paper-folding, VSUP epistemic palette, Sketchy provenance strokes, Scented counterfactual slider), WCAG contrast, clean `1440x900` and `390x844` responsive layout.
  - **Potential Impact (20%):** Prevents multi-million-dollar business-ops approval and policy-drift failures (treasury wire mismatches, customer policy contradictions, stale GDPR/DPIA sign-offs, split-PO threshold shadowing).
  - **Innovation (20%):** Rejects generic ticket-summarizer/RAG clichés by fusing formal systems verification (Flume DIFC, NetPlumber, Honeywords, Adapton) with HCI perceptual lenses (Mélange, VSUP, Sketchy, Scented Widgets).
  - **Presentation (20%):** Public YouTube video under 5 minutes (anchored on a tight 120s core hook-to-proof arc), verifiable metrics backed by committed artifacts, instant `Demo Mode`, and clear Forge installation instructions.

## 2. Core Problem & 120-Second Demo Storyboard (Mechanism-First Scope)
*Rule: Cut anything not shown in these 4 beats UNLESS it is a core mechanism directly scored by a §1 judging criterion — and name that criterion next to it.*
- **Target User & Pain Point:** Business operations, finance, legal, and compliance leads approving high-stakes Jira/JSM requests who rubber-stamp "Approved" because the governing Confluence policy changed, expired, or contradicts the payload 40 pages away.
- **`0:00–0:10` Visual / Opening Hook:** Open SignetGate's Approval Confidence Panel on `FIN-408` (Meridian Treasury Wire, inspired by the \$894M Citibank–Revlon wire error): 3 human approvals show green, yet SignetGate drains unverified items into **VSUP muted gray + Sketchy graphite**, flashes a red **Flume DIFC + NetPlumber counterexample witness** (`intent: $7.8M interest` vs `payload: $894M principal`, missing `D+:treasury-principal-override`), and in one click **Mélange-folds** 38 pages of Confluence Treasury SOP straight to §4.2 beside the ticket payload with a red SVG tension tether.
- **`0:10–0:50` Happy Path:** Switch to `SUP-219` (Northstar Bereavement Policy contradiction) -> **Honeywords Honeychecker** fires a deterministic retired-clause alarm (`90-day retroactive refund` superseded in Policy v4); drag the **Scented Counterfactual Slider** across the live approval queue histogram (`5 -> 1` clean releases); open `HR-088` (typo-only policy edit) to show **Adapton early-cutoff** keeping the card crisp verified ink with zero alert fatigue.
- **`0:50–1:25` Depth & Evidence Proof:** 10s architecture flash showing "Runs on Atlassian" zero-egress architecture + shared deterministic TypeScript kernel powering the Forge Custom UI, `rovo:agent` (drafting the exact `D+` escalation and compliant attestation), `rovo:mcp` tool response (`verify_approval_gate`), and Teamwork Graph traversal.
- **`1:25–2:00` Resilience & Impact:** Show graceful degradation badge (`Live Atlassian` vs `"Recorded Run"` / Local Demo Mode when Rovo or Teamwork Graph is unprovisioned), deterministic `<10ms` verifier latency telemetry, and measurable verification accuracy across the 5-scenario benchmark suite.

## 3. Anti-Wrapper Technical Depth, Two-Tier Timeout & Cost Contract
- **Research / Paper-to-Toy Provenance:** SignetGate fuses **7 named systems and HCI papers** into **one shared core loop** — deterministic cross-artifact policy/approval verification paired with perceptual confidence visualization — rather than wrapping an LLM prompt:
  - **Backend Deterministic Verification Kernel (`lib/signet-engine/`, zero LLM calls, `<10ms` runtime):**
    1. **Flume DIFC** (*Krohn et al., ACM SOSP 2007*) — Secrecy (`S`) and Integrity (`I`) tag lattices + per-principal endorsement capabilities (`D+`, `D-`); proves `S_eff \ D-(actor) <= S_dst` and `I_dst \ D+(actor) <= I_eff`, returning exact missing capabilities and eligible approver groups.
    2. **NetPlumber** (*Kazemian et al., USENIX NSDI 2013*) — Incremental interval/ternary policy-plumbing DAG verifying Confluence numeric/clause probes against Jira/JSM payloads; outputs concrete counterexample witnesses and shadowed rules.
    3. **Honeywords** (*Juels & Rivest, ACM CCS 2013*) — Isolated Honeychecker storing superseded Confluence policy clauses and retired thresholds as decoy honey-constraints for near-zero-false-positive stale-policy alarms.
    4. **Adapton** (*Hammer et al., PLDI 2014*) — Demand-driven computation graph with canonical digest early-cutoff so typo-only policy edits never trigger false-positive staleness cascades.
  - **Frontend Perceptual Proof Lenses (`frontend/src/components/`, pure SVG/CSS/TS, CSP-safe):**
    5. **Mélange** (*Elmqvist et al., ACM CHI 2008*) — CSS 3D pleated paper-folding bringing distant Confluence policy clauses face-to-face with contradicting Jira/JSM fields.
    6. **VSUP** (*Correll, Moritz, Heer, ACM CHI 2018*) + **Sketchy Rendering** (*Wood et al., IEEE InfoVis 2012*) — 4-tier OKLCH uncertainty palette + Mulberry32 seeded SVG hand-sketched graphite strokes and hachure for stale or unendorsed items.
    7. **Scented Widgets** (*Willett, Heer, Agrawala, IEEE InfoVis 2007*) — Counterfactual gate slider with embedded live micro-histogram and wear ticks.
- **Mechanism 1 (Deterministic Gate Pipeline):** Adapton DCG filters dirty cones via canonical `sha256` digests, then runs Flume DIFC + NetPlumber + Honeywords Honeychecker in parallel in-process (`<10ms`), returning typed `VerificationReport` proof objects (`{ verdict, difcProof, policyDiffProof, honeyReport, stalenessProof, latencyMs, fallbackUsed }`).
- **Mechanism 2 (Atlassian Context & Perceptual Bridge):** Hydrates artifact nodes from Teamwork Graph / Jira / Confluence REST (with automatic fallback to `seed/demo-data.json` when TWG or Rovo is unprovisioned) and renders Mélange folds, VSUP+Sketchy states, and Scented histograms directly inside Forge Custom UI and standalone Demo Mode.
- **Tier A — Interactive HTTP / Forge Resolver / Rovo Contract (`web-live-url`):** `<300ms` progressive stage feedback, `<10s` hard external timeout (safely inside Forge's 25s UI resolver and ~20s practical Rovo chat limits), `<100 KB` Rovo action payload cap, zero external egress ("Runs on Atlassian"), and deterministic `seed/demo-data.json` fallback (`fallbackUsed: true`, visibly labeled `"Recorded Run"`).
- **LLM Spend Cap (`@forge/llm`):** Core verification runs at **\$0.00 LLM cost** (100% deterministic). Optional `@forge/llm` (Haiku) remediation/attestation drafting is capped at **\$5.00 total sprint spend**, cached in Forge KVS, and logged in `docs/AGENT-LOG.md`.

## 4. Architecture, Contracts & Swarm Boundaries (Complete Lock Table)
- **Tech Stack:** TypeScript monorepo (`npm`) — shared pure-TS verification kernel (`lib/signet-engine/`), Forge backend resolvers + `manifest.yml` (`backend/` + root `manifest.yml`), React + Vite + TypeScript Custom UI (`frontend/`, running both via `@forge/bridge` inside Jira/Confluence/JSM and standalone local Demo Mode on `localhost:5173`), offline test suite (`tests/`), and grounded 5-scenario fixtures (`seed/demo-data.json`).
- **Build Sequence & Deployment Target:** Build local Demo Mode + full Forge app scaffold (`manifest.yml` with `rovo:agent`, `rovo:skill`, `rovo:action`, `rovo:mcp`, Teamwork Graph scopes, and CSP-safe Custom UI) first so all verification, UI lenses, and smoke tests run locally with zero credentials; wire `forge deploy` / `forge install` + Sharing Link as soon as the Atlassian Cloud Developer site is provisioned.
- **Contract files (frozen by `architect`; changes require a `docs/HANDOFF.md` note):** `lib/signet-engine/contracts.ts`, `manifest.yml`, `seed/demo-data.json`.
- **Worker 1 (`backend/`, `api/`, `lib/`, `server/`, `app/api/`, root `package.json`, `manifest.yml`, `.env.example`):** Deterministic `lib/signet-engine/` (Flume, NetPlumber, Honeywords, Adapton) + Forge resolvers + Rovo/MCP/TWG adapters -> `{ ..., latencyMs, fallbackUsed }`.
- **Worker 2 (`frontend/` incl. `frontend/package.json` + lockfile, `src/`, `components/`, `app/` except `app/api/`):** Forge Custom UI + standalone `Demo Mode` + Mélange / VSUP / Sketchy / Scented visual proof components.
- **Worker 3 (`seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, extra non-gate `.github/workflows/*.yml`, `docs/assets/`, `README.md`):** 5 grounded business-ops failure fixtures (`FIN-408`, `SUP-219`, `MKT-114`, `OPS-307`, `HR-088`), offline contract/smoke tests, benchmark metric regenerator (`--check`), Quickstart script, E2E screenshots, and README.
- **Domain Artifact Dirs:** None required (if added later, assign owner explicitly before writing).
- **Unowned Kit Harness (any edit must pass `bash scripts/test-gate.sh`):** `scripts/verify.sh`, `scripts/guard-check.py`, `scripts/turn-snapshot.py`, `scripts/kickoff.sh`, `scripts/test-gate.sh`, `scripts/secret-patterns.txt`, `scripts/secret-prefixes.txt`, `scripts/env-parity-allowlist.txt`, `scripts/cleanup-for-submit.sh`, `.github/workflows/verify.yml`.
- **Seed stub (`seed/demo-data.json` blueprint):** 5 realistic business-ops scenarios — `FIN-408` (Meridian Treasury Wire: \$7.8M interest vs \$894M principal), `SUP-219` (Northstar Bereavement Policy: Honeywords retired-clause alarm), `MKT-114` (EU-GDPR Launch DPIA: Adapton staleness + VSUP/Sketchy), `OPS-307` (Split-PO \$50k CFO Threshold Shadowing: NetPlumber + Flume), `HR-088` (PTO Typo Edit: Adapton early-cutoff clean control).
- **Secret patterns:** Append any custom Atlassian/Forge token regexes (POSIX ERE) to `scripts/secret-patterns.txt` and runtime prefixes to `scripts/secret-prefixes.txt`.

## 5. Explicit Non-Goals (Cut Before Building)
- [ ] No custom auth/OAuth wall (rely on Forge native user context + instant one-click local Demo Mode).
- [ ] No generic ticket summarizer, "chat with Confluence docs" RAG bot, sprint burndown dashboard, or PRD generator (Anti-Slop Ban List).
- [ ] No external LLM API egress (`permissions.external.fetch` omitted to preserve "Runs on Atlassian").
- [ ] No public Atlassian Marketplace listing or paid licensing in `manifest.yml` (preserves Developer Console Sharing Link for judges).
- [ ] No multi-statement Forge SQL queries or FK cascades (use Forge KVS + single-statement safe persistence).
