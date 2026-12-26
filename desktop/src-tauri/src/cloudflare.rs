//! $0 Cloudflare Free Tier Worker + D1 deployer.
//! Uses `d1` database binding and `keep_bindings: ["secret_text"]` so re-deploys preserve
//! SYNC_WEBHOOK_SECRET (and any future member-auth secrets). Never provisions R2 or paid plans.

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const CF_API: &str = "https://api.cloudflare.com/client/v4";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CloudflareAccount {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", content = "detail", rename_all = "kebab-case")]
#[allow(dead_code)]
pub enum DeployError {
    NotConnected,
    Expired,
    NoAccess,
    PlanLimit(String),
    Refused(String),
    Network(String),
}

pub fn validate_account_id(id: &str) -> Result<&str, DeployError> {
    let trimmed = id.trim();
    if trimmed.len() == 32 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(trimmed)
    } else {
        Err(DeployError::Refused(String::from("Invalid Cloudflare account ID format")))
    }
}

pub fn validate_d1_database_id(id: &str) -> Result<&str, DeployError> {
    let trimmed = id.trim();
    let ok = trimmed.len() == 36
        && trimmed
            .bytes()
            .enumerate()
            .all(|(i, b)| match i {
                8 | 13 | 18 | 23 => b == b'-',
                _ => b.is_ascii_hexdigit(),
            });
    if ok {
        Ok(trimmed)
    } else {
        Err(DeployError::Refused(String::from("Invalid Cloudflare D1 UUID")))
    }
}

pub fn validate_d1_name(name: &str) -> Result<String, DeployError> {
    let clean = name.trim();
    let bytes = clean.as_bytes();
    if bytes.is_empty()
        || bytes.len() > 63
        || !bytes[0].is_ascii_alphanumeric()
        || !bytes.iter().all(|b| b.is_ascii_alphanumeric() || *b == b'-' || *b == b'_')
    {
        return Err(DeployError::Refused(String::from(
            "D1 database name must start with a letter or digit and use letters, digits, hyphens, or underscores (max 63 chars)",
        )));
    }
    Ok(clean.to_owned())
}

pub fn validate_script_name(name: &str) -> Result<String, DeployError> {
    let clean = name.trim().to_ascii_lowercase();
    if clean.is_empty()
        || clean.len() > 63
        || !clean.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        || clean.starts_with('-')
        || clean.ends_with('-')
    {
        return Err(DeployError::Refused(String::from(
            "Worker script name must use lowercase letters, digits, or hyphens",
        )));
    }
    Ok(clean)
}

pub fn scrub_token(msg: &str, token: &str) -> String {
    if token.is_empty() {
        msg.to_owned()
    } else {
        msg.replace(token, "...")
    }
}

pub fn build_perkules_worker_multipart(worker_js: &str, d1_database_id: &str) -> Result<(String, Vec<u8>), DeployError> {
    let db_id = validate_d1_database_id(d1_database_id)?;
    let boundary = "PerkulesBoundary9c3a7d";
    let meta = json!({
        "main_module": "worker.mjs",
        "compatibility_date": "2026-12-10",
        "compatibility_flags": ["nodejs_compat"],
        "bindings": [
            { "type": "d1", "name": "DB", "id": db_id }
        ],
        "keep_bindings": ["secret_text"]
    });

    let mut body = Vec::new();
    let push_part = |buf: &mut Vec<u8>, disp: &str, ct: &str, data: &[u8]| {
        buf.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: {disp}\r\nContent-Type: {ct}\r\n\r\n").as_bytes(),
        );
        buf.extend_from_slice(data);
        buf.extend_from_slice(b"\r\n");
    };
    let meta_bytes = serde_json::to_vec(&meta).expect("metadata json");
    push_part(&mut body, "form-data; name=\"metadata\"", "application/json", &meta_bytes);
    push_part(
        &mut body,
        "form-data; name=\"worker.mjs\"; filename=\"worker.mjs\"",
        "application/javascript+module",
        worker_js.as_bytes(),
    );
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    Ok((format!("multipart/form-data; boundary={boundary}"), body))
}

pub async fn cf_list_accounts(client: &reqwest::Client, token: &str) -> Result<Vec<CloudflareAccount>, DeployError> {
    let resp = client
        .request(Method::GET, format!("{CF_API}/accounts"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let status = resp.status();
    let val: Value = resp
        .json()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    if status.as_u16() == 401 {
        return Err(DeployError::Expired);
    }
    if status.as_u16() == 403 {
        return Err(DeployError::NoAccess);
    }
    if !status.is_success() {
        return Err(DeployError::Refused(scrub_token(&val.to_string(), token)));
    }
    let list = val
        .get("result")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|item| {
            Some(CloudflareAccount {
                id: item.get("id")?.as_str()?.to_owned(),
                name: item.get("name")?.as_str()?.to_owned(),
            })
        })
        .collect();
    Ok(list)
}

pub async fn cf_ensure_d1_database(
    client: &reqwest::Client,
    token: &str,
    account_id: &str,
    db_name: &str,
) -> Result<String, DeployError> {
    let acc = validate_account_id(account_id)?;
    let name = validate_d1_name(db_name)?;
    let list_url = format!("{CF_API}/accounts/{acc}/d1/database?name={name}");
    let list_resp = client
        .request(Method::GET, list_url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    if list_resp.status().as_u16() == 401 {
        return Err(DeployError::Expired);
    }
    if list_resp.status().is_success() {
        let val: Value = list_resp
            .json()
            .await
            .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
        if let Some(items) = val.get("result").and_then(|r| r.as_array()) {
            for item in items {
                if item.get("name").and_then(|n| n.as_str()) == Some(name.as_str())
                    && let Some(uuid) = item.get("uuid").and_then(|u| u.as_str())
                {
                    return Ok(uuid.to_owned());
                }
            }
        }
    }

    let create_url = format!("{CF_API}/accounts/{acc}/d1/database");
    let create_resp = client
        .request(Method::POST, create_url)
        .bearer_auth(token)
        .json(&json!({ "name": name }))
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let status = create_resp.status().as_u16();
    let val: Value = create_resp
        .json()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    if status == 401 {
        return Err(DeployError::Expired);
    }
    if status == 403 {
        return Err(DeployError::NoAccess);
    }
    if !(200..300).contains(&status) {
        return Err(DeployError::Refused(scrub_token(&val.to_string(), token)));
    }
    val.get("result")
        .and_then(|r| r.get("uuid"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_owned())
        .ok_or_else(|| DeployError::Refused(String::from("Cloudflare D1 create response missing uuid")))
}

pub async fn cf_apply_d1_sql(
    client: &reqwest::Client,
    token: &str,
    account_id: &str,
    database_id: &str,
    sql: &str,
) -> Result<(), DeployError> {
    let acc = validate_account_id(account_id)?;
    let db = validate_d1_database_id(database_id)?;
    if sql.trim().is_empty() {
        return Err(DeployError::Refused(String::from("D1 migration SQL must not be empty")));
    }
    let url = format!("{CF_API}/accounts/{acc}/d1/database/{db}/query");
    let resp = client
        .request(Method::POST, url)
        .bearer_auth(token)
        .json(&json!({ "sql": sql }))
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let status = resp.status().as_u16();
    let text = resp.text().await.unwrap_or_default();
    if status == 401 {
        return Err(DeployError::Expired);
    }
    if status == 403 {
        return Err(DeployError::NoAccess);
    }
    if !(200..300).contains(&status) {
        return Err(DeployError::Refused(scrub_token(&text, token)));
    }
    Ok(())
}

pub async fn cf_has_table(
    client: &reqwest::Client,
    token: &str,
    account_id: &str,
    database_id: &str,
    table_name: &str,
) -> Result<bool, DeployError> {
    let acc = validate_account_id(account_id)?;
    let db = validate_d1_database_id(database_id)?;
    if !table_name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        return Err(DeployError::Refused(String::from("Invalid SQL table identifier")));
    }
    let url = format!("{CF_API}/accounts/{acc}/d1/database/{db}/query");
    let resp = client
        .request(Method::POST, url)
        .bearer_auth(token)
        .json(&json!({
            "sql": "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
            "params": [table_name]
        }))
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let status = resp.status().as_u16();
    let val: Value = resp
        .json()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    if status == 401 {
        return Err(DeployError::Expired);
    }
    if status == 403 {
        return Err(DeployError::NoAccess);
    }
    if !(200..300).contains(&status) {
        return Err(DeployError::Refused(scrub_token(&val.to_string(), token)));
    }
    let count = val
        .get("result")
        .and_then(|r| r.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("results"))
        .and_then(|rows| rows.as_array())
        .map(|rows| rows.len())
        .unwrap_or(0);
    Ok(count > 0)
}

pub async fn cf_existing_worker_d1_id(
    client: &reqwest::Client,
    token: &str,
    account_id: &str,
    script_name: &str,
) -> Result<Option<String>, DeployError> {
    let acc = validate_account_id(account_id)?;
    let name = validate_script_name(script_name)?;
    let url = format!("{CF_API}/accounts/{acc}/workers/scripts/{name}/settings");
    let resp = client
        .request(Method::GET, url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let status = resp.status().as_u16();
    if status == 404 {
        return Ok(None);
    }
    if status == 401 {
        return Err(DeployError::Expired);
    }
    if status == 403 {
        return Err(DeployError::NoAccess);
    }
    if !(200..300).contains(&status) {
        let text = resp.text().await.unwrap_or_default();
        return Err(DeployError::Refused(scrub_token(
            &format!("Cloudflare HTTP {status} reading Worker settings: {text}"),
            token,
        )));
    }
    let val: Value = resp
        .json()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let db_id = val
        .get("result")
        .and_then(|r| r.get("bindings"))
        .and_then(|b| b.as_array())
        .and_then(|items| {
            items.iter().find(|item| {
                item.get("name").and_then(|n| n.as_str()) == Some("DB")
                    && item.get("type").and_then(|t| t.as_str()) == Some("d1")
            })
        })
        .and_then(|binding| {
            binding
                .get("id")
                .or_else(|| binding.get("database_id"))
                .and_then(|v| v.as_str())
        })
        .map(|s| s.to_owned());
    Ok(db_id)
}

pub async fn cf_enable_workers_dev_subdomain(
    client: &reqwest::Client,
    token: &str,
    account_id: &str,
    script_name: &str,
) -> Result<String, DeployError> {
    let acc = validate_account_id(account_id)?;
    let name = validate_script_name(script_name)?;
    let sub_url = format!("{CF_API}/accounts/{acc}/workers/subdomain");
    let sub_resp = client
        .request(Method::GET, sub_url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    if sub_resp.status().as_u16() == 401 {
        return Err(DeployError::Expired);
    }
    let sub_val: Value = sub_resp
        .json()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let subdomain = sub_val
        .get("result")
        .and_then(|r| r.get("subdomain"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| {
            DeployError::Refused(String::from(
                "Enable your free workers.dev subdomain in Cloudflare dashboard first",
            ))
        })?
        .to_owned();

    let en_url = format!("{CF_API}/accounts/{acc}/workers/scripts/{name}/subdomain");
    let en_resp = client
        .request(Method::POST, en_url)
        .bearer_auth(token)
        .json(&json!({ "enabled": true, "previews_enabled": false }))
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    if !en_resp.status().is_success() {
        let text = en_resp.text().await.unwrap_or_default();
        return Err(DeployError::Refused(scrub_token(&text, token)));
    }
    Ok(format!("https://{name}.{subdomain}.workers.dev"))
}

pub async fn cf_upload_worker(
    client: &reqwest::Client,
    token: &str,
    account_id: &str,
    script_name: &str,
    d1_database_id: &str,
    worker_js: &str,
) -> Result<(), DeployError> {
    let acc = validate_account_id(account_id)?;
    let name = validate_script_name(script_name)?;
    let (content_type, body) = build_perkules_worker_multipart(worker_js, d1_database_id)?;
    let url = format!("{CF_API}/accounts/{acc}/workers/scripts/{name}");
    let resp = client
        .request(Method::PUT, url)
        .bearer_auth(token)
        .header("Content-Type", content_type)
        .body(body)
        .send()
        .await
        .map_err(|e| DeployError::Network(scrub_token(&e.to_string(), token)))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if status.as_u16() == 401 {
        return Err(DeployError::Expired);
    }
    if status.as_u16() == 403 {
        return Err(DeployError::NoAccess);
    }
    if status.as_u16() == 402 {
        return Err(DeployError::PlanLimit(scrub_token(&text, token)));
    }
    if !status.is_success() {
        return Err(DeployError::Refused(scrub_token(&text, token)));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multipart_binds_d1_only_with_zero_r2_or_durable_objects() {
        let uuid = "11111111-2222-4333-8444-555555555555";
        let (ct, body) = build_perkules_worker_multipart("export default {};", uuid).expect("multipart ok");
        assert!(ct.starts_with("multipart/form-data; boundary="));
        let text = String::from_utf8(body).expect("utf8 body");
        assert!(text.contains("\"type\":\"d1\""));
        assert!(text.contains("\"name\":\"DB\""));
        assert!(text.contains("\"keep_bindings\":[\"secret_text\"]"));
        assert!(!text.contains("r2_buckets"));
        assert!(!text.contains("durable_object"));
    }

    #[test]
    fn validates_account_ids_d1_uuids_and_scrubs_tokens() {
        assert_eq!(scrub_token("failed using tok123xyz here", "tok123xyz"), "failed using ... here");
        assert_eq!(validate_script_name("Perkules-Hub").unwrap(), "perkules-hub");
        assert!(validate_script_name("-bad").is_err());
        assert_eq!(validate_d1_name("Startup_Perks_DB").unwrap(), "Startup_Perks_DB");
        assert!(validate_d1_name("-bad").is_err());
        assert!(validate_d1_name("bad/name").is_err());
        assert!(validate_account_id("0123456789abcdef0123456789abcdef").is_ok());
        assert!(validate_account_id("short").is_err());
        assert!(validate_d1_database_id("11111111-2222-4333-8444-555555555555").is_ok());
        assert!(validate_d1_database_id("not-a-uuid").is_err());
    }
}
