# Topic Discovery

Any user-entered topic (`"GPU compute grants for open science"`, `"software credits for student clubs"`) compiles into `blueprints/perkules.yaml` and opens structured discovery PRs before landing in the D1 `perks` table.

```mermaid
flowchart LR
  IN["Topic Input + Community Slug"] --> YAML["blueprints/perkules.yaml"]
  YAML --> PR["Discovery PRs (applyUrl / sourceUrl / checkedAt)"]
  PR --> VER["scripts/discover_verify.ts + Hydra Boss"]
  VER --> D1["D1 perks Table + /mcp"]
```

| Guard | Enforced By | Purpose |
| --- | --- | --- |
| **Zero Hardcoded Packs** | `desktop/src/quests.ts` | Custom topic starts blank so every community fits |
| **First-Party HTTPS & Freshness** | `scripts/discover_verify.ts` | Validates `applyUrl` / `sourceUrl`, `checkedAt`, and safe `redemptionCode` |
| **Boundary & Privacy Lint** | `tools/checks.ts` | Blocks `cs_*`, `evidence`, private emails, em/en dashes |
| **Secret Scanning** | `tools/secret_scan.sh` (`gitleaks`) | Refuses tokens and credentials before push or merge |
