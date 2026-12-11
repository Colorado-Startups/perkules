# Perkules (`PERK-yoo-leez`)

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-005DE0.svg)](LICENSE)
[![Cloudflare Free Edge](https://img.shields.io/badge/Stack-GitHub%20%2B%20Cloudflare%20%2B%20MCP-001970.svg)](worker/wrangler.jsonc)

| Surface | [Perkules Wiki](https://github.com/Colorado-Startups/perkules/wiki) · [Project #32](https://github.com/orgs/Colorado-Startups/projects/32) · [Issues](https://github.com/Colorado-Startups/perkules/issues) · [Colorado Perks Live](https://coloradostartups.org/perks/) · [Perks Maintainer Seat](https://coloradostartups.org/get-involved/apply/?role=perks-maintainer) |
| --- | --- |

Open-source gamified startup and community perks hub running 100% inside **three ecosystems** (`GitHub + Cloudflare Free Edge + AI Desktop MCP`). Built for communities, accelerators, coworking spaces, and B2B SaaS partner portals to stand up a branded, trap-checked perks directory in minutes with zero external servers.

> **Colorado Startups note:** **Perkus** remains Colorado Startups' own Perks Keeper serving the live public catalog at [`coloradostartups.org/perks/`](https://coloradostartups.org/perks/) and [`/mcp/perkus`](https://coloradostartups.org/mcp/perkus), backed by [`Colorado-Startups/startup-credits`](https://github.com/Colorado-Startups/startup-credits). **Perkules** (`Perk` + `Hercules`) packages that pattern into a standalone, self-hostable perks hub for any community or company.

## Architecture

```mermaid
%%{init: {"theme":"base","themeVariables":{"primaryColor":"#EBF5FE","primaryTextColor":"#001970","primaryBorderColor":"#001970","lineColor":"#001970","textColor":"#001970"}}}%%
flowchart LR
  BP["1. blueprints/perkules.yaml<br/>+ Sponsor Perks PRs"] --> W["2. Cloudflare Worker (Perkules SSR + API + /mcp)"]
  SC["startup-credits Catalog Sync<br/>(HMAC-SHA256 Webhook)"] --> W
  W --> D1["Cloudflare D1 (SQLite: Perks, Claims, Freshness)"]
  W --> R2["Cloudflare R2 (Sponsor Assets & Snapshots)"]
  W --> MCP["3. Streamable HTTP /mcp -> 8 AI Desktop Apps"]
```

## Capabilities

| Layer | Component | What It Ships | License |
| --- | --- | --- | --- |
| Declarative config | [`blueprints/perkules.yaml`](blueprints/perkules.yaml) | Hub metadata, `3` buckets (`incorporated`, `funded_or_partner`, `sponsor_exclusive`), member gating modes, Savings Vault tiers | Apache-2.0 |
| Database schema | [`worker/migrations/`](worker/migrations/0001_init.sql) | D1 tables for perks, member claims, freshness checks, plus starter seed programs from checked provider pages | Apache-2.0 |
| Domain & redaction engine | [`worker/src/domain.ts`](worker/src/domain.ts) | Eligibility matcher (`yes`, `check`, `no`), trap detector, strict public/MCP code redaction, Savings Vault rollup, HMAC-SHA256 verification | Apache-2.0 |
| Remote MCP server | [`worker/src/mcp.ts`](worker/src/mcp.ts) | Streamable HTTP `/mcp` discovery and JSON-RPC 2.0 tools (`list_perks`, `match_perks`, `check_perk_traps`, `get_savings_summary`) | Apache-2.0 |
| Brand Navy SSR UI | [`worker/src/html.ts`](worker/src/html.ts) | Accessible Brand Navy (`#001970`) UI with Savings Vault HUD, bucket/category filters, trap callouts, zero inline JS | Apache-2.0 |
| Edge router & webhook | [`worker/src/index.ts`](worker/src/index.ts) | SSR routes, JSON APIs, `/api/match`, HMAC-verified `/api/webhook/sync`, and `/mcp` | Apache-2.0 |

## Perks Buckets & Trap Guards

| Bucket | Who It Fits | Redacted Code Policy |
| --- | --- | --- |
| `incorporated` | Public startup credit programs requiring a registered company | Public URLs & trap notes visible |
| `funded_or_partner` | Investor-network or partner-code cloud & GPU programs | Public requirements visible; partner routing noted |
| `sponsor_exclusive` | Community-negotiated local or sponsor vendor discounts | `redemption_code` gated strictly to verified members; never returned unverified or on `/mcp` |

## Quickstart

Requirements: Node.js 24 or later and Wrangler CLI.

```bash
# 1. Run unit tests (Node 24 native test runner + TypeScript strip-types)
node --test worker/test/*.test.mjs

# 2. Apply local D1 migrations and run locally
cd worker
npx wrangler d1 migrations apply perkules-db --local
npx wrangler dev

# 3. Deploy to Cloudflare Workers + D1 + R2
npx wrangler d1 migrations apply perkules-db --remote
npx wrangler secret put SYNC_WEBHOOK_SECRET
npx wrangler secret put MEMBER_PASSCODE_HMAC_KEY
npx wrangler deploy
```

## Streamable HTTP `/mcp`

Once deployed, point any supported AI Desktop client (`Claude Desktop`, `Gemini`, `Antigravity`, `OpenCode`, `Devin Desktop`, `Zed`, `Goose`, or `GitHub Copilot CLI`) at `https://<your-worker-domain>/mcp`:

- `GET /mcp`: Machine-readable server card with supported tools, buckets, and privacy policy.
- `POST /mcp`: JSON-RPC 2.0 `initialize`, `tools/list`, and `tools/call` (`list_perks`, `match_perks`, `check_perk_traps`, `get_savings_summary`).
