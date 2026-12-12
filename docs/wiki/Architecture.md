# Architecture

Single pure-TypeScript core (`worker/`, `desktop/ui/`, `shared/`) bundled offline via `scripts/emit-worker.ts` into a thin Tauri 2 desktop shell (`desktop/src-tauri/`).

```mermaid
flowchart TB
  subgraph Core["TypeScript Core"]
    SH["shared/: schema + 5-Labor quest state + SSRF guards"]
    WK["worker/: Edge router + HTML + /mcp JSON-RPC 2.0"]
    UI["desktop/ui/: Guided Campaign & Expert Forge UI"]
  end
  subgraph Rust["Thin Tauri 2 Shell"]
    OA["oauth.rs: 127.0.0.1:0 PKCE + OS Keyring"]
    CF["cloudflare.rs: D1 migrations 0001..0003 + Worker deploy"]
    BD["bundle.rs: 13+ AI Desktop export"]
  end
  subgraph Edge["Customer $0 Edge"]
    W["Cloudflare Worker (workers.dev)"]
    D1["Cloudflare D1 (hub_config, offers, topic_blueprints)"]
  end
  Core --> Rust --> Edge
```

| Layer | Runtime | Responsibility | Billing Guard |
| --- | --- | --- | --- |
| **Edge API & UI** | Cloudflare Worker (`nodejs_compat`) | HTML cards, JSON feed, `/mcp` tools & resources | `$0` free plan, zero R2 bindings |
| **Persistence** | Cloudflare D1 (`DB`) | `offers`, `hub_config`, `topic_blueprints`, `d1_migrations` | 5 GB / 5M reads free tier |
| **Desktop** | Tauri 2 (Linux `$0` AppImage / `.deb` / Flatpak) | Localhost-free PKCE OAuth, deploy, AI config bundle | Keyring-only token storage |
