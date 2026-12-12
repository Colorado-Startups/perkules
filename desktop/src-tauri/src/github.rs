//! GitHub blueprint & repository helpers for pure topic-first Perkules publishing.

use serde::{Deserialize, Serialize};

pub const DEFAULT_GITHUB_CLIENT_ID: &str = "Ov23liPerkulesOssExample";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BlueprintDraft {
    pub community: String,
    pub topic: String,
    pub vault_mode: String,
}

pub fn sanitize_yaml_line(input: &str) -> String {
    input
        .replace(['\r', '\n'], " ")
        .trim()
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
}

pub fn normalize_slug(raw: &str) -> String {
    let slug: String = raw
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if slug.is_empty() { String::from("perkules-hub") } else { slug }
}

pub fn render_blueprint_yaml(draft: &BlueprintDraft) -> Result<String, String> {
    let community = sanitize_yaml_line(&draft.community);
    let topic = sanitize_yaml_line(&draft.topic);
    if community.is_empty() || topic.is_empty() {
        return Err(String::from("Community name and custom topic are required"));
    }
    let slug = normalize_slug(&community);
    let vault_mode = if draft.vault_mode.trim() == "count" { "count" } else { "dollar" };

    let lines = vec![
        String::from("version: 1"),
        String::from("hub:"),
        format!("  slug: {slug}"),
        format!("  name: \"{community}\""),
        format!("  topic: \"{topic}\""),
        String::from("  co_brand_line: \"Powered by Perkules on Cloudflare Free Edge\""),
        format!("  vault_mode: {vault_mode}"),
        String::from("  stale_after_days: 30"),
        String::from("buckets: []"),
        String::from("categories: []"),
        String::from("member_gating:"),
        String::from("  modes: [open, email_domain, passcode]"),
        String::from("  default_mode: email_domain"),
        String::from("  never_expose_redemption_codes_in_mcp: true"),
        String::from("savings_vault_tiers:"),
        String::from("  - id: scout"),
        String::from("    name: \"Perk Scout\""),
        String::from("    min_usd: 0"),
        String::from("    min_count: 0"),
        String::from("  - id: builder"),
        String::from("    name: \"Stack Builder\""),
        String::from("    min_usd: 5000"),
        String::from("    min_count: 5"),
        String::from("  - id: powerhouse"),
        String::from("    name: \"Credit Powerhouse\""),
        String::from("    min_usd: 25000"),
        String::from("    min_count: 10"),
        String::from("  - id: titan"),
        String::from("    name: \"Treasury Titan\""),
        String::from("    min_usd: 100000"),
        String::from("    min_count: 20"),
    ];
    Ok(lines.join("\n"))
}

pub fn validate_repo_name(repo: &str) -> Result<String, String> {
    let clean = repo.trim();
    if clean.is_empty()
        || clean.len() > 80
        || !clean.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
    {
        return Err(String::from("Repository name must use letters, digits, hyphens, underscores, or dots"));
    }
    Ok(clean.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_topic_first_blueprint_without_line_injection() {
        let yaml = render_blueprint_yaml(&BlueprintDraft {
            community: String::from("OSS Maintainers\ninjected: true"),
            topic: String::from("free CI runners & GPU credits"),
            vault_mode: String::from("count"),
        })
        .expect("blueprint renders");
        assert!(yaml.contains("slug: oss-maintainers-injected-true"));
        assert!(yaml.contains("vault_mode: count"));
        assert!(yaml.contains("buckets: []"));
        assert!(!yaml.contains("\ninjected: true"));
    }

    #[test]
    fn validates_github_repo_slugs() {
        assert_eq!(validate_repo_name("my-perks-hub").unwrap(), "my-perks-hub");
        assert!(validate_repo_name("../bad").is_err());
    }
}
