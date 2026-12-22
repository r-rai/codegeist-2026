# SignetGate — Implementation, Configuration & Testing Guide

This guide documents how **SignetGate** is built inside Atlassian Forge, how to configure Confluence policies, Jira fields, workflow validators, and the Rovo agent/skill, and how to test every surface—with screenshots from both offline Demo Mode and live Atlassian Cloud.

For local clone, build, and automated agent setup, see [docs/AGENT-SETUP.md](AGENT-SETUP.md). For the judge quickstart overview, see [README.md](../README.md).

---

## 1. Architecture & Forge Modules (`manifest.yml`)

SignetGate runs entirely on **Atlassian Forge (`nodejs22.x`)** with **zero external egress** (`permissions.external.fetch` is omitted), **zero runtime environment variables**, and **\$0.00 product LLM spend**.

```mermaid
flowchart LR
  JIRA["Jira issue<br/>custom/standard fields, changelog, comments, remote links"] --> H["src/adapter/hydrate.ts<br/>api.asUser(), 10s deadline, PolicyCache"]
  CONF["Confluence policy page<br/>ADF tables + version history"] --> H
  H --> P["src/adapter/parse.ts<br/>SPOOF / TOCTOU / Maker-Checker / currency guards"]
  P --> K["src/engine/index.ts<br/>Zero-dep deterministic verify()"]
  K --> PANEL["jira:issuePanel & jira:issueContext<br/>(frontend/dist Custom UI)"]
  K --> WF["jira:workflowValidator<br/>Transition gate"]
  K --> BYLINE["confluence:contentBylineItem<br/>Blast radius + rule diagnostics"]
  K --> ROVO["rovo:agent + rovo:skill<br/>4 deterministic actions"]
  H -. unlinked / timeout / consent .-> SEED[("seed/demo-data.json<br/>Recorded Run + reason")]
  SEED --> K
```

### Registered Forge Modules

| Module Key | Forge Module Type | Handler / Resource | Purpose |
| :--- | :--- | :--- | :--- |
| `signet-panel` | `jira:issuePanel` | `main` (`frontend/dist`) → `resolver` | Full workspace with verdict card, Mélange fold, What-if simulator, 4-step Guided Tour, Audit Stamp, and technical provenance |
| `signet-context` | `jira:issueContext` | `main` → `resolver` + `context-status-fn` | Always-visible `Policy Gate` lozenge in Jira Details (`Verified`, `Blocked`, `Stale`, `Unverified`, `Setup`, `Allow access`, `No access`, `Unavailable`) |
| `signet-release-validator` | `jira:workflowValidator` | `workflow-validator-fn` | Optional Jira workflow transition gate enforcing live policy compliance before status transitions |
| `signetgate-policy-index` | `jira:entityProperty` | `issue` property `signetgate.pageId` | Indexes linked Confluence page ID on Jira issues so Confluence's byline can query blast radius via JQL across installations |
| `signet-policy-byline` | `confluence:contentBylineItem` | `main` → `resolver` | Shows open-first Jira blast radius, shadowed/orphaned/retired rule diagnostics, and `vN→vM` prose vs. rule diff |
| `signet-auditor` | `rovo:agent` | 4 `action` modules | Conversational compliance co-pilot with anti-injection prompt rules |
| `signet-policy-audit` | `rovo:skill` | `src/skills/signet-policy-audit` | Reusable skill allowing other custom Rovo agents to invoke SignetGate deterministically |

### Declared Scopes (`permissions.scopes`)
- `read:jira-work`, `write:jira-work` — read issues/changelog/comments/remote links; write remote links, optional sample fields, Audit Stamp comments, and the app-owned issue property `signetgate`; Audit Stamp receipts live in app-private Forge KVS (`audit-receipt:<issueKey>`).
- `read:confluence-content.all`, `read:page:confluence`, `write:page:confluence`, `read:space:confluence`, `search:confluence` — read policy pages/version history/rendered mention names (`?body-format=view`), search existing pages via CQL, and create/update sample policy pages on user click.
- `storage:app` — Forge KVS index of `policy-dependents:<pageId>` and `issue-policy:<issueKey>` (stores IDs/keys only; zero personal data — see [PRIVACY.md](../PRIVACY.md)).
- **No external fetch scope** — eligible for **Runs on Atlassian** ([docs/probes/cp3-runs-on-atlassian.txt](probes/cp3-runs-on-atlassian.txt)).

---

## 2. Configuring Confluence Policy Pages

Any Confluence page in a **shared (non-personal) space** can govern Jira approvals. Personal spaces (space keys starting with `~` or `type === "personal"`) **fail closed** and cannot govern tickets.

### A. Policy Clause Table (Required)
Headers are matched by name (case-insensitive). `Escalation` and `Section` are optional (a minimal 4-column table works):

| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T-4.1 | payment_type | == | interest | — | 4-1-payment-classification |
| T-4.2 | amount_usd | <= | $7,800,000 | treasury-principal-override | 4-2-interest-wire-ceiling |

- **Supported operators:** `<=`, `≤`, `<`, `>=`, `≥`, `>`, `==`, `=`, `!=`, `≠`.
- **No-escalation markers:** empty cell, `-`, `—`, `–`, or `none`.
- **Duplicate clause IDs fail closed:** repeating the same `Clause` ID inside one table throws a validation error rather than silently dropping a rule.
- **Historical revisions:** SignetGate fetches up to the latest 20 revisions (`MAX_VERSIONS = 20`) and hashes active `(id, field, op, value, escalation)` tuples plus `Capability | Holders`, `Release target`, and governance rules into a SHA-256 digest.

### B. Capability | Holders Table (Optional, No Admin Groups Needed)

| Capability | Holders |
| :--- | :--- |
| D+:treasury-interest-release | @approver |
| D+:treasury-principal-override | Treasury Principal Committee |

- **Only Confluence `@mentions` grant a capability** (matched by the user's `accountId` against the Jira comment author's `accountId`).
- **Plain text** (e.g., `Treasury Principal Committee`) names who to escalate to without granting override authority—preventing unintended self-overrides.
- **Display-name privacy fallback:** If a mention node omits `attrs.text`, `src/adapter/hydrate.ts` resolves names via `?body-format=view` using existing `read:page:confluence` scope and otherwise prints `Unknown user` (never raw `accountId`).
- **List a second `@mention` holder on override rows.** Maker-Checker removes the reporter from eligible holders; a required override with no remaining holder is reported in `difcProof.unassignedPlus` as "no override approver set on the policy" (verdict `Blocked`, or `Stale` if the approval is outdated; never `Verified`).
- **Capability prefixes:** `D+:<tag>` endorses integrity / escalation overrides; `D-:<tag>` clears secrecy labels (`sec:<tag>`).

### C. Release target | Value Table (Optional, Security & Quorum)

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:treasury-confidential |
| Integrity | int:treasury-interest-release |
| Governance | dual-control |
| Min approvers | 2 |

- **Secrecy / Integrity:** Parsed from `sec:<tag>` and `int:<tag>` tokens.
- **Dual-control / quorum:** `Governance` values matching `dual-control`, `four-eyes`, or `4-eyes` set `minApprovers = 2`. Explicit `Min approvers` or `Quorum` rows accept integers `1`–`20`.
- **Strict Maker-Checker** (`makerChecker: true`) is always enforced—it cannot be turned off.

### D. Value Normalization & Currency Safety (`src/adapter/parse.ts`)
- Strips zero-width spaces, `$`, `USD`, and `%`.
- Strips commas **only** when strictly thousands-grouped (e.g., `$12,000,000` → `12000000`).
- **Comma-decimal guard:** Ambiguous values like `7,5` stay as strings so ordering operators (`<=`, `<`, `>=`, `>`) fail closed instead of mis-parsing as `75`.
- **Non-USD currency guard:** When a ticket defines `currency` (case-insensitive) as anything other than `USD` (e.g., `EUR`, `GBP`), numeric `*_usd` fields are rewritten to `"EUR 12000000"` so non-USD amounts never silently pass a `*_usd` cap.
- **Missing fields fail closed:** A clause referencing a missing payload field yields `actual: null` and counts as a violation.

### E. Ambiguous Multi-Policy Links
If a Jira issue links to **two or more** Confluence pages that both contain a `Clause` table, SignetGate fails closed instead of silently choosing the laxer policy.

---

## 3. Configuring Jira Issues, Fields, Links & Approvals

### A. Payload Field Precedence (`buildIssuePayload`)
Higher sources always win over lower sources (so free-text descriptions cannot spoof structured Jira fields):

1. **Native Jira custom fields (`customfield_*`)** — mapped via `issue.names`, normalized to `snake_case`.
2. **Clause-referenced standard Jira fields** — `priority`, `issue_type`, `status`, `due_date`, `components` (included only when referenced by an active policy clause).
3. **Jira description `Field | Value` table** — empty value cells are ignored (treated as missing).
4. **Plain `key: value` / `key = value` lines** — forgiving onboarding format (ignores reserved keys like `cites`, `url`, `notes`, `summary`, and lines containing URLs).

### B. Linking a Policy to a Jira Issue
Discovery order (`findPageIds`):
1. **Confluence Remote Links** (`Link work item → Confluence page`) — including the 1-click **Create & link live policy** presets (**Finance: Wire Cap**, **Support: Retired Rule `v1→v2`**, **HR: Typo-Safe Edit**) and the in-panel **CQL search picker**.
2. **ADF link marks** inside the Jira description (`https://.../wiki/...` only).
3. **Plain-text Confluence HTTPS URLs** in the description (supports `/pages/<id>`, `?pageId=<id>`, and `/wiki/x/<tiny>` short links).

> **Fresh-site note:** `Create & link live policy` prefers a Confluence space matching the Jira project key and falls back to the first writable non-personal (`global`) Confluence space. It appends sample fields only when the preset's primary field is absent, preserving any existing description text.

### C. Citing Clauses (`Cites:`)
Add a line such as `Cites: T-4.2` (or comma/semicolon-separated IDs).
- If a ticket cites a **retired clause** from an earlier policy version (e.g., `B-2.1-r3`), or satisfies a retired clause while violating the current clause on the same field, the **Honeychecker** trips → `Blocked`.
- Any cited clause ID **absent** from the current policy fails closed → `Blocked` (even if policy history exceeds the 20-version window).

### D. Approval & Revocation Comments
- **Accepted approval:** Opening line starts with standalone `Approved` (optionally followed by `.`, `!`, `,`, `:`, `;`, dash, newline, or benign notes like `"Approved, no concerns"`).
- **Accepted revocation:** Opening or later line starts with `Revoked`, `Rejected`, `Withdrawn`, or `Not approved`.
- **Spoofing guards:**
  - `blockquote` and `codeBlock` ADF nodes are stripped so quoted approvals never count.
  - Negated or conditional wording (`not`, `hold`, `pending`, `conditional`, `do not`, `cannot`, `rejected`, `revoked`, `withdrawn`) rejects the approval while allowing benign phrases (`"no concerns"`, `"nothing pending"`).
- **One decision per author:** Comments are ordered and pinned to policy versions using `max(comment.created, comment.updated)` so editing an old comment cannot backdate an approval.
- **Strict Maker-Checker:** If `comment.author.accountId === issue.fields.reporter.accountId`, the approval is **rejected unconditionally** and stripped from eligible override approvers.
- **Changelog TOCTOU protection:** If the Jira changelog records any edit to `description`, `labels`, remote/issue links, or clause-referenced fields (including `issuetype`, `duedate`, `component`/`components`, `priority`, `status`, or mapped `customfield_*`) *after* an approval timestamp, that approval is invalidated and surfaced in `tamperedApprovers`.

---

## 4. Configuring the Jira Workflow Validator

To block Jira status transitions (e.g., **In Review → Approved / Released**) unless SignetGate verifies live compliance:

1. In Jira, go to **Project settings → Workflows** and click **Edit** on the target workflow.
2. Select the release transition (e.g., **Release** or **Done**), then open **Validators → Add validator**.
3. Choose **SignetGate Policy Gate Validator** (`signet-release-validator`) and click **Add**.
4. **Publish** the workflow draft.

### Validator Behavior (`workflowValidatorHandler` in `src/index.ts`)
- Calls `hydrate(issueKey, api.asUser())` under an `8s` deadline; if `NeedsAuthenticationError` is raised (common in background workflow contexts without user OAuth consent), falls back to `api.asApp()`.
- Returns `{ result: true }` **only** when `report.verdict === "verified"`.
- Returns `{ result: false, errorMessage }` in all other cases (fail closed):

| Condition | Example Block Message |
| :--- | :--- |
| Unlinked / invalid policy | `SignetGate Policy Gate: no Confluence policy page linked.` |
| Zero valid independent approvals | `SignetGate Policy Gate (UNVERIFIED): independent approval required.` |
| Unendorsed clause violation | `SignetGate Policy Gate (BLOCKED): T-4.2.` |
| Retired / unknown rule cited | `SignetGate Policy Gate (BLOCKED): retired rule B-2.1-r3.` |
| Missing DIFC clearance | `SignetGate Policy Gate (BLOCKED): missing capability D-:customer-pii.` |
| Quorum shortfall | `SignetGate Policy Gate (BLOCKED): quorum 1/2.` |
| Stale policy after sign-off | `SignetGate Policy Gate (STALE): policy changed after sign-off.` |

---

## 5. Configuring & Testing the Rovo Agent & Reusable Skill

> **Site requirement:** Rovo (`SignetGate Auditor` and `signet-policy-audit`) requires a **Rovo-enabled Atlassian site** (such as a provisioned Codegeist demo site). The Jira issue panel, Details lozenge, workflow validator, and Confluence byline work on standard Jira + Confluence Cloud sites.

### Available Rovo Actions (`src/rovo.ts`)

| Action Key | Verb | Inputs | What It Does |
| :--- | :--- | :--- | :--- |
| `verify-approval` | `GET` | `issueKey` (required) | Live-verifies one Jira/JSM issue against its Confluence policy; returns formatted currency deltas, missing overrides, retired rules, and `Live Atlassian` / `Recorded Run` source label |
| `simulate-what-if` | `GET` | `issueKey` (required), `field`, `proposedValue` | Deterministically computes the exact passing numeric boundary (when `proposedValue` is omitted) or tests a proposed value—zero LLM math |
| `audit-policy-impact` | `GET` | `target` (required: project key, issue key, or Confluence page ID/URL) | **Project key** (e.g., `FIN` or `FIN_OPS`): triages up to 8 recent issues (never leaks seed verdicts onto unlinked live keys). **Page URL/ID or issue key**: returns semantic diff, shadowed/orphaned/retired rules, and open-first Jira blast radius |
| `post-audit-stamp` | `CREATE` | `issueKey` (required), `note` (optional, max 280 chars) | Re-verifies live (refuses to post on `Recorded Run`) and, after the user clicks Rovo's native **Confirm**, posts a SHA-256 **SignetGate Audit Stamp** comment + stores the receipt in app-private Forge KVS |

### Recommended Rovo Test Prompts
Open **Ask Rovo → SignetGate Auditor** and test each action:
1. `"Can FIN-1 be released?"` → invokes `verify-approval`
2. `"What is the max safe value on this issue without an override?"` → invokes `simulate-what-if`
3. `"Audit the open issues in this project for policy violations"` → invokes `audit-policy-impact`
4. `"Audit <Confluence policy page URL>"` → invokes `audit-policy-impact` (policy diff + blast radius)
5. `"Post a SignetGate audit stamp on this issue"` → invokes `post-audit-stamp` (triggers native Rovo **Confirm** dialog)

To reuse SignetGate inside another custom Rovo agent in Rovo Studio, attach the **`SignetGate Policy Audit`** skill (`signet-policy-audit`, defined in [src/skills/signet-policy-audit/SKILL.md](../src/skills/signet-policy-audit/SKILL.md)).

![Rovo SignetGate Auditor live check on FIN-1](assets/cp2-rovo-live.png)

---

## 6. Visual Application & Agent Testing Walkthrough

### A. Offline Demo Mode (`http://localhost:5173`, `Recorded Run`)
Start locally with `npm --prefix frontend run dev`. All 5 scenarios run the real deterministic kernel (`src/engine/index.ts`) in the browser against `seed/demo-data.json` and carry the **Recorded Run** badge.

#### 1. Opt-In 4-Step Guided Tour (`FIN-408`, `1440×900`)
The tour is opt-in: click the header **`Tour`** button to start it (completion is remembered in `localStorage` key `signetgate.tour.v1`, with an in-memory fallback). It supports `Back`, `Next`, `Skip tour`, `Finish` and `Esc`.

![SignetGate first-time 4-step Guided Tour on FIN-408](assets/cp3-guided-tour.png)

#### 2. Blocked Wire Ceiling, Mélange Fold & What-If Simulator (`FIN-408`, `1440×900`)
Shows 3 human `Approved` comments turning into **Blocked**, the side-by-side policy vs. ticket delta (`T-4.2 <= $7,800,000` vs. `$894,000,000`), eligible committee (`Treasury Principal Committee`), and interactive counterfactual slider.

![SignetGate FIN-408 desktop workspace at 1440x900](assets/redesign-desktop-1440x900.png)

#### 3. Narrow Jira Sidebar Responsiveness (`FIN-408`, `360×844`)
Confirms zero horizontal overflow and readable stacked hierarchy inside a `360px` Jira issue sidebar.

![SignetGate FIN-408 narrow sidebar at 360x844](assets/redesign-sidebar-360x844.png)

#### 4. Retired-Rule Honeychecker (`SUP-219`, `1440×900`)
Demonstrates automatic flagging of superseded policy clause `B-2.1-r3` inside the expanded **Verification details & audit trail** drawer.

![SignetGate SUP-219 retired rule Honeychecker verification](assets/guide-retired-rule-sup219.png)

#### 5. Typo-Safe Early Cutoff & SHA-256 Provenance (`HR-088`, `1440×900`)
Shows a prose/typo edit keeping an approval **Verified** with identical policy digests inside the opt-in **Technical provenance** section.

![SignetGate HR-088 typo-safe early cutoff and SHA-256 provenance](assets/guide-typo-safe-hr088.png)

#### 6. Stale Policy Drift (`MKT-114`, `1440×900`)
Shows a ticket whose numbers still pass current rules, yet remains **Stale** because the sign-off predates a semantic rule change.

![SignetGate MKT-114 stale policy drift detection](assets/guide-stale-mkt114.png)

### B. Live Atlassian Cloud Verification (Two-Way Jira ↔ Confluence)

#### Before → After Live Confluence Policy Edit (`FIN-1`)
Editing `T-4.2` in Confluence from `$15,000,000` down to `$7,800,000` and clicking **Refresh** in Jira flips `FIN-1` live from **Verified** (`v3`) to **Blocked** (`v4`) with no hardcoded data:

| Before (`Live Atlassian`, `v3`, **Verified**) | After (`Live Atlassian`, `v4`, **Blocked**) |
| :---: | :---: |
| ![Live FIN-1 Verified before Confluence edit](assets/cp2-live-before.png) | ![Live FIN-1 Blocked after Confluence edit](assets/cp2-live-after.png) |

#### Confluence Policy Byline (`SignetGate Policy`)
Displays open-first linked Jira blast radius (`FIN-1 ↗: Blocked` with dollar delta), `v4→v5: prose edit only` status badge, and rule diagnostics (shadowed rules, missing approver groups, retired clauses).

![Confluence SignetGate Policy byline on live page](assets/cp3-confluence-byline.png)

---

## 7. Corporate Governance Controls Checklist (How to Verify All 10)

All 10 controls are verified automatically in [tests/smoke/governance.test.ts](../tests/smoke/governance.test.ts):

| # | Control | Where Enforced | How to Test |
| :--- | :--- | :--- | :--- |
| 1 | **Changelog TOCTOU invalidation + Payload SHA-256** | `parse.ts` `latestPayloadEditMs`, `engine/index.ts` `computePayloadDigest` | Edit description/label/clause field after `Approved` comment → approval invalidated |
| 2 | **Full policy SHA-256 digest** | `engine/index.ts` `computePolicyDigest` | Edit `Capability \| Holders`, `Release target`, or `Governance` → digest changes, sign-off goes `Stale` |
| 3 | **Personal-space & multi-policy fail-closed** | `parse.ts` `assemble`, `hydrate.ts` | Link a `~*` Confluence page or two pages with `Clause` tables → fails closed |
| 4 | **`max(created, updated)` comment ordering** | `parse.ts` `effectiveCommentTime` | Edit an older `Approved` comment → re-pinned to current version timestamp |
| 5 | **Strict Maker-Checker + dual-control quorum** | `parse.ts`, `engine/index.ts` | Reporter comments `Approved` → rejected; set `Governance \| dual-control` → requires 2 distinct `accountId`s |
| 6 | **Current-digest override binding** | `engine/index.ts` `currentOverridePlus` | Override signed on `v1` does not endorse a tighter `v2` violation → stays `Blocked` |
| 7 | **Unknown `Cites:` fail-closed + multi-version scan** | `engine/index.ts`, `hydrate.ts` | Add `Cites: OLD-9.9` absent from current policy → Honeychecker trips (`Blocked`) |
| 8 | **Open-first blast radius + `clearPolicyLink`** | `store.ts` `searchLinkedIssuesForPolicy` | Link >8 issues → `Showing X of Y linked`; unlink policy → clears `signetgate` property |
| 9 | **Tamper-evident Audit Stamp + workflow validator** | `service.ts`, `store.ts`, `index.ts` | Edit a posted Audit Stamp comment → `receiptTampered` alert; workflow transition blocked unless `Verified` |
| 10 | **Locale-safe comma & non-USD currency guards** | `parse.ts` `normalize`, `buildIssuePayload` | `"7,5"` stays string (fails closed); `currency: EUR` prevents numeric comparison against `*_usd` cap |

---

## 8. Automated Test Suite Directory (`179/179` Passing)

Generated by `npm run test:report` into [docs/assets/smoke-report.json](assets/smoke-report.json); benchmark parity (`5/5`, 200 runs each) is verified by `npm run bench -- --check` against [docs/assets/bench.json](assets/bench.json).

| Test File | Tests | Scope |
| :--- | :---: | :--- |
| `tests/smoke/adapter.test.ts` | 31 | ADF parsing, approval/revocation spoofing guards, Maker-Checker, create-and-link, security hardening |
| `tests/smoke/hydrate.test.ts` | 33 | Fake Forge client I/O, `10s` deadline, 403/404/429 handling, two-stage lazy `PolicyCache`, multi-link fail-closed |
| `tests/smoke/governance.test.ts` | 20 | Corporate governance controls #1–#10 + regression suite |
| `tests/smoke/engine.test.ts` | 18 | Deterministic kernel, 5 seed verdicts, Adapton/NetPlumber/DIFC/Honeywords, escalation brief |
| `tests/smoke/handlers.test.ts` | 16 | Resolvers, context lozenge, all 4 Rovo actions, preset creation, `PolicyCache`, `FallbackKind` |
| `tests/smoke/presentation.test.ts` | 8 | Plain-language formatting, currency/operator rendering, progressive disclosure |
| `tests/smoke/surface-fallback.test.ts` | 7 | Surface detection (`jira:issuePanel` vs `jira:issueContext`) and typed fallback banners |
| `tests/smoke/a11y-tokens.test.ts` | 8 | WCAG 2.2 contrast tokens (`--border-control`), `forced-colors`, `VerdictIndicator` |
| `tests/smoke/clipboard.test.ts` | 4 | Rich HTML table copy, fallback copy, focus restoration |
| `tests/smoke/deadline.test.ts` | 4 | `withDeadline` resolution, timeout rejection, timer cleanup |
| `tests/smoke/error-recovery.test.ts` | 4 | Consent/timeout/HTTP error translation, HTTPS URL validation, `verificationStateKey` |
| `tests/smoke/policy-audit.test.ts` | 3 | Shared `auditPolicyBlastRadius` and `mapWithConcurrency` |
| `tests/smoke/seed-schema.test.ts` | 2 | `seed/demo-data.json` schema & integrity |
| `tests/smoke/dismissible-alert-focus.test.ts` | 6 | Shared `DismissibleAlert` / `ManualCopyFallback` focus restoration and fallback targets |
| `tests/smoke/io-parallelism.test.ts` | 7 | Concurrent comment/policy prefetch, deferred and batched policy-link writes, fail-closed ordering |
| `tests/smoke/tour.test.ts` | 8 | Opt-in Guided Tour steps, storage-flag resilience, in-memory fallback |
| **Total** | **179** | **All passing (`npm run test:smoke`)** |
