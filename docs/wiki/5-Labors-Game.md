# 5-Labors Gamified Setup

Endowed Progress (`L0`) starts the organizer at `100 / 850 XP` (`12%`) and finishes with the `3-Head Hydra Boss` (`L4`) before crowning the live hub (`L5`).

```mermaid
flowchart LR
  L0["L0: EndowedForge Entry (+100 XP)"] --> L1["L1: Forge Topic Blueprint (+150 XP)"]
  L1 --> L2["L2: Pair 13+ AI & Discover PRs (+150 XP)"]
  L2 --> L3["L3: $0 Cardless Worker + D1 (+150 XP)"]
  L3 --> L4["L4 Boss: Sever 3-Head Hydra (+200 XP)"]
  L4 --> L5["L5: Treasury Titan Crowned (850 XP)"]
```

| Stage | Action | Reward | Track Behavior |
| --- | --- | --- | --- |
| **L0** | Open app | `100 XP` (`12%`) | Locked permanent endowment |
| **L1** | Set community, custom topic, vault mode | `+150 XP` | Pure topic discovery (zero preset packs) |
| **L2** | Generate 13+ AI Desktop configs / PRs | `+150 XP` | Client-aware JSON / TOML / YAML |
| **L3** | PKCE sign-in + deploy Worker + D1 | `+150 XP` | Idempotent `0001..0003` SQL |
| **L4 Boss** | Sever Card-Trap, HTTPS Freshness, `/mcp` Probe heads | `+200 XP` + `Aegis Seal` | Required gate before crown |
| **L5** | Publish live Hub + Savings Vault HUD | `850 / 850 XP` (`Treasury Titan`) | Live URL + read-only `/mcp` |
