# Work Order: CP1 Walking Skeleton + Forge Platform Ping

- **Status:** `done` (reviewer APPROVE WITH P1s, 2026-12-09; P1s carried into `docs/plans/cp2-live-adapter.md`)
- **Checkpoint:** CP1 (due Dec 11, 2026, 21:00 IST; tag `rc-1`)
- **Owner:** Antigravity executes via `/swarm` with 3 workers. Step 0 belongs to the user. Claude `reviewer` runs after the report-back.
- **Plan File:** `docs/plans/cp1-walking-skeleton.md`

## 1. Goal
Ship the thinnest end-to-end slice:

- the frozen kernel (`lib/signet-engine/`) reproduces every seed scenario's `expectedVerdict`
- the same kernel renders in local Demo Mode
- a Forge app with the issue panel and the `verify-approval` Rovo action is deployed and installed on a real Atlassian dev site, with a committed capability probe

This surfaces Forge/Rovo provisioning problems on day 2 instead of at freeze, and it sets up the "not a single hardcoded demo path" proof that Technological Implementation scores.

## 2. SPEC §1 Compliance Check
- **Rubric criteria targeted:**
  - **Technological Implementation**: genuine, working, non-trivial; deployed on Forge.
  - **Innovation/Idea**: the deterministic kernel.
  - **Design** is only seeded here; the lenses come at CP2.
- **Rules / conflict check:**
  - Forge app integrating Jira + Confluence + Rovo satisfies the Project Requirements.
  - No `permissions.external.fetch`, no licensing, no Marketplace listing.
  - Fictional orgs only.
  - Bonus target is Best Agents (`rovo:agent` + `rovo:action`, GET).
  - Teamwork Graph and `@forge/llm` are out of scope (SPEC §5).

## 3. Product LLM Spend Cap
| Provider / Model | Cap (USD) | Reset Window | Owner Approval |
| :--- | :--- | :--- | :--- |
| None. Kernel is deterministic; the Rovo agent's model is Atlassian-hosted | \$0.00 | Event | `architect` CP0 freeze (SPEC §3) |

## 4. Ordered Steps & Exit Gates
**Step 0 (user, before the swarm starts):**
- Create the GitHub repo (private is fine; the rules don't require public) and push `main`.
- Install Node ≥20 and run `npm i -g @forge/cli`.
- Run `forge login`. Use an Atlassian API token; it stays in the CLI keychain and never goes in the repo.
- Run `forge site provision`. This gives a 90-day site with Jira, JSM, Confluence, and Rovo Enterprise, and only one is allowed per account. Record the site URL in `docs/HANDOFF.md`.

Exit gate:
- `git remote -v` is non-empty.
- `forge whoami` exits `0`.
- The site URL loads Jira, `/wiki`, and Rovo Chat.

**Swarm A — Worker 1 (`src/`, `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`)**
1. **Root package.** Run `forge register` to get the app id. Copy the scaffold shape from a throwaway `forge create` (Custom UI Jira issue panel template) into the repo root.
   - Root `package.json`: `"private": true`, `"type": "module"`.
   - Scripts: `typecheck` = `tsc --noEmit -p .` (covers `lib/`, `src/`, `tests/`) and `test:smoke` = `vitest run tests/smoke`.
   - Dev deps: `typescript`, `vitest`, and the scaffold's `@forge/*`.
   - Commit `package-lock.json`.

   Exit gate: `npm ci && npm run typecheck`.
2. **Kernel.**
   - Copy the SPEC §4 TS block verbatim into `lib/signet-engine/contracts.ts`.
   - In `lib/signet-engine/index.ts`, implement `verify(request, policy, opts?)`: Adapton digest (Web Crypto SHA-256 over sorted `[id, field, op, value]`), NetPlumber witnesses + shadowed clauses, Flume `D+`/`D-` check with escalation tags, Honeychecker, and the verdict precedence, all exactly as SPEC §3–§4 specify.
   - No `node:` imports and no dependencies. `latencyMs` comes from `performance.now()`.

   Exit gate: `npm run typecheck`. Worker 3's `npm run test:smoke` passes on all seed scenarios.
3. **Forge app.** `manifest.yml` declares:
   - `jira:issuePanel` key `signet-panel`, resource `frontend/dist`
   - `function` resolvers in `src/index.ts`
   - `rovo:action` key `verify-approval` (`actionVerb: GET`, input `issueKey`)
   - `rovo:agent` key `signet-auditor`, whose prompt tells it to always call `verify-approval` and to quote witnesses, missing capabilities, and eligible groups verbatim

   The resolver `verifyIssue({ issueKey })` returns the seed scenario with the same key, otherwise `FIN-408`, through `verify(..., { fallbackUsed: true })`. The live adapter comes at CP2. The action response is a compact text summary plus the report, `<100 KB`.

   Exit gate: `forge lint` exits `0`.
4. **Platform ping + capability probe.** Run `npm --prefix frontend run build`, then `forge deploy -e development`, then `forge install --demo-site`. Add a resolver `probeCapabilities` that records:
   - Jira `/rest/api/3/myself` status
   - Confluence `/wiki/api/v2/spaces?limit=1` status
   - the elapsed ms for each

   Also record by hand:
   - whether `signet-auditor` appears in Rovo chat (`yes`/`no`/`rovo-disabled`)
   - whether `forge lint` accepts a `rovo:mcp` module, tried on a scratch copy of the manifest and not committed (`yes`/`no` + error)
   - whether `forge deploy` bundled `../lib` (if not, move the kernel to `src/engine/` per SPEC §4)

   Save everything to `docs/probes/cp1-capability-probe.json`.

   Exit gate: `forge install list` shows the site, and the probe JSON is committed. Write any `no` as a pivot line in `docs/HANDOFF.md`.

**Swarm B — Worker 2 (`frontend/` only)**

5. **Frontend package.** `frontend/` is a Vite + React + TS package.
   - Its own `package.json` + lockfile, with scripts `dev`, `typecheck` (`tsc --noEmit`), and `build`.
   - `base: './'`, output `frontend/dist`.
   - Alias `@signet/engine` → `../lib/signet-engine` in both `vite.config.ts` and tsconfig `paths`.
   - Set `server.fs.allow: ['..']` so the dev server can serve `../lib` and `../seed`.
   - `@forge/bridge` for `invoke('verifyIssue')`.

   Exit gate: `npm --prefix frontend ci && npm --prefix frontend run typecheck && npm --prefix frontend run build`.
6. **Panel + Demo Mode.** A single panel renders one `VerificationReport`:
   - a verdict banner in the 4-state VSUP OKLCH palette
   - stage pills (Digest → Clauses → Capabilities → Honeychecker → Verdict), the first visible in `<300ms`
   - the witness list (clause id, expected vs actual, anchor)
   - missing `D+` and eligible groups
   - staleness / early-cutoff line
   - `latencyMs`
   - a `"Recorded Run"` badge whenever `fallbackUsed`

   The panel detects Forge with `view.getContext()` raced against 300ms. Outside Forge it enters Demo Mode: it imports `../seed/demo-data.json`, runs `verify()` in-browser with `fallbackUsed: true`, and shows a scenario switcher.

   Exit gate: `npm --prefix frontend run dev` shows `FIN-408` blocked, `SUP-219` blocked, and `HR-088` verified on `localhost:5173` with `0` console errors.

**Swarm C — Worker 3 (`seed/`, `tests/`, `scripts/quickstart.sh`, `docs/assets/`)**

7. **Seed.** Validate the 3-record stub and append `MKT-114` (EU launch DPIA approved on a policy version whose clause semantics changed, so expected `stale`) and `OPS-307` (a split PO where a tighter clause shadows the $50k threshold and the approver lacks the CFO capability, so expected `blocked`).
   - Fictional orgs and people only, no real trademarks.
   - Each record's verdict must follow mechanically from SPEC §4.

   Exit gate: `node -e "JSON.parse(require('fs').readFileSync('seed/demo-data.json'))"` and the smoke tests.
8. **Smoke tests** in `tests/smoke/`:
   - `seed-schema.test.ts`:
     - unique ids
     - valid ops
     - every `approval.policyVersion` exists in `versions`
     - every `escalation` tag has a `capabilityGrants["D+:<tag>"]` entry
   - `engine.test.ts`:
     - each scenario's `verify()` verdict equals `expectedVerdict`
     - `HR-088` has `earlyCutoff: true`
     - `FIN-408` has `missingPlus` = `["treasury-principal-override"]`
     - `SUP-219` has `honeyReport.tripped`
     - `fallbackUsed` maps to `source`
     - `JSON.stringify(report).length < 100_000`

   Exit gate: `npm run test:smoke` with `0` failures.
9. **Quickstart.** `scripts/quickstart.sh` (`set -euo pipefail`) runs `npm ci`, `npm --prefix frontend ci`, `npm run test:smoke`, and `npm --prefix frontend run build`, then prints `npm --prefix frontend run dev`. It must not start a server, because CI runs it.

   Exit gate: `bash scripts/quickstart.sh` exits `0`.

**Join (after A, B, and C merge to `main`):**

10. Worker 3 captures `docs/assets/cp1-issue-panel.png`, the panel inside Jira on the dev site. Run the full gate, push, wait for CI, and tag `rc-1`.

    Exit gate:
    - `bash scripts/verify.sh` exits `0`.
    - `gh run list --workflow verify.yml --limit 1` shows `success`.
    - `git tag -l rc-1`.

## 5. Cut Lines (If Time Runs Low)
- Cut first: stage-pill animation, the scenario switcher styling, and the `rovo:agent` prompt polish. The `rovo:action` stays.
- Never cut: the step 4 deploy + install + probe, the Step 8 verdict tests, or the `"Recorded Run"` badge. Without them CP1 has not happened.

## 6. Report-Back Block
- **Commits made:**
  - `00684c2` — `CP1: add deterministic SignetGate kernel, Forge handlers, and manifest`
  - `718bdc9` — `CP1: add 5 seed scenarios, offline smoke tests, and quickstart.sh`
  - `22b8b5e` — `CP1: add Forge Custom UI issue panel and local Demo Mode`
  - `8e29268` — `CP1: log capability probe, src/engine move, and CP1 report-back`
  - `26b9727` — `CP1: provision Forge demo site and install SignetGate`
  - `15c2796` — `CP1: switch REST probe to api.asApp(), record live Jira/Confluence/Rovo results, and capture panel screenshot`
  - `30f1d57` — `CP1: exclude event scripts/quickstart.sh and scripts/app in test-gate.sh setup()`
  - `(next)` — `CP1: finalize report-back block and handoff for rc-1 review`
- **Gate (`bash scripts/verify.sh`) result:** PASS (`bash scripts/verify.sh` exit 0; root `typecheck` + `test:smoke` 2 files / 9 tests passed; `frontend` `typecheck` + `vite build` passed; `bash scripts/test-gate.sh` 271 passed, 0 failed; `bash scripts/quickstart.sh` exit 0; GitHub Actions `verify.yml` run `48302700174` green — both `verify` and `quickstart` jobs `success`).
- **Items done / deferred:**
  - Done: Steps 0–10 complete (`https://github.com/r-rai/codegeist-2026` private remote + green `verify.yml` CI; `src/engine/`, `src/index.ts`, `manifest.yml`, `frontend/`, `seed/demo-data.json`, `tests/smoke/`, `scripts/quickstart.sh`, Forge deploy `v2.2.0` + Jira & Confluence install on `https://one-atlas-ecqa.atlassian.net`, live `api.asApp()` REST probe on `PLAT-33259`, Rovo `SignetGate Auditor` + `verify-approval` check, `docs/assets/cp1-issue-panel.png`, `docs/probes/cp1-capability-probe.json`, and `rc-1` tag).
  - Pending / Deferred: None (ready for Claude `reviewer` on `rc-1` before starting CP2).
- **Probe results:** `docs/probes/cp1-capability-probe.json` — CLI `16.1.0`, app `ari:cloud:ecosystem::app/467e7c9e-4b6f-4e10-b904-ad3d2612038e` deployed `v2.2.0` (`development`, Runs on Atlassian eligible, `viewportSize: large`) and installed on `https://one-atlas-ecqa.atlassian.net` (`PLAT-33259`; Jira `c108ed2b-851f-4439-83c5-91e029315408`, Confluence `ee50109a-4982-4c69-8008-13aa52c4f7b8`); `forgeDeployBundledParentLib: false` (kernel at `src/engine/` per SPEC §4); `rovoMcpLint.accepted: true`; initial `api.asUser()` threw `"Authentication Required"` in Custom UI (`319.3ms` / `184.5ms`); switched to `api.asApp()` with SPEC §4 scopes (`jiraIssue`: `200` / `373.3ms`, `confluencePages`: `200` / `318.3ms`, `jiraMyself`: `401` / `400.1ms` expected, `confluenceSpaces`: `401` / `179.6ms` expected); `rovoAgentInChat: "yes"` (`SignetGate Auditor` invoked `verify-approval` on `"Can FIN-408 be released?"` returning `BLOCKED`, `Recorded Run`, `T-4.2`, `T-4.3`, `D+:treasury-principal-override`, `treasury-principal-committee`, `tripped=false`); panel screenshot saved at `docs/assets/cp1-issue-panel.png` (`0` console errors, `0` 4xx/5xx panel requests).
- **Out-of-lock files touched:** `scripts/test-gate.sh` (unowned kit harness, 1-line `setup()` sandbox cleanup removing event `scripts/quickstart.sh` and `scripts/app` so CI self-test passes once `scripts/quickstart.sh` exists; verified `bash scripts/test-gate.sh` 271 passed, 0 failed per `docs/SPEC.md` §4).
- **Checkpoint `/usage` snapshot:** CP1 logged in `docs/AGENT-LOG.md` by Claude reviewer (5h 4%, weekly 57%).

## 7. Reviewer Verdict (Claude, 2026-12-09, on `rc-1` = `7e8bba5`)
**APPROVE WITH P1s. CP1 is done.**

**Re-run on `rc-1` (clean worktree):**
- `bash scripts/quickstart.sh`: exit `0` (smoke 2 files / 9 tests).
- `bash scripts/verify.sh`: `VERIFY PASSED`.
- `bash scripts/test-gate.sh`: 271/271.
- CI is green on the tag itself: run `48307860594` (`rc-1`) and run `48307027062` (`main`). The report-back cites run `48302700174`, which ran on `30f1d57`, not on `rc-1`.

**Contract parity:** `src/engine/contracts.ts` is byte-identical to the SPEC §4 block.

**Artifact-attested, not re-run:** `forge install list`, Rovo chat, Demo Mode with 0 console errors, and the in-Jira panel. These rest on `docs/probes/cp1-capability-probe.json` and `docs/assets/cp1-issue-panel.png`.

**Rulings**
1. The `lib/signet-engine/` → `src/engine/` move is approved. The SPEC paths are updated.
2. `asApp` is accepted for CP1 only, because CP1 returns seed data. The probe caught `NeedsAuthenticationError` inside `timedFetch`, so the consent prompt never had a chance to appear. CP2 step 1 re-probes `asUser` and decides.
3. A request with zero approvals now yields `unverified` (SPEC §4 precedence item 1). Before this ruling it yielded `stale`.
4. Fallback picks the seed scenario by the `seed:<ID>` label, else the same key, else `FIN-408` (SPEC §3 Tier A). Live Jira keys cannot be `FIN-408`, because Jira numbers issues sequentially.
5. The one-line change to `scripts/test-gate.sh` `setup()` is approved; the harness self-test still passes 271/271.

| Sev | file:line | Finding | Concrete fix (CP2 step) |
| :--- | :--- | :--- | :--- |
| P1 | `src/index.ts:61` | `timedFetch` never clears its `setTimeout`, and it applies the 10s budget per call. SPEC §3 asks for 10s total. | One shared deadline with `clearTimeout` in `finally` (step 2) |
| P1 | `src/index.ts:16` | Fallback returns `scenarios[0]`, which depends on seed order, not on the id `FIN-408`. | Look up by id (step 3) |
| P1 | `src/engine/index.ts:139` | No approvals gives `approvedVersion = 0`, so the verdict is `stale` instead of `unverified`. | Kernel ruling 3 (step 4) |
| P1 | `frontend/src/App.tsx:84` | If `getContext()` takes more than 300ms inside Jira, the panel silently falls back to seed Demo Mode. | Keep awaiting the context while inside an iframe (step 7) |
| P1 | `tests/smoke/engine.test.ts:25` | The `<100 KB` check covers only `report`, not the action's `{summary, report}` response. | `src/summary.ts` + test (steps 3, 6) |
| P1 | `src/index.ts:84` | An unknown issue key returns FIN-408's report with no stated reason. | `fallbackReason` + `requestedKey` (step 3) |
| P1 | `src/engine/contracts.ts:1` | The header comment still says `lib/signet-engine/`. | Fix the comment (step 3) |
