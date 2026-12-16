# Architecture

Pure TypeScript modules (`mcp/core.ts`, `mcp/surfaces.ts`, `worker/src/*.ts`, `desktop/src/*.ts`) bundled via `scripts/emit-worker.ts` -> `dist/worker.mjs` and `scripts/build-desktop.ts` -> `desktop/ui/` inside a thin Tauri 2 shell (`desktop/src-tauri/`).

```mermaid
flowchart TB
  subgraph Core["TypeScript Core & Schemas"]
    SC["schemas/perkules.config.schema.json"]
    MCPMOD["mcp/core.ts + mcp/surfaces.ts"]
    WK["worker/src/*.ts -> scripts/emit-worker.ts -> dist/worker.mjs"]
    DT["desktop/src/*.ts -> scripts/build-desktop.ts -> desktop/ui/"]
  end
  subgraph Rust["Thin Tauri 2 Shell (desktop/src-tauri)"]
    OA["oauth.rs: 127.0.0.1:0 loopback PKCE OAuth"]
    LB["lib.rs: OS Keyring token storage + Tauri commands"]
    CF["cloudflare.rs: D1 migrations 0001..0003 + Worker deploy"]
    BD["bundle.rs: 13+ AI Desktop config export"]
  end
  subgraph Edge["Customer $0 Edge"]
    W["Cloudflare Worker (workers.dev)"]
    D1["Cloudflare D1 (perks, perk_claims, freshness_runs, hub_config, d1_migrations)"]
  end
  Core --> Rust --> Edge
```

| Layer | Runtime | Responsibility | Billing Guard |
| --- | --- | --- | --- |
| **Edge API & UI** | Cloudflare Worker (`nodejs_compat`) | HTML catalog (`/, /perks/<id>`), JSON API (`/api/perks`, `/api/match`), `/mcp` (`server/discover`, `initialize`, `ping`, `tools/list`, `tools/call`) | `$0` free plan, zero R2 bindings |
| **Persistence** | Cloudflare D1 (`DB`) | Tables: `perks`, `perk_claims`, `freshness_runs`, `hub_config`, `d1_migrations` | 5 GB / 5M reads free tier |
| **Desktop** | Tauri 2 (Linux `$0` AppImage / `.deb`; Flatpak planned) | `127.0.0.1:0` loopback PKCE OAuth (`oauth.rs`), deploy (`cloudflare.rs`), AI export (`bundle.rs`) | OS Keyring token storage in `lib.rs` |
