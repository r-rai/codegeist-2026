# SignetGate — Hackathon Specification (`FROZEN — architect CP0, 2026-12-09`)

Changes to §1–§4 after this freeze need a `docs/HANDOFF.md` decision line; contract changes (§4) also need a `reviewer` pass.

## 1. CP0 Rules, Track Archetype & Judging Digest
- **Hackathon:** Codegeist 2026: Build with context. Ship with confidence. (`https://codegeist2026.devpost.com/`), Sponsor: Atlassian, Administrator: Devpost.
- **Dates (Official Rules §1, verbatim):** Submission Period "Tuesday, October 27, 2026 (9:00 am Pacific Time) – Tuesday, December 22, 2026 (12:00 pm Pacific Time)". Judging Period "Tuesday, January 5, 2027 (1:00 pm Pacific Time) – Wednesday, February 3, 2027 (5:00 pm Pacific Time)". **Internal submit target: Monday, December 21, 2026, 12:00 PT.** The app must stay deployed and installable until **February 3, 2027**.
- **Format & Deliverable Profile:** `multiday` · `web-live-url`. For this event the live deliverable is the **Forge installation link** (Developer Console sharing link) that judges install into their own test site. Standalone local Demo Mode is a dev and video-fallback tool only and is not the judged surface.
- **Sources Digested:**
  - **Official Rules** (`/rules`): read in full and quoted verbatim on 2026-12-09 through a logged-in browser.
  - **Overview** (`/`) and **Resources** (`/resources`): read 2026-12-09.
  - **Explainer videos** ("Build Session Recording", "Codegeist 2026 - Getting Started"): listed but not watched. Nothing in the written pages depends on them.
  - **FAQ:** none located.
  - Rules §11 says the Official Rules prevail over any other Hackathon material.
- **Platform facts (Resources page):**
  - `forge site provision` creates a dev site with "Jira, Confluence, Jira Service Management, Rovo Enterprise, Studio, and seeded demo data", "available for 90 days". Provisioned Dec 9 means it expires around Mar 9, 2027, after judging ends.
  - "You can only have one active provisioned site at a time."
  - Install with `forge install --demo-site`.
  - Overview: "Using Forge LLMs is completely optional … Codegeist does not provide credits for Forge LLM usage." This supports the \$0 LLM cap.
- **Project Requirements (verbatim excerpts):**
  - "Entrants must build an app using Atlassian's Forge platform and integrate with at least one Atlassian product or platform capability (Jira, Confluence, Jira Service Management, Bitbucket, Teamwork Graph, Rovo)".
  - "The Project must be capable of being successfully installed in a judge's test environment via an installation link, it must run consistently on the platform for which it is intended, and it must function as depicted in the video and/or expressed in the text description."
- **Submission Requirements (Rules §4, summarized; video wording verbatim):**
  - Video "should be less than five (5) minutes", "must be uploaded to and made publicly visible on YouTube", "should include footage that shows the Project functioning on the device for which it was built", and "must not include third party trademarks, or copyrighted music or other material unless the Entrant has permission".
  - Provide an installation link.
  - Give "Detailed instructions … for all configuration steps".
  - Include a text description.
  - "Explain how your project meets the main technology requirement".
  - Select a Category and Bonus Prizes, with a write-up for each bonus.
  - All materials in English.
  - Public repo: **not required** by the rules.
- **Judging (Rules §6, verbatim):**
  - **Stage One:** "pass/fail whether the ideas meet a baseline level of viability, in that the Project reasonably fits the theme and reasonably applies the required APIs/SDKs featured in the Hackathon."
  - **Stage Two:** "equally weighted criteria". The rules give no numeric scale. Five equal criteria means 20% each (derived, not quoted).
  - **Tie-break:** scores are compared criterion by criterion in the order listed below, so Technological Implementation decides ties first.

  | # | Criterion (verbatim) | Weight |
  | :--- | :--- | :--- |
  | 1 | **Technological Implementation:** Does the app feel like a genuine, working, non-trivial implementation when tested, not just a shallow wrapper or a single hardcoded demo path? | equal (20%) |
  | 2 | **Design:** Does the project deliver a complete, coherent product experience — not just a technical proof of concept? | equal (20%) |
  | 3 | **Potential Impact:** Does the project make a credible, specific case for solving a real problem for a real audience — and does the solution actually address that problem based on what's demonstrated? | equal (20%) |
  | 4 | **Innovation/Idea:** How creative and novel is the concept and does the project differ from existing concepts? | equal (20%) |
  | 5 | **Presentation:** Does the video clearly demonstrate the project working end-to-end? Does the pitch communicate what problem is solved, who it's for, and why it matters? Is the overall presentation easy to follow? | equal (20%) |
- **Prizes (Rules §8):**
  - **Grand prizes** per Category: \$15,000 / \$8,000 / \$5,000.
  - **Bonus prizes:** \$1,500 each, 6 winners per bonus.
  - **Participation swag** goes to the first 300 Eligible Submissions.
  - **Verbatim:** "The same Submission can win up to one Grand Prize and one Bonus Prize."
- **Primary Category:** **Apps for Business Teams**, quoted as "Help colleagues in marketing, sales, HR, finance, support, or legal move faster with the right information in front of them."
- **Bonus Prize target (only one can be won):**
  - **Committed: Best Agents.** Per the rules: "Forge app that uses the rovo:agent module … or apps with reusable rovo:skill rovo:action that other agents can invoke as tools".
  - **Stretch: Best app with Atlassian MCP** (`rovo:mcp`). Entered only if the CP1 probe shows `forge lint` accepts the module and CP2 is on schedule. It reuses the same verify handler.
  - **Cut:** Teamwork Graph and Marketplace.
- **Rules Conflict Table (written rules win):**

  | Topic | Draft / Assumption | Written Rule | Controlling Decision |
  | :--- | :--- | :--- | :--- |
  | Bonus stacking | Draft stacked 3 bonus tracks (Agents + MCP + TWG). | "The same Submission can win up to one Grand Prize and one Bonus Prize." | Commit to **Best Agents** only. MCP is a cheap stretch. **TWG is cut**: it needs Org Admin and has an unprovisioned-site risk for zero extra winnable prize. |
  | Seed-only demo | Draft's core flow ran on `seed/demo-data.json`. | Tech Impl: "not just a shallow wrapper or a single hardcoded demo path"; the app must work "in a judge's test environment". | The Forge app **must verify live Jira issues against live Confluence policy pages** (§4 Live Adapter). The seed is only the fallback (`"Recorded Run"`) and the benchmark ground truth. |
  | Standalone Demo Mode as deliverable | Draft treated hosted standalone Demo Mode as a live deliverable. | Judges install "via an installation link"; the video must show the Project on its platform. | Forge sharing link is the deliverable. Standalone Demo Mode stays local (`localhost:5173`); no separate hosting. |
  | Real-incident framing | Draft hook named the Citibank–Revlon wire. | Video "must not include third party trademarks". | All UI, seed, and video use fictional orgs (Meridian Treasury, Northstar Air, Halvorsen). Real incidents may only be cited in the Devpost text as background. |
  | "Runs on Atlassian" | Draft treated zero egress as a rule. | Not in the rules. | Keep zero egress (`permissions.external.fetch` omitted) as a trust/impact argument, but do not claim it as a requirement or badge. |
  | Rovo action limits | Platform docs: 55s / 5 MB; practical chat aborts at ~20s / ~1 MB (unverified). | Not in the rules. | Enforce Tier A `10s` / `<100 KB` on every resolver and `rovo:action`. Re-verify in the CP1 probe. |
  | Fresh-site install test | GOALS CP3 asked for a "second fresh dev site". | Resources: "only one active provisioned site at a time". | CP3 fresh-install test uses a separate free Atlassian Cloud developer site (`developer.atlassian.com/cloud` sign-up), not a second `forge site provision`. |
  | Pre-existing code | Not applicable. | Projects must be new or rebuilt after Oct 27, 2026. | All product code is written after the 2026-12-09 kickoff. Only the harness is pre-existing, and it is disclosed. |

## 2. Core Problem & 120-Second Demo Storyboard (Mechanism-First Scope)
*Rule: cut anything not shown in these 4 beats unless a §1 criterion directly scores it (criterion named in brackets).*

The video may run up to 4:59. It is built as this tight 120s core, followed by a ≤60s judge-install walkthrough.

- **Target user and pain point:** Finance, support, and HR leads approve high-stakes Jira/JSM requests. They rubber-stamp "Approved" even when the governing Confluence policy has changed, retired a clause, or contradicts the request payload.
- **`0:00–0:10` Hook (in Jira):**
  - The SignetGate issue panel opens on `FIN-408` (Meridian Treasury interest wire). It shows 3 green approvals, but the verdict is **BLOCKED**.
  - A counterexample witness reads `amount_usd 894,000,000 > T-4.2 ceiling 7,800,000`, with missing capability `D+:treasury-principal-override` and eligible group `treasury-principal-committee`.
  - A **Mélange fold** brings policy §4.2 face-to-face with the payload field.
- **`0:10–0:50` Happy path (live, not hardcoded) [Tech Impl]:**
  - `SUP-219` trips the **Honeychecker**: the request cites retired clause `B-2.1-r3` (90-day retroactive refund), which Policy v4 superseded.
  - `HR-088` shows a typo-only policy edit (v7 → v8) where **Adapton early-cutoff** keeps the card verified, so there is no alert fatigue.
  - The presenter edits the `T-4.2` value in the Confluence policy table, refreshes the panel, and the verdict flips. This proves verification is live.
- **`0:50–1:25` Depth [Tech Impl, Innovation/Idea]:**
  - In Rovo chat the user asks "Can FIN-408 be released?". The `signet-auditor` agent invokes the `verify-approval` action (same kernel, GET) and drafts the escalation that names the missing capability and the eligible group.
  - A 10s architecture flash follows: one deterministic TS kernel shared by the issue panel, the Rovo action, and (stretch) `rovo:mcp`.
- **`1:25–2:00` Resilience and proof [Presentation, Impact]:**
  - Unlinking the policy page shows the `"Recorded Run"` badge (`fallbackUsed: true`).
  - Per-report `latencyMs` telemetry is shown.
  - The benchmark line reads "expected verdicts reproduced 5/5". It is regenerated by `npm run bench -- --check`, built at CP2.

## 3. Anti-Wrapper Technical Depth, Two-Tier Timeout & Cost Contract
- **Research / Paper-to-Toy Provenance.** Each paper is reduced to a toy-scale, deterministic, honestly-labeled mechanism. Nothing wraps an LLM prompt.
  - **Kernel (`src/engine/` (moved from `lib/signet-engine/` at CP1: Forge does not bundle `../lib`), zero deps, zero LLM calls):**
    1. **Flume DIFC** (*Krohn et al., SOSP 2007*): secrecy/integrity label sets and approver capabilities `D+:<tag>` / `D-:<tag>`. It checks `S_src \ D-(approvers) ⊆ S_dst` and `I_dst' \ D+(approvers) = ∅` (CP3 P0, HANDOFF 2026-12-16: issue `int:` labels are requester-asserted and never raise integrity), where `I_dst'` = destination integrity ∪ escalation tags of violated clauses. It returns the missing capabilities and the eligible groups.
    2. **NetPlumber** (*Kazemian et al., NSDI 2013*), toy version: evaluates each policy clause `(field, op, value)` against the payload. It emits concrete counterexample witnesses and **shadowed** clauses, meaning clauses that a tighter same-field clause makes never decisive.
    3. **Honeywords** (*Juels & Rivest, CCS 2013*): every clause present in an earlier policy version but absent from the current one becomes a honey-constraint. The check trips when a request cites a retired clause, or when it satisfies a retired clause while violating the current clause on the same field.
    4. **Adapton** (*Hammer et al., PLDI 2014*), toy version: a SHA-256 digest over the semantic clause tuples `[id, field, op, value]`, sorted by id. Prose and anchors are excluded. A policy version change with an equal digest is an **early cutoff** (not stale).
  - **Perceptual lenses (`frontend/src/`, pure SVG/CSS/TS):**
    5. **Mélange** (*Elmqvist et al., CHI 2008*): pleated fold that brings the violated policy clause beside the payload field.
    6. **VSUP** (*Correll, Moritz, Heer, CHI 2018*) + **Sketchy Rendering** (*Wood et al., InfoVis 2012*): 4-state OKLCH palette (verified / stale / blocked / unverified). Stale and unendorsed items get seeded Mulberry32 graphite strokes.
    7. **Scented Widgets** (*Willett, Heer, Agrawala, InfoVis 2007*), **stretch, first cut line**: approval-queue counterfactual slider with a micro-histogram.
- **Mechanism 1: Deterministic gate pipeline** [Technological Implementation, Innovation/Idea]. `verify(request, policy)` runs Adapton → (NetPlumber → Flume, Honeychecker) in-process and returns a typed `VerificationReport`. Verdict precedence is in §4.
- **Mechanism 2: Live Atlassian context bridge + perceptual proof** [Technological Implementation, Design]. Forge resolvers hydrate `ApprovalRequest` from the Jira issue and `PolicyDoc` from the linked Confluence page and its version history (§4 Live Adapter). The same report renders as Mélange / VSUP / Sketchy proof in the issue panel and as text in the Rovo action.
- **Tier A: Interactive contract** (every Forge resolver and `rovo:action`):
  - `10s` total budget on Atlassian REST calls, enforced with `Promise.race` and well inside Forge's 25s resolver limit.
  - `<300ms` first stage-pill feedback in the UI.
  - `<100 KB` action response.
  - Zero external egress.
  - On any timeout, missing link, or REST error, fall back to the seed scenario named by the issue label `seed:<ID>`, else the one with the same key, else `FIN-408`, with `fallbackUsed: true`, `source: "recorded-run"`, and a visible `"Recorded Run"` badge.
  - Verifier latency is reported per call (`latencyMs`). Any `<10ms` claim needs the CP2 bench artifact.
- **Product LLM spend cap: \$0.00.** There is no `@forge/llm` and no external model. The Rovo agent's language model is Atlassian-hosted and not billed to us. Any LLM proposal needs a SPEC change and a `docs/AGENT-LOG.md` ledger row.

## 4. Architecture, Contracts & Swarm Boundaries (Complete Lock Table)
- **Tech stack:**
  - TypeScript throughout. Root `npm` package for Forge, the kernel, and tests (`vitest`).
  - `frontend/` is its own `npm` package (React + Vite + TS, `base: './'`, builds to `frontend/dist`). It imports the kernel through a Vite alias plus tsconfig `paths` (`@signet/engine` → `../src/engine`). Never copy the kernel.
  - The kernel uses only `globalThis.crypto.subtle` (Web Crypto: Node ≥20 and browsers). No `node:` imports, no dependencies. `verify()` is `async`.
- **Forge layout:**
  - Root `manifest.yml` with:
    - `jira:issuePanel` (Custom UI resource `frontend/dist`)
    - `function` resolvers
    - `rovo:agent` `signet-auditor`
    - `rovo:action` `verify-approval` (`actionVerb: GET`)
    - stretch: `rovo:mcp`
  - Forge function handlers live in **`src/`**, because Forge resolves handler paths relative to `src/`. If `forge deploy` fails to bundle `../lib`, move the kernel to `src/engine/` and log a HANDOFF note.
  - No `permissions.external.fetch`.
  - No licensing or Marketplace listing.
  - Scopes: `read:jira-work`, `read:confluence-content.all`, `read:page:confluence` (finalize with `forge lint`). No user or group scopes are needed (see Live Adapter capabilities).
  - **CP3 amendment (v3.0.0 + `claude/final-push`, reviewer-checked 2026-12-16):** added `write:jira-work` (remote link, sample fields, audit stamp), `write:page:confluence` + `read:space:confluence` (create-and-link sample policy), `search:confluence` (CQL policy picker), `storage:app` (KVS pageId → issue-key index). User-visible writes (remote link, sample fields, policy page, audit stamp) run `asUser` after an explicit click or Rovo Confirm. One background write runs `asApp` on any live verify: issue property `signetgate.pageId` (the page id only), indexed by `jira:entityProperty` so the Confluence byline can find linked issues; `asApp` because read-only viewers can't write it. Scope changes force a major version: made before the sharing link is distributed.
  - **CP3 governance amendment (2026-12-19, zero new scopes):** additive optional fields on `PolicyVersion` (`capabilitySnapshot`, `destinationSnapshot`, `governance`) and `VerificationReport` (`quorumProof`); added `jira:workflowValidator` (`signet-release-validator`) and app-private Forge KVS receipt (`audit-receipt:<issue>`; originally an issue property, moved in v4.8.0) for tamper-evident Audit Stamp verification; enforced strict Maker-Checker (`reporter !== approver` unconditionally), changelog TOCTOU payload invalidation, `max(created, updated)` comment timestamps, current-digest override binding, unknown `Cites:` fail-closed, personal-space (`~*`) and multi-policy fail-closed, and locale-safe comma/currency parsing. **v4.8.0 amendment (2026-12-21, zero new scopes):** additive optional `VerificationReport.difcProof.unassignedPlus` (override tags with no policy holder; see §4 precedence rule 4).
- **Contract files (frozen; changes require a `docs/HANDOFF.md` note + `reviewer`):** `src/engine/contracts.ts` (verbatim below), `manifest.yml` module keys (`signet-panel`, `verify-approval`, `signet-auditor`), `seed/demo-data.json` (`SeedFile`).
  ```ts
  // src/engine/contracts.ts — FROZEN at CP0 (docs/SPEC.md §4)
  export type Verdict = 'verified' | 'blocked' | 'stale' | 'unverified';
  export type ClauseOp = '<=' | '<' | '>=' | '>' | '==' | '!=';
  export type Scalar = number | string;

  export interface PolicyClause {
    id: string;            // e.g. "T-4.2"
    field: string;         // payload key, e.g. "amount_usd"
    op: ClauseOp;
    value: Scalar;
    anchor: string;        // Confluence heading anchor
    text: string;          // prose; excluded from the Adapton digest
    escalation?: string;   // tag; a violation is endorsed only if an approver holds `D+:<tag>`
  }
  export interface PolicyVersion { version: number; publishedAt: string; clauses: PolicyClause[] }
  export interface PolicyDoc {
    pageId: string; title: string; spaceKey: string;
    versions: PolicyVersion[];                 // ascending; last = current
    capabilityGrants: Record<string, string[]>; // "D+:<tag>" -> groups holding it
  }
  export interface LabelSet { secrecy: string[]; integrity: string[] }
  export interface Approval {
    approver: string; group: string; approvedAt: string;
    policyVersion: number;                     // version current when approved
    capabilities: string[];                    // "D+:<tag>" | "D-:<tag>"
  }
  export interface ApprovalRequest {
    key: string; title: string; product: 'jira' | 'jsm';
    requester: { displayName: string; team: string };
    payload: Record<string, Scalar>;
    citedClauseIds: string[];
    labels: LabelSet;                          // labels the payload carries
    destination: LabelSet;                     // labels the release target requires/accepts
    approvals: Approval[];
  }
  export interface ClauseWitness {
    clauseId: string; field: string; op: ClauseOp;
    expected: Scalar; actual: Scalar | null; anchor: string; endorsed: boolean;
  }
  export interface VerificationReport {
    key: string;
    verdict: Verdict;
    difcProof: { ok: boolean; missingPlus: string[]; missingMinus: string[]; eligibleGroups: string[] };
    policyDiffProof: { ok: boolean; witnesses: ClauseWitness[]; shadowedClauseIds: string[] };
    honeyReport: { tripped: boolean; retiredClauseIds: string[] };
    stalenessProof: { approvedVersion: number; currentVersion: number; approvedDigest: string;
                      currentDigest: string; stale: boolean; earlyCutoff: boolean };
    latencyMs: number;
    fallbackUsed: boolean;
    source: 'live-atlassian' | 'recorded-run';   // UI labels: "Live Atlassian" | "Recorded Run"
  }
  export interface Scenario { id: string; narrative: string; request: ApprovalRequest; policy: PolicyDoc; expectedVerdict: Verdict }
  export interface SeedFile { schemaVersion: 1; scenarios: Scenario[] }
  ```
- **Kernel API:** `verify(request, policy, opts?: { fallbackUsed?: boolean }) => Promise<VerificationReport>`. `source` is `'recorded-run'` iff `fallbackUsed`.
  - **Verdict precedence:**
    1. `unverified` if the policy has no versions or the request has no approvals (CP1 review ruling).
    2. `blocked` if `!difcProof.ok || honeyReport.tripped || witnesses.some(w => !w.endorsed)`. A violated clause with no `escalation` tag can never be endorsed.
    3. `stale` if `stalenessProof.stale`.
    4. `blocked` if `!difcProof.ok` only because required override tags have no holder on the policy (`difcProof.unassignedPlus`, flagged as "no override approver set on the policy"). Fail closed: such a ticket never reaches `verified`.
    5. Otherwise `verified`.
  - Rule 2's `!difcProof.ok` covers every missing tag that has at least one listed holder; unassigned tags are deferred to rule 4 so an outdated approval still reads `stale`.
  - `policyDiffProof.ok` is `witnesses.length === 0`. A witness is `endorsed` when an approver holds `D+:<clause.escalation>`.
  - Staleness compares the **oldest** approval's `policyVersion` against the current version.
- **Live Adapter (CP2, frozen mapping so seed and live share one contract):**
  - **Request:**
    - `payload`: the Jira description table with header `Field | Value`.
    - `citedClauseIds`: tokens matching `Cites: <id>[, <id>]`.
    - `labels`: issue labels `sec:<tag>` and `int:<tag>`.
    - `destination`: same format, declared on the policy page's `Release target` table.
  - **Policy:**
    - The first Confluence page link in the issue.
    - Clause table columns: `Clause | Field | Operator | Value | Escalation | Section`, matched by header name (`Escalation` and `Section` optional).
    - Versions come from Confluence page version history.
  - **Approvals:**
    - Jira comments that are a standalone `Approved` (optionally followed by `.`/`!`/`,`/`:`/`;`/dash/new line and notes). The comment author is the approver. Each author's latest `Approved` or `Revoked`/`Rejected`/`Withdrawn`/`Not approved` comment is their one decision (CP3 P0, HANDOFF 2026-12-16).
    - `policyVersion` is the page version current at comment time.
  - **Capabilities (no admin setup):**
    - The policy page carries a `Capability | Holders` table. A `Holders` cell contains Confluence @mentions, which store `accountId`.
    - An approver holds a capability iff the approver's `accountId` is mentioned in its row, except that the issue reporter's approval never carries escalation-tag capabilities (no self-endorsed overrides; CP3 P0, HANDOFF 2026-12-16).
    - `capabilityGrants` maps each capability to the holders' display names. `eligibleGroups` then lists those names, or team names in seed.
    - No Atlassian groups and no user/group scopes are involved.
  - **Normalization (adapter, before `verify()` and before the digest):**
    - Trim cells and strip `,`, `$`, `USD`, and `%`. A cell that then parses as a finite number becomes a `number`; otherwise it stays a trimmed string.
    - **Kernel rules (seed and live):**
      - A payload field the clause references but the payload lacks gives `actual: null` and **violates** the clause.
      - An ordering op (`<`, `<=`, `>`, `>=`) where either side is not a number **violates** the clause.
  - **Judge setup:**
    - `README.md` ships a copy-paste policy page (clause + capability tables) and 3 issue templates. Provisioned sites need no admin steps.
    - Stretch (CP2 cut line): a one-click "Install sample policy" action.
- **Worker 1 (Backend / Forge):**
  - **Owns:** `src/` (Forge handlers, **event override of the kit default**), `lib/`, `backend/`, `api/`, `server/`, `app/api/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`.
  - **Builds:** the kernel, resolvers, Rovo agent/action, live adapter, and the CP1 capability probe.
- **Worker 2 (Frontend):**
  - **Owns:** `frontend/` only (incl. `frontend/package.json` + lockfile). `components/` and `app/` are unused. Do not create `src/` at the repo root.
  - **Builds:** the issue panel UI, local Demo Mode, stage pills, Mélange / VSUP / Sketchy (Scented stretch).
- **Worker 3 (QA & Docs):**
  - **Owns:** `seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate `.github/workflows/*.yml`, `docs/assets/`, `README.md`.
  - **Builds:** the 5 fictional scenarios (`FIN-408`, `SUP-219`, `MKT-114`, `OPS-307`, `HR-088`), smoke and contract tests, the bench regenerator (`scripts/app/bench.ts --check`, CP2), Quickstart, screenshots, the README, and judge install instructions.
- **Unowned kit harness (edits must pass `bash scripts/test-gate.sh`):** `scripts/{verify.sh,guard-check.py,turn-snapshot.py,kickoff.sh,test-gate.sh,cleanup-for-submit.sh}`, `scripts/*.txt`, `.github/workflows/verify.yml`.
- **Gate script names:** `verify.sh` runs `typecheck`, `build` (full gate only), and `test:smoke` in `.` and `frontend/`.
  - **Root:** `typecheck`, `test:smoke`.
  - **`frontend/`:** `typecheck`, `build`.
- **Secret patterns:** Atlassian API tokens (`ATATT3…`, used by `forge login` / `FORGE_API_TOKEN`) are added to `scripts/secret-patterns.txt` + `scripts/secret-prefixes.txt`.

## 5. Explicit Non-Goals (Cut Before Building)
- [ ] No Teamwork Graph integration, no Marketplace listing or paid licensing (preserves the sharing link), no `@forge/llm` or external LLM.
- [ ] No hosted standalone site. Demo Mode is local only and must never be presented as the judged app.
- [ ] No custom auth. Forge user context only.
- [ ] No generic ticket summarizer, "chat with Confluence" RAG bot, dashboard, or PRD generator.
- [ ] No Forge SQL. Forge KVS only if caching is ever needed.
- [ ] No real company names, real people, or trademarks in UI, seed, or video.
