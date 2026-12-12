# MCP and 13+ AI Desktops

Every deployed hub exposes read-only `GET /` (discovery), `POST /mcp` (`initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`), and per-client export configs.

```mermaid
flowchart LR
  U["Organizer / AI Client"] --> EP["https://&lt;hub&gt;.workers.dev/mcp"]
  EP --> T1["search_perks"]
  EP --> T2["match_profile"]
  EP --> T3["get_blueprint_status"]
  T1 & T2 & T3 --> D1["Read-Only D1 Query"]
```

| Category | Supported Clients (13+) | Blocklist (Enforced in Rust & TS) |
| --- | --- | --- |
| **Native HTTP / Remote** | ChatGPT / Codex, M365 Copilot, GitHub Copilot, Gemini CLI, Antigravity, Grok Build, Devin, OpenCode, LM Studio, AnythingLLM, Goose, Zed | `.cn`, PRC cloud hosts, `bard.google.com`, `meta.ai`, `ai.meta.com`, localhost / private CIDRs |
| **Stdio Bridge** | Claude Desktop (`npx -y mcp-remote <url>`) | Non-HTTPS, query params, embedded credentials |
