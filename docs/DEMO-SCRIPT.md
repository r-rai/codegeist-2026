# SignetGate — 120s Story Demo Script (+ 35s Judge Quick-Install)

> **Total Runtime:** `2:35` (`120s` core story + `35s` judge walkthrough — well under Codegeist's `5:00` limit)
> **Headline Numbers Spoken (Max 3):** **`$12M vs $7.8M`**, **`<1 ms` kernel**, **`$0` LLM spend** (full `5/5` + `179/179` metrics in `README.md`)
> **Framing & Audio:** `1.75×` zoomed capture on the Confluence policy table, Jira Details `Policy Gate` lozenge, SignetGate sidebar, and Rovo Chat; clear spoken voiceover with English captions. No third-party trademarks or copyrighted music.

---

## Pre-Recording 60-Second Reset
1. Log into the demo Jira + Confluence site using **fictional-named accounts only** (never personal account names).
2. Confirm **`FIN-1`** (`amount_usd: $12,000,000`, `Approved` comment present) links to **Meridian Treasury — Wire Release SOP** with `T-4.2` temporarily set to **`$15,000,000`**. **After publishing that edit, delete the old `Approved` comment and post a fresh `Approved`.** An approval older than the current rule version reads **Stale**, not Verified.
3. Open FIN-1, FIN-2 and FIN-3 in Jira once. A live verify indexes each issue against its policy page, which is what puts it in the Confluence byline's blast radius.
4. Confirm **`FIN-2`** cites retired clause `B-2.1-r3` (**Blocked**, retired policy rule), **`FIN-3`** links to a typo-fixed v2 HR policy (**Verified**, text edit only), and **`FIN-4`** has no linked Confluence page (**Recorded Run** + setup card).

---

## Core 120-Second Story Beats

| Time | Zoomed Visual & Screen Action | Spoken Voiceover | Words |
| :--- | :--- | :--- | :---: |
| **`0:00–0:18`**<br>**The $12M Hook & Two-Way Gate** | **Start on `FIN-1` (`Approved` comment + green `Verified` lozenge).** Quick cut to Confluence **Meridian Treasury SOP**: edit `T-4.2` from `$15,000,000` down to **`$7,800,000`**, click **Publish**, and click **`SignetGate Policy`** right in the Confluence byline—showing **`FIN-1: Blocked`** in Linked Jira Blast Radius! | "For treasury teams: Jira still shows green 'Approved' sign-off on this twelve-million-dollar wire—even though Treasury just cut the Confluence ceiling to seven point eight million. Right inside Confluence, SignetGate immediately flags the Jira ticket this edit just broke." | 37 |
| **`0:18–0:46`**<br>**Live Flip, Simulator & Audit Stamp** | **Switch to `FIN-1` (`1.75×` zoom on Jira Details lozenge + panel).** Show red **`Blocked`** lozenge in Jira Details, click **Refresh** in SignetGate panel. Highlight **`T-4.2`** (`<= $7,800,000` vs `$12,000,000`, `+$4,200,000 over`) and **`Who can approve: Treasury Principal Committee`**. Click **`Test limit ($7,800,000)`** (`Blocked → Stale`), then **Reset** and click **`Copy escalation brief`**. | "Back in Jira, the Policy Gate badge turns Blocked. SignetGate places the Confluence rule directly beside the ticket amount, names the exact committee needed to override it, and lets leads test safe thresholds—at seven point eight million the math passes, yet stays Stale because old sign-offs must re-approve." | 48 |
| **`0:46–1:12`**<br>**Retired Rules & No Alert Fatigue** | **Switch to `FIN-2` (`1.75×` zoom).** Show **`Blocked`** + **`Retired policy rule cited: B-2.1-r3`**. **Switch to `FIN-3`.** Show **`Verified`** + **`text edit only: rules unchanged, approval stays valid`**. | "Two other ways audits break: on FIN-2, someone cited a retired refund rule, and SignetGate blocks it automatically. On FIN-3, HR fixed two typos in Confluence—SignetGate sees the rules didn't change and keeps the approval green with zero false alarms." | 42 |
| **`1:12–1:42`**<br>**4-Action Rovo Governance** | **Zoom `1.6×` on Rovo Chat (`SignetGate Auditor`).** Ask: *"Audit project FIN, check the max safe wire on FIN-1, and post an audit stamp on FIN-1."* Show `audit-policy-impact` + `simulate-what-if` (`$7.8M`) tables, then click Rovo's native **Confirm** button on `post-audit-stamp`—cut `3s` to the live SHA-256 **SignetGate Audit Stamp** comment appearing in Jira! | "Ask Atlassian Rovo to audit the whole FIN queue, compute the max safe wire, and stamp the ticket. Packaged as a reusable Rovo skill any agent can invoke, SignetGate runs under one millisecond inside Forge—with zero external egress, zero math hallucinations, and human-confirmed Jira audit stamps." | 46 |
| **`1:42–2:00`**<br>**Zero-Egress Close on Live Proof** | **Show `Technical proof` drawer open on `FIN-1`** (`SHA-256` digests, `<1 ms` kernel check, zero external network egress) and close cleanly on the red **`Blocked`** lozenge + Jira Audit Stamp comment. | "Every verdict carries a SHA-256 digest of the exact policy rules it checked, runs completely inside Atlassian Forge with zero external servers, and keeps $0 product LLM cost. SignetGate: never release money or data on an outdated Jira approval." | 33 |

---

## Judge Quick-Install Walkthrough (`2:00–2:35`)

| Time | Visual & Screen Action | Spoken Voiceover | Words |
| :--- | :--- | :--- | :---: |
| **`2:00–2:35`**<br>**Fresh-Site Setup** | Show the **Forge installation link**, install into a clean Jira + Confluence site, click **`Allow access`** once, open SignetGate on an unlinked issue **`FIN-4`** (showing the **`Recorded Run`** badge + 3-team preset picker: Finance, Support `v1→v2`, HR), click **`Create & link live policy`**, comment `Approved` from a **second Jira account** (strict Maker-Checker rejects self-approvals), and click **Refresh** to see live **Blocked** (`+$4.2M` overage). | "Want to test SignetGate on a blank site? Install from our Forge link, allow access once, pick Finance, Support retired-rule, or HR typo-safe, and click Create and link live policy. Comment 'Approved' from a second account, hit Refresh, and watch SignetGate enforce your live Confluence rules immediately." | 47 |

---

## Wording & Compliance Guardrails
- Always qualify `<1 ms` as **kernel latency** (live Atlassian REST hydration adds ~0.5–1s inside the 10s budget).
- Make no MCP server claim (the Rovo integration is `rovo:agent` + `rovo:skill` + 4 `action`s).
- Keep the **`Recorded Run`** badge clearly in frame whenever showing `FIN-4` or local Demo Mode footage.
