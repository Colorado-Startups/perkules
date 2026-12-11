# Security Policy

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories for `Colorado-Startups/perkules` or email `security@coloradostartups.org` with reproduction steps. Do not open public issues for unpatched security bugs or leaked member codes.

## Architectural Security Guarantees

- **Member code redaction:** `redemption_code` values stored in D1 are never returned by public pages, public JSON endpoints, or the unauthenticated Streamable HTTP `/mcp` server unless valid HMAC-signed member verification succeeds.
- **Fail-closed webhooks:** `POST /api/webhook/sync` verifies `X-Hub-Signature-256` against `SYNC_WEBHOOK_SECRET` with constant-time comparison and bounded request body size (`64 KiB`).
- **Parameterized SQL:** All D1 queries use positional parameter bindings (`?`).
- **Zero third-party databases or secrets in git:** Secrets (`SYNC_WEBHOOK_SECRET`, `MEMBER_PASSCODE_HMAC_KEY`) live only in Cloudflare Worker secrets (`wrangler secret put`).
