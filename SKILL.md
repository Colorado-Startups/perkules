---
name: perkules
description: Use Perkules to discover, validate, and query topic-first perks hubs, inspect trap warnings (card required, overage, expiry, model training), and sync verified offers into Cloudflare D1 over read-only MCP.
---

# Perkules

Perkules is an open-source topic-first perks hub and AI-powered Hero Agent engine (`Apache-2.0`). It runs on a cardless `$0` Cloudflare Workers + D1 deployment and exposes a dual-spec `/mcp` endpoint (`2026-07-28` stateless `server/discover` and `2025-06-18` `initialize`).

## Tools

| Tool | Read-Only | Purpose |
| --- | --- | --- |
| `list_perks` | `true` | List active offers filtered by optional `bucket` or `category` slug |
| `match_perks` | `true` | Evaluate incorporation, age, and partner rules (`yes`, `check`, `no`) |
| `check_perk_traps` | `true` | Inspect `cardRequired`, `overage`, `expiry`, and `trainsOnData` flags |
| `get_savings_summary` | `true` | Compute topic-adaptive Savings Vault (`dollar` or `count`) tier |
| `compare_perks` | `true` | Compare 2 to 10 perk IDs side by side with traps and apply steps |

## Rules

1. Cite only first-party `https://` `applyUrl` and `sourceUrl` links plus the verified `checkedAt` date.
2. Never attempt to retrieve or guess `redemptionCode` values over `/mcp`; member-gated codes remain redacted on public routes.
3. Disclose Perkules as an AI-powered Hero Agent summarizing verified public perk metadata when answering users.
