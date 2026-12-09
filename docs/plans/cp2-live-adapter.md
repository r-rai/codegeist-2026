# Work Order: CP2 Live Adapter + Rovo Live + Perceptual Lenses + Bench

- **Status:** `active` (complete and reviewed on `claude/cp2-live-adapter`, CI green; stays `active` until Antigravity merges to `main`, then `done`)
- **Checkpoint:** CP2 (due Dec 15, 2026, 21:00 IST; tag `rc-2`)
- **Owner:** Antigravity executes via `/swarm` with 3 workers. Claude `reviewer` runs on the report-back, then `judge-auditor` runs.
- **Plan File:** `docs/plans/cp2-live-adapter.md`
- **Based on:** `rc-1` (`7e8bba5`), approved with P1s by the CP1 review. The rulings are in `docs/HANDOFF.md` → `Recent Decisions`. Kernel paths are `src/engine/`.

## 1. Goal
Replace the seed-only path with live verification:

- A real Jira issue on `https://one-atlas-ecqa.atlassian.net` is verified against its linked Confluence policy page (SPEC §4 Live Adapter).
- The panel and the `verify-approval` Rovo action share one hydrate → `verify()` path.
- Editing a clause value in Confluence flips the verdict after a refresh.

Then add the Mélange / VSUP / Sketchy lenses and the `npm run bench -- --check` regenerator. Together these deliver the "not a single hardcoded demo path" proof that Technological Implementation (the first tie-break criterion) scores, and the §2 storyboard beats `0:10–0:50` and `1:25–2:00`.

## 2. SPEC §1 Compliance Check
- **Rubric criteria targeted:**
  - **Technological Implementation:** live Jira + Confluence + Rovo.
  - **Design:** the lenses, a coherent panel.
  - **Innovation/Idea:** the kernel proofs are rendered, not described.
  - **Presentation:** the bench line and the before/after evidence.
- **Rules / conflict check:**
  - Seed data is used only as the `"Recorded Run"` fallback and as the bench ground truth (conflict table, "Seed-only demo").
  - No `permissions.external.fetch`, no `@forge/llm`, fictional orgs only.
  - Any new scope needs a `docs/HANDOFF.md` decision line, a redeploy, and a `forge install --upgrade`.

## 3. Product LLM Spend Cap
| Provider / Model | Cap (USD) | Reset Window | Owner Approval |
| :--- | :--- | :--- | :--- |
| None. The kernel is deterministic; the Rovo agent's model is Atlassian-hosted | \$0.00 | Event | `architect` CP0 freeze (SPEC §3) |

## 4. Ordered Steps & Exit Gates
**Swarm A — Worker 1 (`src/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `docs/probes/`)**

1. **Live-data probe (do this first; steps 2–4 depend on it).** On the dev site, create:
   - Confluence space `SGP` with the page "Meridian Treasury — Wire Release SOP". It holds:
     - a `Clause | Field | Operator | Value | Escalation | Section` table;
     - a `Capability | Holders` table whose `Holders` cells contain @mentions;
     - a `Release target` table.

     Then edit the page at least twice so it has version history.
   - Jira project `FIN` with one issue that carries:
     - a `Field | Value` description table;
     - `Cites: T-4.2`;
     - labels `sec:`/`int:` and `seed:FIN-408`;
     - a link to the page;
     - an `Approved` comment.

   Record the following in `docs/probes/cp2-live-probe.json`:
   - **(a) `asUser` re-probe.** Call `api.asUser()` inside a resolver *without* catching the error, so that `NeedsAuthenticationError` reaches `@forge/bridge`. Record whether Jira shows an "Allow access" consent prompt and whether the call succeeds after consent. Do the same from the Rovo action. The CP1 probe swallowed this error inside `timedFetch`, so the CP1 `asApp` switch has not yet been tested against the consent flow.
   - **(b) Mention names in ADF.** Using `GET /wiki/api/v2/pages/{id}?body-format=atlas_doc_format`, check whether ADF `mention` nodes carry `attrs.text` (the display name) next to `attrs.id`.
   - **(c) Version endpoints.** Check that `GET /wiki/api/v2/pages/{id}/versions` and `GET /wiki/api/v2/pages/{id}?version=N&body-format=atlas_doc_format` return `200`, and record their latency.
   - **(d) Space key.** Check whether `spaceKey` is readable with the current scopes.
   - **(e) Jira reads.** Check that the issue's description (ADF), comments with author `accountId`/`displayName`/`created`, labels, and remote/inline links return `200`.

   Save raw response bodies (fictional content only) to `docs/probes/cp2-adf/*.json`. They are the parser fixtures for step 6.

   **Decision rules:**
   - If (a) works, use `asUser` for both the panel and the action. This satisfies SPEC §5 "Forge user context only".
   - Otherwise keep `asApp`, and add a `docs/DISCLOSURES.md` line: the app reads linked issues and pages with app permissions. Also add a README note.
   - If (b) has no names, or (d) fails, add the minimal scope (`read:space:confluence` / `read:jira-user`) and write a HANDOFF decision line.

   Exit gate:
   - `docs/probes/cp2-live-probe.json` is committed with every item (a)–(e) answered.
   - HANDOFF has one decision line per ruling.
2. **Adapter (pure + I/O split).**
   - **Pure parsers in `src/adapter/parse.ts`.** No `@forge/*` imports and no dependencies. Walk the ADF JSON; there is no DOMParser in Forge, so do not parse HTML. The parsers are:
     - ADF table → rows
     - `Field | Value` → `payload`
     - `Cites:` → `citedClauseIds`
     - labels → `LabelSet`
     - clause table → `PolicyClause[]`
     - capability table → `capabilityGrants` (display names)
     - comments → `Approval[]`
   - **Normalization** follows SPEC §4 exactly.
   - **Approval mapping:**
     - `policyVersion` = the highest page version whose `createdAt` ≤ the comment's `created`.
     - `capabilities` = every `D+:`/`D-:` row whose holders include the comment author's `accountId`.
   - **I/O in `src/adapter/hydrate.ts`:** `hydrate(issueKey) => { request, policy } | { fallbackReason }`.
     - Use **one shared 10s deadline** for the whole hydrate, built with `Promise.race`. Clear the timer in `finally`. This also fixes the CP1 `timedFetch` timer leak and its per-call budget.
     - Fetch versions in parallel, capped at the latest 20. Record any truncation in the response wrapper, not in the frozen contract.

   Exit gate: `npm run typecheck`, and the step 6 parser tests pass on the probe fixtures.
3. **Resolvers + action on the live path.**
   - `verifyIssue` and `verifyApprovalAction` both call `hydrate()` → `verify(…)`.
   - **Fallback:** on `fallbackReason`, use the seed scenario named by the issue's `seed:<ID>` label, else the same key, else `FIN-408`. Look it up **by id**, never by `scenarios[0]`. Call it with `{ fallbackUsed: true }`.
   - Return `fallbackReason` and `requestedKey` in the response wrapper. The action summary's first line must say `Recorded Run of <seed id> (live data unavailable for <issueKey>: <reason>)`, so the report never silently shows a different issue.
   - Move `formatActionSummary` into a pure `src/summary.ts` so step 6 can test the real action payload.
   - Fix the header comment in `src/engine/contracts.ts` to the `src/engine/` path.

   Exit gate:
   - `forge lint` exits `0`.
   - `forge deploy -e development` exits `0`.
   - The live `FIN` issue shows `"Live Atlassian"` in the panel.
4. **Kernel ruling: zero approvals ⇒ `unverified`.** This is SPEC §4 precedence item 1, as amended by the CP1 review. Today an issue with no approvals reads `stale`, because the kernel defaults `approvedVersion` to `0`.

   Exit gate: the step 6 test passes, and all 5 seed verdicts are unchanged.
5. **`rovo:mcp` go/no-go (stretch).**
   - **Go** only if steps 1–4 and 7 pass their gates by **Dec 14, 21:00 IST**. Then add a `rovo:mcp` module that reuses `verifyApprovalAction`.
   - **No-go** otherwise. Write a HANDOFF line saying so, and Best Agents stays the only bonus.

   Exit gate:
   - If go: `forge lint` and `forge deploy` exit `0`, and the tool is listed or invoked in Rovo. Screenshot: `docs/assets/cp2-mcp.png`, captured by W3.
   - If no-go: the HANDOFF line.

**Swarm B — Worker 2 (`frontend/` only)**

7. **Panel on the live path + lenses.**
   - **Forge detection.** When `window.self !== window.top`, do **not** drop to Demo Mode after 300ms. Show stage pill 1 within `<300ms`, but keep awaiting `getContext()` for up to 10s. Today a slow iframe silently shows seed data inside Jira.
   - **Seed switcher.** In Forge mode, hide the seed scenario switcher, or label it "Seed scenarios · Recorded Run".
   - **Fallback reason.** Render `fallbackReason` next to the `"Recorded Run"` badge.
   - **Mélange** (SPEC §3.5): a pleated fold that puts the violated clause (anchor, op, expected) beside the payload field (actual).
   - **VSUP + Sketchy** (SPEC §3.6): keep the 4-state OKLCH palette. Add seeded Mulberry32 graphite strokes on `stale` and unendorsed items; the seed is the clause id, so the strokes are deterministic.
   - **Scented Widgets** (SPEC §3.7) is the first cut.

   Exit gate:
   - `npm --prefix frontend run typecheck && npm --prefix frontend run build`.
   - Demo Mode shows all 5 scenarios with the fold and strokes, with `0` console errors.
   - The panel renders at `1440x900` and `390x844` with `0` horizontal overflow.

**Swarm C — Worker 3 (`seed/`, `tests/`, `scripts/app/`, `docs/assets/`, `README.md`)**

6. **Tests** in `tests/smoke/`:
   - **`adapter.test.ts`**, run against the `docs/probes/cp2-adf/*.json` fixtures. It covers:
     - payload, clauses, grants, and approvals parsed correctly;
     - normalization (`$`, `,`, `USD`, `%`);
     - the `actual: null` case for a missing field;
     - a missing clause table → `fallbackReason`.
   - **`engine.test.ts`:**
     - zero approvals → `unverified`;
     - `JSON.stringify({ summary, report }).length < 100_000`, using `src/summary.ts`.

   Exit gate: `npm run test:smoke` with `0` failures.
8. **Bench regenerator.**
   - **Script:** `scripts/app/bench.ts` runs every seed scenario K=200 times.
   - **Output:** it writes `docs/assets/bench.json` with:
     - `reproduced: N/N`
     - per-scenario verdicts
     - `latencyMs` p50/p95
     - Node version
     - timestamp
   - **`--check`:** regenerates the results, then fails if the verdicts or `N/N` differ from the committed artifact. Latency is re-measured and reported, not compared.
   - **Cross-lock request:** W1 adds the root script `"bench": "vite-node scripts/app/bench.ts --"` and adds `vite-node` as an explicit devDependency.

   Exit gate: `npm run bench -- --check` exits `0`, and `docs/assets/bench.json` is committed.
9. **Judge setup docs and live evidence.**
   - **README:** a copy-paste policy page (clause + capability + release-target tables) and 3 issue templates. They must match the step 1 page and issues exactly.
   - **Screenshots:** with the presenter, capture `docs/assets/cp2-live-before.png` and `docs/assets/cp2-live-after.png`. They show the `T-4.2` value edited in Confluence and the panel verdict flipping after a refresh.
   - **Rovo screenshot:** capture `docs/assets/cp2-rovo-live.png`, with `signet-auditor` answering about the **live** `FIN` issue with `"Live Atlassian"`.

   Exit gate: the three PNGs and the README sections are committed. A judge can follow the README with no admin steps beyond the scopes recorded in step 1.

**Join (after A, B, and C merge to `main`)**

10. Run the full gate, push, and wait for CI.

    Exit gate:
    - `bash scripts/verify.sh` exits `0`.
    - `gh run list --workflow verify.yml --limit 1` shows `success` on the pushed head.

    Then hand off to Claude, which runs `reviewer`, then `judge-auditor` (CP2), then the `/usage` check and scope trim.

    Exit gate before tagging `rc-2`: no open P0s.

## 5. Cut Lines (If Time Runs Low)
- **Cut first:**
  - Scented Widgets.
  - `rovo:mcp`.
  - The animation on the Sketchy strokes.
  - The KVS version cache (never start it unless step 1 latency forces it).
  - The one-click "Install sample policy" action.
- **Never cut:**
  - Step 1 probe.
  - Live hydrate + fallback with reason.
  - The before/after screenshot pair.
  - The bench `--check`.
  - README judge setup.

  Without these, CP2 has not happened.

## 6. Report-Back Block
- **Commits made:** on `claude/cp2-live-adapter`:
  - `eabe5d4` steps 1–4, 6, 8;
  - `abe576e` bonus 2 and 4;
  - the final commit: bonus 1 and 3, README, and docs (see `git log main..claude/cp2-live-adapter`).
- **Gate (`bash scripts/verify.sh`) result:** PASS locally:
  - 19/19 smoke tests;
  - `test-gate.sh` 271/271;
  - `npm run bench -- --check` 5/5;
  - `quickstart.sh` exit 0.

  CI: pushed; `verify.yml` green on `440a7fb` (`48368483444`) and on `9940326` (`48370791683`). Step 10 exit gate met on the branch.
- **Probe rulings (step 1 a–e):**
  - **(a)** `asUser` PASS for the panel and Rovo, with no consent prompt for the installing user. The first-time-user consent prompt is **unobserved** (CP3 fresh-site test).
  - **(b)** Mention `attrs.text` present.
  - **(c)** Versions endpoints 200 (~200ms).
  - **(d)** `spaceKey` derived from `_links.webui`.
  - **(e)** Jira reads 200.
  - No scopes added. Details: `docs/probes/cp2-live-probe.json`.
- **Items done / deferred:**
  - Done:
    - Steps 1–4, 6, 7 (Antigravity), 8, and 9 (README + before/after/honeychecker PNGs).
    - Bonus 1–4.
  - Closed later the same night:
    - `cp2-rovo-live.png` is committed. It is cropped above the line that shows a real name.
    - The 390px check passed in Demo Mode: 5 of 5 scenarios, with no horizontal overflow.
  - Not produced: `cp2-mcp.png`. The Studio tool picker lists only the action, and no MCP server entry.
- **Out-of-lock files touched:** Claude acted as all three workers on its own branch: `src/`, `manifest.yml`, `frontend/`, `tests/`, `scripts/app/`, `docs/assets/`, `README.md`, `docs/probes/`.
- **`rovo:mcp` go/no-go:** the module is deployed and lints clean. It is not listed as an MCP server in Rovo Studio, so it is kept but unclaimed: no README or bonus claim.
- **Checkpoint `/usage` snapshot:** 2026-12-09 23:30 IST: 5h 31%, weekly 61% (Pro). `reviewer` and `judge-auditor` ran later the same night on the branch (see the close-out below).

**Review close-out (2026-12-09, Claude):**
- CI is green on the branch: `verify.yml` run `48368483444` passed on `440a7fb`.
- `reviewer`: APPROVE WITH P1s (0 P0). Claude fixed the code P1s in-session (smoke tests now 24/24).
- `judge-auditor`: 31/50 (see `docs/AGENT-LOG.md`).
- Removed the probe resolver and its UI.
- `rovo:mcp` is not listed as an MCP server in the Rovo Studio tool picker. It stays deployed but is unclaimed.
- Still open for CP3:
  - first-time-user consent prompt
  - production deploy and sharing link
  - demo video
