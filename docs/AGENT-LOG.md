# Agent Usage, Spend & Milestone Log

Append-only history for checkpoint `/usage` quota snapshots, product LLM spend, and milestone reviews. Keep `docs/HANDOFF.md` as the compact rolling baton (<60 lines) and record durable logs here.

## Checkpoint Quota Log (`/usage` — 5h & Weekly)

Log Claude Pro `/usage` (5h session % and weekly %) and Antigravity quota notes at every checkpoint (`CP0`–`CP4`) so high-intensity sprints have early cap warnings.

| Checkpoint | Timestamp | Claude 5h % | Claude Weekly % | Model / Mode | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| CP0 | — | — | — | `opus` / `sonnet` | Initial kickoff & SPEC review |

## Product LLM Spend Ledger

Track all product/pipeline LLM calls against the cap approved in `docs/SPEC.md` §3 and active `docs/plans/*.md` work orders.

| Timestamp | Provider / Model | Work Order / Stage | Requests / Tokens | Est. Cost (USD) | Cap Remaining |
| :--- | :--- | :--- | :--- | :--- | :--- |
| — | — | — | — | — | — |

## Milestone & Review History

- **[CP0]:** Repository initialized from `hackathon-agent-kit`.
- **[CP0 - 2026-12-09]:** Cleanly bootstrapped `/home/ravi/hackathons/codegeist-2026` (`--format multiday --deliverable web-live-url`; `test-gate.sh` 269/269 PASS). Completed 3-scout live research recon (HCI/Perceptual, Systems/Verification, Codegeist History & Forge Limits). Locked Merge B (**SignetGate** — Business Teams primary track + Best Agents, Best Atlassian MCP, Best Teamwork Graph bonus tracks). Sequence: local Demo Mode + Forge scaffold first, then wire Forge deploy once Atlassian Cloud Developer site is ready.
