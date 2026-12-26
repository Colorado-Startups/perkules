# MCP and 13+ AI Desktops

Every deployed hub serves `GET /mcp` and read-only JSON-RPC 2.0 `POST /mcp` (`server/discover`, `initialize`, `ping`, `tools/list`, `tools/call`).

```mermaid
flowchart LR
  U["Organizer / AI Client"] --> EP["https://hub.workers.dev/mcp"]
  EP --> T1["list_perks"]
  EP --> T2["match_perks"]
  EP --> T3["check_perk_traps"]
  EP --> T4["get_savings_summary"]
  EP --> T5["compare_perks"]
  T1 & T2 & T3 & T4 & T5 --> D1["Read-Only D1 perks Query"]
```

| Category | Client Transport (`mcp/surfaces.ts` vs `bundle.rs`) | Blocklist (Rust & TypeScript) |
| --- | --- | --- |
| **Native HTTP / Remote** | ChatGPT / Codex, M365 Copilot, GitHub Copilot, Gemini CLI, Antigravity, Grok Build, Devin, OpenCode, LM Studio, AnythingLLM, Goose (`Zed` uses `stdio` in `mcp/surfaces.ts` and HTTP URL in `bundle.rs`) | `.cn`, PRC cloud hosts, `bard.google.com`, `meta.ai`, `ai.meta.com`, localhost / private CIDRs |
| **Stdio Bridge** | Claude Desktop (`stdio` in `mcp/surfaces.ts`; `npx -y mcp-remote` in `bundle.rs`) | Non-HTTPS URLs, embedded credentials, single-label hosts |

## Official MCP Registry

| Field | Value |
| --- | --- |
| Registry ID | `io.github.Colorado-Startups/perkules` |
| Live Registry API | https://registry.modelcontextprotocol.io/v0/servers?search=io.github.Colorado-Startups/perkules |
| Latest Version Endpoint | https://registry.modelcontextprotocol.io/v0.1/servers/io.github.Colorado-Startups%2Fperkules/versions/latest |
| Publishing Workflow | `.github/workflows/mcp-registry.yml` (`server.json`, GitHub OIDC, idempotent duplicate-version skip; bump `server.json` `version` for changes) |
