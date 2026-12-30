# Perkules Wiki

> Open-source (`Apache-2.0`) AI-powered **Hero Agent** (Perks Hub builder; [`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0), Decisions 147 and 151 to 154; [`61797e5`](https://github.com/Colorado-Startups/brand/commit/61797e565d68f7ef5d9a32f456411a9963139d07), Decisions 155 and 156; docs head [`f52e518`](https://github.com/Colorado-Startups/brand/commit/f52e51812b95cf82a4bac42d84e92ac3d1a900e5)), 5-Labors setup wizard, and `$0` cardless Cloudflare Workers + D1 + `/mcp` engine.

```mermaid
flowchart LR
  LINUX["Linux Desktop (AppImage / .deb $0)"] --> HUB["Topic Blueprint + Discovery PRs"]
  CLI["CLI / Browser Wizard"] --> HUB
  HUB --> EDGE["$0 Cardless Worker + D1 (Zero R2)"]
  EDGE --> MCP["Read-Only /mcp Endpoint"]
  EDGE --> WEB["HTML Catalog (/, /perks/<id>) + JSON (/api/perks, /api/match)"]
  MCP --> AI["AI Desktop Clients"]
```

## Wiki Map

| Page | Covers |
| --- | --- |
| [[Architecture]] | Pure TypeScript Worker & MCP modules, D1 schema (`0001..0003`), zero-R2 `$0` budget, thin Tauri 2 shell |
| [[5-Labors-Game]] | Endowed `L0 (100 XP)` -> `L1..L5 (850 XP total)` + 3-Head Hydra Boss (`Aegis Seal`) |
| [[Topic-Discovery]] | Pure topic input (`blueprints/perkules.yaml`), SSRF/HTTPS/Card-Trap filters |
| [[MCP-and-AI-Desktops]] | Universal 13+ AI Desktop connect bundle, `/mcp` JSON-RPC 2.0 (`tools/list`, `tools/call`), strict blocklist |

## Autonomous Handoff

| Surface / Gate | Live State & Priority (`Project #32`) | Target / Command |
| --- | --- | --- |
| Live Worker + `/mcp` | HTTP `200`, MCP `2026-07-28`, zero code leaks, Official MCP Registry `io.github.Colorado-Startups/perkules@0.2.0` | `https://perkules.coloradostartups.workers.dev/` |
| Linux OSS Release | `desktop-v1.0.0` (`.AppImage` `90.3M`, `.deb` `7.2M`) | https://github.com/Colorado-Startups/perkules/releases/tag/desktop-v1.0.0 |
| Mini-plans (`P1` -> `P3`, `11` cards) | `P1`: `PK-2a` Rust `tauri-plugin-character-kit v1.7.0` -> `PK-2b` `character-kit/game` UI -> `C3` auto-retire expired perks -> `PK-1a` Webseidon PQ `MEMBER_GATE_MODE` (`P2`: rate limit/`/health`, zero-JS SSR filters, `PK-1b`, optional GitHub wizard, `C2` Flatpak, Wave 2 3D rig; `P3`: `C1b`) | https://github.com/orgs/Colorado-Startups/projects/32 |
| Open Bugs (off board) | `0` P0/P1 open; `#36`/`#37`/`#41` (`P2`), `#38`/`#39` (`P3`) | https://github.com/Colorado-Startups/perkules/issues |
| Local Verification | `0` warnings / `0` leaks | `node tools/checks.ts && npx tsc --noEmit && npm test` |
