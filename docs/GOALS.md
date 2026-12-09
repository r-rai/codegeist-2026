# Machine-Checkable Hackathon Goals (copied from `templates/GOALS-TEMPLATE.md` to `docs/GOALS.md` at kickoff)

Write verifiable end states backed by an executable command, committed artifact, or host-verified browser screenshot — never vague process prompts. Log `/usage` (5h and weekly %) in `docs/AGENT-LOG.md` at every checkpoint (`CP0`–`CP4`).

## Checkpoint Schedule
- **CP0 (Dec 9–10, 2026):** 4-stage research funnel (3-scout parallel fan-out -> 5 quirky ideas -> 2–3 merges) + conflict table & contracts locked in `docs/SPEC.md`
- **CP1 (Dec 11–12, 2026):** Walking skeleton (deterministic `signet-engine` + local Demo Mode UI + Forge `manifest.yml` scaffold + offline smoke tests) + remote push & green CI (`verify.yml`), tagged `rc-1`
- **CP2 (Dec 15–16, 2026):** 3-worker parallel build (all 4 deterministic engines + Mélange/VSUP/Sketchy/Scented UI + Rovo/MCP/TWG resolvers + Forge dev-site deploy ping) + independent `judge-auditor` review + `/usage` weekly quota check + scope trim, tagged `rc-2`
- **CP3 (Dec 19, 2026 — Freeze):** `freeze` tag + fresh-clone dry run (`bash scripts/quickstart.sh` in `/tmp/fresh-check`) + `docs/DEMO-SCRIPT.md` + Take-1 backup YouTube video + fresh-site Forge Sharing Link test
- **CP4 (Dec 21, 2026 — Submit >=24h early before Dec 22 12:00 PM PST):** Final `judge-auditor` pass + deck PDF (`<= 5 MB`) + `cleanup-for-submit.sh --apply` + `VERIFY_SUBMIT=1 bash scripts/verify.sh` pass + Devpost submit

## Tier 1 — Code, Compliance & Evidence-Integrity Gate (0 Tokens)
- [ ] `bash scripts/verify.sh` exits `0` (zero secrets, zero placeholders, intact `docs/HANDOFF.md` sections, clean typecheck & build).
- [ ] By **CP1**: Remote branch pushed and `.github/workflows/verify.yml` passes green.
- [ ] By **CP3**: Fresh-clone dry run executes `bash scripts/quickstart.sh` (or `README.md` Quickstart) verbatim in `/tmp/fresh-check` with exit `0`.
- [ ] **Evidence-Integrity:** Every metric in `README.md` or slides is backed by a committed artifact and a `--check` regenerator script; any pre-recorded fallback is visibly labeled `"Recorded Run"`.
- [ ] At **CP4**: `VERIFY_SUBMIT=1 bash scripts/verify.sh` exits `0` (zero `[bracket]` tokens, images present, `## Verified Metrics` artifacts committed, `.env.example` parity checked, `LICENSE` present if OSS).

## Tier 2 — Contract, Provider Ping & Backend Gate (Worker 1)
- [ ] By **CP1**: Walking skeleton + deterministic `signet-engine` + Forge `manifest.yml` scaffold pass offline smoke tests (and live Forge/Atlassian dev-site deploy ping succeeds once site is provisioned).
- [ ] Core pipeline satisfies `docs/SPEC.md` §3 timeout & cost contract (`<10s` interactive HTTP / Rovo action with `<300ms` progressive feedback and `<100 KB` Rovo payload).
- [ ] Missing Atlassian/Rovo/TWG provisioning triggers deterministic seeded fallback without crashing (`fallbackUsed: true`, labeled `"Recorded Run"`).
- [ ] Offline smoke tests (`npm run test:smoke`) pass with `0` failures in-process with no running server or live keys.

## Tier 3 — Deliverable & Demo Gate (Workers 2 & 3)
- [ ] By **CP1**: Local Demo Mode preview (`localhost:5173`) and by **CP2** Forge Sharing Link install render cleanly with HTTP `200`.
- [ ] Desktop (`1440x900`) and mobile (`390x844`) views render above the fold in `<3s` with `0` horizontal overflow, `0` console errors, and `0` failed `4xx/5xx` requests.
- [ ] Clicking `Demo Mode` completes the happy path (`FIN-408`, `SUP-219`, `HR-088`) with `<300ms` initial UI feedback and visible "Before -> After" proof.
- [ ] 3 host-verified screenshots copied into `docs/assets/01-hero.png`, `02-workflow.png`, `03-result.png`.

## Bounded `/goal` Recipes
- **Antigravity (`/goal`)**: Use for multi-step build + verification slices on Gemini Ultra 5x (`bash scripts/verify.sh` + deliverable QA).
- **Claude Code (`/goal` — use sparingly on Claude Pro; never `/loop`)**:
  ```text
  /goal VERIFY_FAST=1 bash scripts/verify.sh and smoke tests both exit 0 with 0 failures.
  ```
