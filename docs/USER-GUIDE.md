# SignetGate — User Guide

For finance controllers, support leads, HR ops and Jira admins. SignetGate checks every Jira `Approved` comment against the governing Confluence policy and its revision history. It makes no external calls and uses no LLM for the verdict. Setup and agent instructions are in the [README](../README.md); configuration details are in the [Implementation Guide](IMPLEMENTATION-GUIDE.md).

## 1. Install and allow access
1. Install SignetGate into Jira **and** Confluence from the Forge installation link on the Devpost page.
2. Open any Jira issue → **••• / Apps → SignetGate** and accept **Allow access** once. The Details sidebar then shows a **Policy Gate** lozenge.

## 2. Write the policy (Confluence)
A policy page needs a clause table. Two more tables are optional but needed for overrides.

| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T-4.2 | amount_usd | <= | $15,000,000 | treasury-principal-override | 4-2-interest-wire-ceiling |

| Capability | Holders |
| :--- | :--- |
| D+:treasury-interest-release | @approver-one, @approver-two |
| D+:treasury-principal-override | Treasury Principal Committee |

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:treasury-confidential |
| Integrity | int:treasury-interest-release |

- **List at least two `@mention` holders for every integrity override** (the Treasury and PTO pages do). Only an `@mention` grants a capability. Plain text only names who to escalate to.
- **Strict Maker-Checker:** the ticket reporter is removed from the eligible holders. If the reporter is the only holder, nobody can grant the override. A second, independent holder avoids that.
- A capability the policy requires (via `Release target → Integrity` or an `Escalation` tag) but lists no holder for is a **policy discrepancy**, not a missing sign-off. See section 6.

## 3. Link the policy to a Jira issue
On an unlinked issue pick a preset (**Finance: Wire Cap**, **Support: Retired Rule v1→v2**, **HR: Typo-Safe Edit**) and click **Create & link live policy**, or search and link an existing page. Add the ticket values as a `Field | Value` table or `key: value` lines (for example `amount_usd: $12,000,000`) and optionally `Cites: T-4.2`.

## 4. Approve
Comment `Approved` from a **second Jira account**. A reporter's own `Approved` is rejected (the ticket stays **Unverified**). Each person's latest `Approved` / `Revoked` comment counts. Click **Refresh** in the panel.

## 5. Read the verdict
| Verdict | Meaning | What to do |
| :--- | :--- | :--- |
| **Verified** | Rules pass, approvers hold the needed overrides, and the sign-off matches the current policy | Release |
| **Blocked** | A rule is broken, a retired rule is cited, an override or clearance is missing, or dual-control quorum isn't met | Fix the ticket or get the named approver group |
| **Stale** | The numbers pass but the sign-off predates a rule change | Approve again |
| **Unverified** | No valid approval yet (including reporter self-approval) | Get an independent approval |

A typo-only edit to the policy prose keeps **Verified**. Editing a rule, `Capability | Holders`, `Release target` or a payload field invalidates earlier sign-offs.

**What-if simulator:** drag the slider or click **Test limit** to see where the verdict flips, without editing Jira. On `FIN-1`, the what-if at `$7,800,000` reads **Blocked** while the policy lists no usable override holder and **Verified** once an independent holder has approved.

**Panel extras:** side-by-side policy-vs-ticket view, a copyable escalation brief, **Post audit receipt** (tamper-evident; the receipt is stored in app-private Forge storage, not on the issue), and SHA-256 policy and payload proofs.

**Guided Tour:** opt-in. Click **Tour** in the panel header for the 4-step walkthrough.

## 6. "No override approver set on the policy"
This message means a required override has no holder the policy can resolve (none listed, or only the reporter). The ticket is never shown as **Verified** in that case. A stale sign-off still shows **Stale**.
**Fix:** on the Confluence policy page, add at least one `@mention` (a different person from the reporter) to the matching `D+:<tag>` row in `Capability | Holders`, publish, then **Refresh**.

## 7. Confluence byline and workflow gate
- **SignetGate Policy** in the page byline lists the Jira issues the page governs, shadowed rules and rule-change vs. typo diffs.
- Add **SignetGate Policy Gate Validator** to a release transition in **Project settings → Workflows** to block the transition unless the issue is **Verified**.
- Add `Governance | dual-control` to `Release target` to require 2 distinct approvers.

## 8. Ask Rovo
Open **Ask Rovo → SignetGate Auditor** and try: *"Can this issue be released?"*, *"What is the max safe value on this issue without an override?"*, *"Audit the open issues in this project for policy violations"*, *"Post a SignetGate audit stamp on this issue"* (Rovo asks you to confirm before anything is written).

## 9. Troubleshooting
| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| **Recorded Run** badge | No linked policy, no permission, or the 10s deadline passed. The reason is shown | Link a policy or allow access, then Refresh |
| Stays **Unverified** | Approval came from the reporter | Use a second account |
| Policy in a personal space | Personal (`~`) spaces can't govern approvals | Move it to a shared space |
| **Blocked** with a clearance named | A `sec:` label needs a `D-:` holder | Add the holder or remove the label |
