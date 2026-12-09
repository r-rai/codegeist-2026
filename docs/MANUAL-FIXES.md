# Manual Fixes Log

Hand edits to generated or captured artifacts. Each line says what changed, why, and how to regenerate.

- **2026-12-09 · `docs/probes/cp2-adf/*.json`, `docs/probes/cp2-live-probe.json` (CP2 step 1):** captured from the `probeCapabilities` Forge log lines on dev-site issue `FIN-1`. A one-off scrub script then replaced the dev-site account display names, account IDs (plain and URL-encoded), and time zone with fictional values (`Kofi Mensah`, `Halvard Lindqvist`, `Africa/Accra`). It also dropped the `emailAddress` and `avatarUrls` keys. No structural field or policy/issue content was changed. To regenerate: click **Probe Live APIs** in the panel, then run `forge logs -e development` and re-scrub.
