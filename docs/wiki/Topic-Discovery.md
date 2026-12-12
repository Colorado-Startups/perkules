# Topic Discovery

Any user-entered topic (`"GPU compute grants for open science"`, `"software credits for student clubs"`) compiles into a versioned `topic_blueprints` YAML spec and opens structured discovery PRs.

```mermaid
flowchart LR
  IN["Topic Input + Community Slug"] --> YAML["Blueprint YAML (topic, traps, scoring)"]
  YAML --> PR["Discovery PRs + First-Party HTTPS Sources"]
  PR --> AUDIT["Hydra 3-Head Audit"]
  AUDIT --> D1["D1 offers table + /mcp"]
```

| Guard | Rule | Purpose |
| --- | --- | --- |
| **Zero Hardcoded Packs** | `topic` starts clean | Same engine works for any community niche |
| **First-Party HTTPS** | Valid `https://` + `source` + `checked` date | Rejects stale blogs and aggregator spam |
| **Cardless / Trap Filter** | Tracks card-required and auto-bill flags | Surfacing `$0` overage-safe perks first |
| **Zero Private Leaks** | `tools/checks.ts` blocks `cs_*`, secrets, emails | Safe for public OSS repos |
