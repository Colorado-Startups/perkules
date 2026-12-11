# Contributing to Perkules

Thank you for helping founders and startup communities launch clean, trap-free perks hubs.

## What belongs in this repo

- Keep `blueprints/perkules.yaml`, `worker/migrations/`, `worker/src/`, and `worker/test/` focused on the open-source Perks Hub Worker, D1 schema, eligibility matcher, trap checker, and Streamable HTTP `/mcp` server.
- Verify any new public starter credit row against its first-party provider URL before adding it, and include `checked_at` plus known traps (`card_required`, `expiry`, `overage`).
- Keep commercial pricing, desktop store packaging, and signing specs out of this public repository.

## Style and test gates

- Zero external npm runtime dependencies in `worker/`.
- Zero em dashes, zero spaced en dashes, and zero leaked redemption secrets in public output or `/mcp`.
- Run all unit tests before opening a PR:

```bash
cd worker && npm test
```
