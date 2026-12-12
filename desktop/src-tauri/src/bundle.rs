//! Generates client setup bundles for all 13+ allowed AI Desktop clients (read-only /mcp)
//! while enforcing HTTPS and blocking .cn / PRC-hosted, Bard, Meta AI, and private endpoints.

use std::net::Ipv4Addr;

use serde::Serialize;
use serde_json::json;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ClientSnippet {
    pub id: String,
    pub name: String,
    pub filename: String,
    pub content: String,
}

const BLOCKED_HOSTS: &[&str] = &[
    "baidu.com",
    "bcebos.com",
    "aliyun.com",
    "aliyuncs.com",
    "alibabacloud.com",
    "tencent.com",
    "qcloud.com",
    "huaweicloud.com",
    "volces.com",
    "bytedance.com",
    "deepseek.com",
    "zhipuai.com",
    "baichuan-ai.com",
    "minimaxi.com",
    "moonshot.ai",
    "gitee.com",
    "bard.google.com",
    "meta.ai",
    "ai.meta.com",
];

pub fn is_blocked_host(host: &str) -> bool {
    let norm = host.trim().trim_end_matches('.').to_ascii_lowercase();
    if norm.is_empty() || norm == "localhost" || norm.ends_with(".localhost") || norm.ends_with(".local")
        || norm.ends_with(".internal") || norm.ends_with(".home.arpa")
        || norm == "cn" || norm.ends_with(".cn") || norm.contains(':')
    {
        return true;
    }
    if let Ok(ip) = norm.parse::<Ipv4Addr>() {
        let [a, b, _, _] = ip.octets();
        if a == 0 || a == 10 || a == 127 || a >= 224
            || (a == 169 && b == 254)
            || (a == 172 && (16..=31).contains(&b))
            || (a == 192 && b == 168)
            || (a == 100 && (64..=127).contains(&b))
            || (a == 198 && (b == 18 || b == 19))
        {
            return true;
        }
    }
    BLOCKED_HOSTS
        .iter()
        .any(|d| norm == *d || norm.ends_with(&format!(".{d}")))
}

pub fn validate_mcp_url(raw: &str) -> Result<String, String> {
    if raw.chars().any(|c| c.is_control() || c == '"' || c == '\'' || c == '\\') {
        return Err(String::from("Invalid control or quote characters in /mcp URL"));
    }
    let parsed = url::Url::parse(raw.trim()).map_err(|e| format!("invalid /mcp URL: {e}"))?;
    if parsed.scheme() != "https" {
        return Err(String::from("Remote /mcp URL must use https://"));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(String::from("Remote /mcp URL cannot embed credentials"));
    }
    let host = parsed.host_str().unwrap_or("");
    if !host.contains('.') || is_blocked_host(host) {
        return Err(format!("Blocked private, .cn/PRC-hosted, or disallowed host: {host}"));
    }
    Ok(parsed.into())
}

pub fn build_client_bundle(mcp_url: &str, slug: &str) -> Result<Vec<ClientSnippet>, String> {
    let url = validate_mcp_url(mcp_url)?;
    let raw_key: String = slug
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let key = if raw_key.is_empty() { "perkules" } else { raw_key.as_str() };

    let chatgpt = format!("[mcp_servers.{key}]\nurl = \"{url}\"\nenabled = true\n");
    let claude = json!({
        "mcpServers": {
            key: { "command": "npx", "args": ["-y", "mcp-remote", url] }
        }
    });
    let m365_copilot = json!({
        "schema_version": "v2.4",
        "name_for_human": "Perkules Community Perks Hub",
        "namespace": key,
        "runtimes": [{ "type": "RemoteMCPServer", "auth": { "type": "None" }, "spec": { "url": url } }]
    });
    let copilot = json!({ "servers": { key: { "type": "http", "url": url } } });
    let gemini = json!({ "mcpServers": { key: { "httpUrl": url } } });
    let antigravity = json!({ "mcpServers": { key: { "serverUrl": url } } });
    let grok_build = json!({ "mcpServers": { key: { "type": "streamable-http", "url": url } } });
    let devin = json!({ "mcpServers": { key: { "type": "http", "url": url } } });
    let opencode = json!({
        "$schema": "https://opencode.ai/config.json",
        "mcp": { key: { "type": "remote", "url": url, "enabled": true } }
    });
    let lm_studio = json!({ "mcpServers": { key: { "type": "http", "url": url } } });
    let anythingllm = json!({ "mcpServers": { key: { "type": "streamable", "url": url } } });
    let goose = format!(
        "extensions:\n  {key}:\n    enabled: true\n    type: streamable_http\n    name: {key}\n    uri: {url}\n"
    );
    let zed = json!({
        "context_servers": {
            key: { "url": url }
        }
    });

    Ok(vec![
        ClientSnippet {
            id: String::from("chatgpt"),
            name: String::from("ChatGPT / Codex"),
            filename: String::from("chatgpt-codex.toml"),
            content: chatgpt,
        },
        ClientSnippet {
            id: String::from("claude"),
            name: String::from("Claude Desktop"),
            filename: String::from("claude-desktop.json"),
            content: serde_json::to_string_pretty(&claude).unwrap(),
        },
        ClientSnippet {
            id: String::from("m365-copilot"),
            name: String::from("Microsoft 365 Copilot"),
            filename: String::from("m365-copilot.json"),
            content: serde_json::to_string_pretty(&m365_copilot).unwrap(),
        },
        ClientSnippet {
            id: String::from("copilot"),
            name: String::from("GitHub Copilot"),
            filename: String::from("github-copilot.json"),
            content: serde_json::to_string_pretty(&copilot).unwrap(),
        },
        ClientSnippet {
            id: String::from("gemini"),
            name: String::from("Gemini CLI"),
            filename: String::from("gemini.json"),
            content: serde_json::to_string_pretty(&gemini).unwrap(),
        },
        ClientSnippet {
            id: String::from("antigravity"),
            name: String::from("Antigravity"),
            filename: String::from("antigravity.json"),
            content: serde_json::to_string_pretty(&antigravity).unwrap(),
        },
        ClientSnippet {
            id: String::from("grok-build"),
            name: String::from("Grok Build"),
            filename: String::from("grok-build.json"),
            content: serde_json::to_string_pretty(&grok_build).unwrap(),
        },
        ClientSnippet {
            id: String::from("devin"),
            name: String::from("Devin"),
            filename: String::from("devin.json"),
            content: serde_json::to_string_pretty(&devin).unwrap(),
        },
        ClientSnippet {
            id: String::from("opencode"),
            name: String::from("OpenCode"),
            filename: String::from("opencode.json"),
            content: serde_json::to_string_pretty(&opencode).unwrap(),
        },
        ClientSnippet {
            id: String::from("lm-studio"),
            name: String::from("LM Studio"),
            filename: String::from("lm-studio.json"),
            content: serde_json::to_string_pretty(&lm_studio).unwrap(),
        },
        ClientSnippet {
            id: String::from("anythingllm"),
            name: String::from("AnythingLLM"),
            filename: String::from("anythingllm.json"),
            content: serde_json::to_string_pretty(&anythingllm).unwrap(),
        },
        ClientSnippet {
            id: String::from("goose"),
            name: String::from("Goose"),
            filename: String::from("goose.yaml"),
            content: goose,
        },
        ClientSnippet {
            id: String::from("zed"),
            name: String::from("Zed"),
            filename: String::from("zed.json"),
            content: serde_json::to_string_pretty(&zed).unwrap(),
        },
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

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
                snippet.content.contains("https://perkules.coloradostartups.workers.dev/mcp"),
                "client {} must point to remote MCP URL",
                snippet.id
            );
        }
        let ids: Vec<&str> = bundle.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(
            ids,
            vec![
                "chatgpt",
                "claude",
                "m365-copilot",
                "copilot",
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
}
