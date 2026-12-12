# 5-Labors Gamified Setup

Endowed Progress (`L0 Vault Key Forged`) starts the organizer at `100 / 850 XP` (`12%`), advances through `L1..L5` (`100 + 100 + 150 + 200 + 150 + 150 = 850 XP`), and crowns `Treasury Titan`.

```mermaid
flowchart LR
  L0["L0: Vault Key Forged (100 XP)"] --> L1["L1: Forge Topic & Repo (+100 XP)"]
  L1 --> L2["L2: Pair 13+ AI & Discover PR (+150 XP)"]
  L2 --> L3["L3: Raise $0 Cloudflare Edge (+200 XP)"]
  L3 --> L4["L4 Boss: Sever 3-Head Hydra (+150 XP)"]
  L4 --> L5["L5: Crown Treasury Titan (+150 XP · 850 Total)"]
```

| Stage | Title (`desktop/src/quests.ts`) | XP | Action |
| --- | --- | --- | --- |
| **L0** | `Vault Key Forged` | `100 XP` | Permanent endowed entry (`12%`) |
| **L1** | `Forge Topic & Repo` | `+100 XP` | Set community slug, custom topic, vault mode |
| **L2** | `Pair 13+ AI & Discover PR` | `+150 XP` | Generate client-aware configs and discovery PR |
| **L3** | `Raise $0 Cloudflare Edge` | `+200 XP` | Loopback PKCE sign-in + deploy Worker + D1 (`0001..0003`) |
| **L4 Boss** | `Sever 3-Head Hydra` | `+150 XP` | Pass Card-Trap, HTTPS Freshness, and `/mcp` Probe (`Aegis Seal`) |
| **L5** | `Crown Treasury Titan` | `+150 XP` | Publish live Hub + Savings Vault HUD (`850 / 850 XP`) |
