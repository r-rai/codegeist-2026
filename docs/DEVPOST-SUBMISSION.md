# SignetGate — Devpost Submission Copy

**Forge Installation Link:** *[Insert Production Developer Console Sharing Link before final submit]*
**Demo Video (YouTube):** *[Insert Public YouTube URL < 5:00 before final submit]*
**Category:** Apps for Business Teams · **Bonus Prize:** Best Agents (Rovo)

---

## Elevator Pitch
A \$12 million interest wire in Jira looks green with an `Approved` comment—twenty minutes after Treasury lowered the Confluence policy cap to \$7.8 million. **SignetGate** verifies Jira approvals live against their governing Confluence policy page and its revision history right inside the Jira sidebar and Atlassian Rovo, flagging stale or unendorsed releases before money or data moves.

---

## What It Does (Before vs. After)
- **Before:** Approvals are static Jira comments. Teams rubber-stamp releases even after Confluence limits tighten, cited rules are retired, or required override leads never signed.
- **After:** SignetGate compares the Jira ticket against the live Confluence policy in under 1 millisecond, displays an interactive side-by-side policy delta, lets leads simulate safe limits, and drafts the exact escalation brief naming who must approve.

---

## How We Built It & Why It Fits Codegeist

### 1. Technological Implementation (20%)
SignetGate runs a pure, zero-dependency TypeScript verification kernel inside Atlassian Forge (`nodejs22.x`) using `api.asUser()` with zero external network egress (`permissions.external.fetch` omitted). It hydrates Jira issue fields (supporting both `Field | Value` tables and forgiving `key: value` lines), remote/description Confluence links, and Confluence page version history within a strict `10s` deadline, reproducing `5/5` benchmark scenarios (`0.125 ms` p50 / `0.215 ms` p95 kernel latency in `docs/assets/bench.json`) with `$0` product LLM spend.

### 2. Design (20%)
Designed **sidebar-first** for Jira’s narrow issue panel (`~360px` up to `1440x900` desktop) using Atlassian’s neutral palette and high-contrast semantic verdict cards. Instead of burying business users in academic jargon or telemetry clutter, primary cards show plain-language verdicts, side-by-side policy deltas, a live interactive **What-if simulator**, and a collapsible **Technical proof** drawer for SHA-256 policy digests.

### 3. Potential Impact (20%)
Finance, HR, and Support teams use Jira and Confluence together every day, yet approvals silently drift from updated SOPs. SignetGate catches policy-breaking wires and unauthorized refunds before release without adding external SaaS dependencies, extra databases, or alert fatigue—prose-only typo fixes in Confluence keep valid approvals green automatically.

### 4. Innovation / Idea (20%)
SignetGate treats Confluence policy revisions as verifiable contracts rather than text blobs for an LLM to guess at:
- **Semantic Policy Digests:** Hashes only active rule tuples `(id, field, op, value)` so Confluence typo fixes trigger early cutoff instead of noisy false-stale alerts.
- **Retired-Rule Traps:** Clauses removed from earlier Confluence versions automatically become trap constraints that flag tickets citing obsolete policies.
- **Authority & Capability Endorsement:** Distinguishes plain-text escalation committees from `@mention` sign-offs so only authorized approvers endorse rule overrides.

### 5. Presentation & Best Agents Bonus (20% + Bonus)
The same deterministic kernel powers both the Jira issue panel and our **`SignetGate Auditor` Rovo agent** (`rovo:agent` + `rovo:action` `verify-approval`). Users can ask Rovo to triage multiple Jira issues at once and draft escalation briefs grounded verbatim in the kernel's policy proof.

---

## Judge 60-Second Setup Instructions
1. Install SignetGate into Jira and Confluence using the Forge installation link above and, the first time you open the SignetGate panel, accept the **Allow access** prompt if Jira shows one.
2. On an unconfigured issue, SignetGate opens in **Recorded Run** mode with a **60-second live setup template** card: click **Copy Confluence policy table** to paste a ready-made policy into Confluence, then click **Copy Jira fields** to paste plain `key: value` fields + your Confluence page URL into the Jira issue.
3. Post the comment `Approved` and click **Refresh** in SignetGate to see live Atlassian verification immediately.
4. For Rovo triage, open **Ask Rovo → SignetGate Auditor** and ask: *"Can this issue be released?"*
