# SignetGate — Devpost Submission Copy

**Forge Installation Link:** *[Insert Production Developer Console Sharing Link before final submit]*
**Demo Video (YouTube):** *[Insert Public YouTube URL < 5:00 before final submit]*
**Category:** Apps for Business Teams · **Bonus Prize:** Best Agents (Rovo)

---

## Inspiration
A $12 million interest wire in Jira looks green with an `Approved` comment twenty minutes after Treasury lowered the Confluence policy cap to $7.8 million. Approvals in Jira are static text, so nobody notices when the governing policy shifts underneath them. **SignetGate** verifies Jira approvals live against their linked Confluence policy page and revision history inside the Jira sidebar and Atlassian Rovo before money or data moves.

---

## What It Does
- **Before:** Approvals are static Jira comments. Teams rubber-stamp releases even after Confluence limits tighten, cited rules are retired, or required override leads never signed.
- **After:** SignetGate checks the Jira ticket against the live Confluence policy in under 1 millisecond, displays side-by-side policy deltas, lets leads preview safe thresholds, and drafts an escalation brief naming who can approve.

---

## How We Built It
SignetGate runs a pure, zero-dependency TypeScript verification kernel inside Atlassian Forge (`nodejs22.x`) using `api.asUser()` with no external network egress (`permissions.external.fetch` omitted). It hydrates Jira issue fields (supporting both `Field | Value` tables and `key: value` lines), remote or description Confluence links, and Confluence page version history within a `10s` deadline. Across our benchmark suite, it reproduces `5/5` scenarios at `0.125 ms` p50 / `0.215 ms` p95 kernel latency (`docs/assets/bench.json`) with `$0` product LLM spend.

The UI is built **sidebar-first** for Jira's narrow issue panel (`~360px` up to `1440x900` desktop) using Atlassian's neutral palette and high-contrast semantic verdict cards. Primary cards lead with plain-language verdicts, side-by-side rule deltas, a read-only **What-if simulator**, and a collapsible **Technical proof** drawer for SHA-256 policy digests.

---

## What Makes It Different
SignetGate treats Confluence policy revisions as verifiable contracts rather than text blobs for an LLM to guess at:
- **Semantic Policy Digests:** Hashes only active rule tuples `(id, field, op, value)` so Confluence typo fixes stay valid instead of triggering false-stale alerts.
- **Retired-Rule Traps:** Clauses removed from earlier Confluence versions become trap constraints that flag tickets citing obsolete policies.
- **Authority & Capability Endorsement:** Distinguishes plain-text escalation committees from `@mention` sign-offs so only authorized approvers endorse rule overrides.

Finance, HR, and Support teams already live in Jira and Confluence, so SignetGate catches policy-breaking wires and unauthorized refunds before release without external databases or third-party SaaS dependencies.

---

## Best Agents Bonus (Rovo)
The same deterministic kernel powers both the Jira issue panel and the **`SignetGate Auditor` Rovo agent** (`rovo:agent` + `rovo:action` `verify-approval`). Users can ask Rovo to triage multiple Jira issues at once and draft escalation briefs grounded verbatim in the kernel's policy proof.

---

## Judge 60-Second Setup Instructions
1. Install SignetGate into Jira and Confluence using the Forge installation link above and, the first time you open the SignetGate panel, accept the **Allow access** prompt if Jira shows one.
2. On an unconfigured issue, SignetGate opens in **Recorded Run** mode with a **Live setup template** card: click **Copy Confluence policy table** to paste a sample policy into Confluence, then click **Copy Jira fields** to paste `key: value` fields and your Confluence page URL into the Jira issue.
3. Post the comment `Approved` and click **Refresh** in SignetGate to see live Atlassian verification immediately.
4. For Rovo triage, open **Ask Rovo → SignetGate Auditor** and ask: *"Can this issue be released?"*
