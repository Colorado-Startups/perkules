# Perkules (`PERK-yoo-leez`)

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-005DE0.svg)](LICENSE)
[![Cloudflare Free Edge](https://img.shields.io/badge/Stack-GitHub%20%2B%20Cloudflare%20%2B%20MCP-001970.svg)](worker/wrangler.jsonc)

| Surface | Link |
| --- | --- |
| Live Reference Edge | [perkules.coloradostartups.workers.dev](https://perkules.coloradostartups.workers.dev/) (`GET /`, `/mcp`, `/health`) |
| Official MCP Registry | [io.github.Colorado-Startups/perkules](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.Colorado-Startups/perkules) (`server.json` via OIDC) |
| Wiki & Board | [Perkules Wiki](https://github.com/Colorado-Startups/perkules/wiki) · [Project #32](https://github.com/orgs/Colorado-Startups/projects/32) · [Issues](https://github.com/Colorado-Startups/perkules/issues) |
| Colorado Perks Live | [`coloradostartups.org/perks/`](https://coloradostartups.org/perks/) · [Desktop App](https://coloradostartups.org/perkules-app/) |

Open-source AI-powered **Hero Agent** (topic-first perks hub) and free Linux desktop installer running inside **three `$0` ecosystems**: `GitHub + Cloudflare Free Edge (Workers + D1, zero R2 card gate) + AI Desktop MCP`. Enter any custom topic, and your AI Desktop discovers first-party `https://` offers into validated GitHub PRs while Actions runs weekly freshness checks and HMAC-SHA256 D1 syncs.

> **Colorado Startups note:** **Perkus** serves Colorado Startups' own public catalog at [`coloradostartups.org/perks/`](https://coloradostartups.org/perks/) and [`/mcp/perkules`](https://coloradostartups.org/mcp/perkules) (free [Colorado Startups](https://coloradostartups.org/login/) OAuth 2.1 account required), backed by [`Colorado-Startups/perks`](https://github.com/Colorado-Startups/perks). **Perkules** (`Perk` + `Hercules`) is the open-source AI-powered Hero Agent engine any community or company can self-host for any topic. Always verify public perk links, terms, and traps directly ([`Colorado-Startups/brand@v6.1.0`](https://github.com/Colorado-Startups/brand/releases/tag/v6.1.0), Decisions 147 and 151 to 154; [`61797e5`](https://github.com/Colorado-Startups/brand/commit/61797e565d68f7ef5d9a32f456411a9963139d07), Decisions 155 and 156; docs head [`f52e518`](https://github.com/Colorado-Startups/brand/commit/f52e51812b95cf82a4bac42d84e92ac3d1a900e5)).

## Architecture

```mermaid
%%{init: {"theme":"base","themeVariables":{"primaryColor":"#EBF5FE","primaryTextColor":"#001970","primaryBorderColor":"#001970","lineColor":"#001970","textColor":"#001970"}}}%%
flowchart LR
  BP["1. blueprints/perkules.yaml<br/>+ AI Discovery / Sponsor PRs"] --> W["2. Cloudflare Worker (SSR + API + Dual-Spec /mcp)"]
  SC["GitHub Actions Freshness<br/>(HMAC-SHA256 Webhook)"] --> W
  W --> D1["Cloudflare D1 ($0 Cardless SQLite)"]
  W --> MCP["3. Remote /mcp -> 14+ AI Desktop Apps"]
```

## Capabilities

| Layer | Component | What It Ships | License |
| --- | --- | --- | --- |
| Declarative blueprint | [`blueprints/perkules.yaml`](blueprints/perkules.yaml) | Custom topic, community name, dynamic buckets & categories, member gating, topic-adaptive Savings Vault tiers | Apache-2.0 |
| Cardless D1 schema | [`worker/migrations/`](worker/migrations/0001_init.sql) | Safe `0001..0003` migrations for perks, member claims, `hub_config`, and trap checks with zero R2 billing gate | Apache-2.0 |
| Domain & redaction engine | [`worker/src/domain.ts`](worker/src/domain.ts) | Eligibility matcher (`yes`, `check`, `no`), card/overage/training trap detector, strict `/mcp` code redaction, HMAC-SHA256 sync | Apache-2.0 |
| Dual-spec Remote `/mcp` | [`worker/src/mcp.ts`](worker/src/mcp.ts) | Streamable HTTP `2026-07-28` (`server/discover`) + `2025-06-18` (`initialize`) via `@colorado-startups/character-kit/worker`, 5 annotated read-only tools | Apache-2.0 |
| Local Setup MCP & packager | [`mcp/setup-server.ts`](mcp/setup-server.ts) | Local stdio MCP for pure topic discovery plus 14+ AI Desktop config bundles via `@colorado-startups/character-kit/registry` blocking `.cn`/PRC, Bard, Meta AI, and private IPs | Apache-2.0 |
| Free Linux Desktop (5 Labors) | [`desktop/src-tauri/`](desktop/src-tauri/Cargo.toml) | Thin Tauri 2 + Brand Navy UI guiding L0..L5 (850 XP, 3-Head Hydra Boss) into `.AppImage` and `.deb` builds (Flatpak planned, Board #32 C2) | Apache-2.0 |
| Brand Navy SSR UI | [`worker/src/html.ts`](worker/src/html.ts) | Zero-JS accessible Brand Navy (`#001970`) directory, Savings Vault HUD, `/favicon.ico`, and strict `script-src 'none'` CSP | Apache-2.0 |

## Live Reference Deployment Verification (`S5`)

| Surface / Check | Verified Result (`https://perkules.coloradostartups.workers.dev/`) |
| --- | --- |
| Live HTTP Edge | `GET /` HTTP `200`, `HEAD /` HTTP `200`, `GET /favicon.ico` HTTP `200`, `1 ms` Worker startup |
| Strict CSP & Security | `default-src 'self'; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'` |
| Remote `/mcp` | `GET /mcp` card + `POST /mcp` (`2026-07-28` `server/discover` & `2025-06-18` `initialize`) + `tools/call list_perks` with `0` exclusive code leaks |
| Chrome DevTools Audit | `0` console errors and `>= 95` Lighthouse scores across Performance, Accessibility, Best Practices, and SEO |

## Quickstart

Requirements: Node.js 24+ and Wrangler CLI (plus Rust 1.92+ only when building the Linux desktop binary).

```bash
# 1. Install dependencies, run checks, TypeScript, script self-tests, and unit suites
npm ci && node tools/checks.ts && npx tsc --noEmit && npm run scripts:self-test && npm test

# 2. Apply local D1 migrations and preview locally
cd worker
npx wrangler d1 migrations apply perkules-db --local
npx wrangler dev

# 3. Deploy to your own $0 cardless Cloudflare account (Workers + D1)
npx wrangler d1 create perkules-db
npx wrangler d1 migrations apply perkules-db --remote
npx wrangler secret put SYNC_WEBHOOK_SECRET
npx wrangler deploy
```

## Streamable HTTP `/mcp` & 14+ AI Desktops

Point any of the 14+ AI Desktops backed by `@colorado-startups/character-kit/registry` (Claude, ChatGPT / Codex, Antigravity / Gemini, GitHub Copilot, Cursor, Goose, and more) at `https://<your-worker-domain>/mcp` (`io.github.Colorado-Startups/perkules`):

- `GET /mcp`: Machine-readable server card with supported tools, buckets, and privacy policy.
- `POST /mcp`: JSON-RPC 2.0 `server/discover`, `initialize`, `tools/list`, and `tools/call` (`list_perks`, `match_perks`, `check_perk_traps`, `get_savings_summary`, `compare_perks`).
- Official MCP Registry: Listed at [`io.github.Colorado-Startups/perkules`](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.Colorado-Startups/perkules). `.github/workflows/mcp-registry.yml` publishes `server.json` via GitHub OIDC (bump `server.json` `version` to publish updates; unchanged versions skip cleanly).
