use perkules_lib::bundle::{build_client_bundle, validate_mcp_url};

#[test]
fn bundle_covers_all_thirteen_ai_desktops_and_blocks_disallowed_hosts() {
    assert!(validate_mcp_url("http://insecure.example.org/mcp").is_err());
    assert!(validate_mcp_url("https://bad.cn/mcp").is_err());
    assert!(validate_mcp_url("https://bard.google.com/mcp").is_err());
    assert!(validate_mcp_url("https://meta.ai/mcp").is_err());
    assert!(validate_mcp_url("https://198.18.0.1/mcp").is_err());
    assert!(validate_mcp_url("https://224.0.0.1/mcp").is_err());
    let bundle = build_client_bundle("https://perkules.coloradostartups.workers.dev/mcp", "perkules")
        .expect("bundle ok");
    assert_eq!(bundle.len(), 13);
    for snippet in &bundle {
        assert!(
            snippet
                .content
                .contains("https://perkules.coloradostartups.workers.dev/mcp"),
            "client {} must point to remote MCP URL",
            snippet.id
        );
        if snippet.id == "github-copilot" {
            assert!(snippet.content.contains("\"servers\""));
        }
        if snippet.id == "grok-build" {
            assert_eq!(snippet.filename, "grok-build.toml");
            assert!(snippet.content.contains("[mcp_servers.perkules]"));
        }
    }
    let ids: Vec<&str> = bundle.iter().map(|s| s.id.as_str()).collect();
    assert_eq!(
        ids,
        vec![
            "chatgpt",
            "claude",
            "m365-copilot",
            "github-copilot",
            "gemini",
            "antigravity",
            "grok-build",
            "devin",
            "opencode",
            "lm-studio",
            "anythingllm",
            "goose",
            "zed",
        ]
    );
}
