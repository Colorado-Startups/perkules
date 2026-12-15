//! Generates client setup bundles for all 13+ allowed AI Desktop clients (read-only /mcp)
//! while enforcing HTTPS and blocking .cn / PRC-hosted, Bard, Meta AI, and private endpoints.
//! Delegates registry catalog, validation, and bundle generation to `character-kit-core`.

pub use character_kit_core::registry::ClientSnippet;

pub fn is_blocked_host(host: &str) -> bool {
    character_kit_core::registry::is_blocked_mcp_host(host)
}

pub fn validate_mcp_url(raw: &str) -> Result<String, String> {
    character_kit_core::registry::validate_mcp_url(raw, false)
}

pub fn build_client_bundle(mcp_url: &str, slug: &str) -> Result<Vec<ClientSnippet>, String> {
    character_kit_core::registry::build_remote_client_bundle(
        mcp_url,
        slug,
        "perkules",
        "Perkules Community Perks Hub",
        "servers",
        false,
    )
}
