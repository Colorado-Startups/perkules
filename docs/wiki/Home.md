# Perkules Wiki

> Open-source (`Apache-2.0`) Perks Hub builder, 5-Labors setup wizard, and `$0` cardless Cloudflare Workers + D1 + `/mcp` engine.

```mermaid
flowchart LR
  LINUX["Linux Desktop (AppImage / .deb / Flatpak $0)"] --> HUB["Topic Blueprint + Discovery PRs"]
  CLI["CLI / Browser Wizard"] --> HUB
  HUB --> EDGE["$0 Cardless Worker + D1 (Zero R2)"]
  EDGE --> MCP["Read-Only /mcp Endpoint"]
  EDGE --> WEB["HTML Catalog (/, /perks/<id>) + JSON (/api/perks, /api/match)"]
  MCP --> AI["13+ AI Desktop Clients"]
```

## Wiki Map

| Page | Covers |
| --- | --- |
| [[Architecture]] | Pure TypeScript Worker & MCP modules, D1 schema (`0001..0003`), zero-R2 `$0` budget, thin Tauri 2 shell |
| [[5-Labors-Game]] | Endowed `L0 (100 XP)` -> `L1..L5 (850 XP total)` + 3-Head Hydra Boss (`Aegis Seal`) |
| [[Topic-Discovery]] | Pure topic input (`blueprints/perkules.yaml`), SSRF/HTTPS/Card-Trap filters |
| [[MCP-and-AI-Desktops]] | Universal 13+ AI Desktop connect bundle, `/mcp` JSON-RPC 2.0 (`tools/list`, `tools/call`), strict blocklist |
