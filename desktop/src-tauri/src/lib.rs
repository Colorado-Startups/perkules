//! Perkules Tauri 2 application library: PKCE OAuth (`d1:write`), OS keyring secret
//! storage, $0 cardless Cloudflare Workers + D1 deploy, and 13-AI Desktop bundle export.

pub mod bundle;
pub mod cloudflare;
pub mod github;
pub mod oauth;

use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use bundle::{ClientSnippet, build_client_bundle};
use cloudflare::{CloudflareAccount, validate_script_name};
use github::{BlueprintDraft, render_blueprint_yaml};

const KEYRING_SERVICE: &str = "org.coloradostartups.perkules";
const CF_TOKEN_NAME: &str = "cloudflare_oauth_token";
const MIGRATIONS: [(&str, &str); 3] = [
    ("0001_init.sql", include_str!("../../../worker/migrations/0001_init.sql")),
    ("0002_seed_starter.sql", include_str!("../../../worker/migrations/0002_seed_starter.sql")),
    ("0003_topic_blueprints.sql", include_str!("../../../worker/migrations/0003_topic_blueprints.sql")),
];

const D1_LEDGER_INIT_SQL: &str =
    "CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);";

#[tauri::command]
fn preview_blueprint_command(draft: BlueprintDraft) -> Result<String, String> {
    render_blueprint_yaml(&draft)
}

#[tauri::command]
fn generate_ai_bundle_command(mcp_url: String, slug: String) -> Result<Vec<ClientSnippet>, String> {
    build_client_bundle(&mcp_url, &slug)
}

#[tauri::command]
async fn start_cloudflare_pkce(app: AppHandle, client_id: String) -> Result<Vec<CloudflareAccount>, String> {
    let pkce = oauth::create_pkce_challenge()?;
    let (listener, redirect_uri) = oauth::bind_loopback().await?;
    let auth_url = oauth::build_authorize_url(&client_id, &redirect_uri, &pkce)?;
    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("failed to launch browser for Cloudflare OAuth: {e}"))?;
    let cb = oauth::wait_for_callback(listener, &pkce.state).await?;
    let http = reqwest::Client::new();
    let res = http
        .post(oauth::DEFAULT_CF_TOKEN_URL)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", client_id.trim()),
            ("code", cb.code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", pkce.verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Cloudflare token exchange failed: {e}"))?;
    let body: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Cloudflare token parse failed: {e}"))?;
    let access_token = body
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| String::from("Cloudflare token response missing access_token"))?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, CF_TOKEN_NAME)
        .map_err(|e| format!("Keyring error: {e}"))?;
    entry
        .set_password(access_token)
        .map_err(|e| format!("Keyring save error: {e}"))?;
    cloudflare::cf_list_accounts(&http, access_token)
        .await
        .map_err(|e| format!("{e:?}"))
}

#[tauri::command]
async fn deploy_perkules_worker(
    app: AppHandle,
    account_id: String,
    script_name: String,
    d1_database_name: Option<String>,
    worker_js_override: Option<String>,
) -> Result<String, String> {
    let clean_name = validate_script_name(&script_name).map_err(|e| format!("{e:?}"))?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, CF_TOKEN_NAME)
        .map_err(|e| format!("Keyring error: {e}"))?;
    let token = entry
        .get_password()
        .map_err(|_| String::from("Cloudflare session missing; sign in first"))?;
    let worker_js = match worker_js_override {
        Some(text) if !text.trim().is_empty() => text,
        _ => {
            let res_path = app
                .path()
                .resolve("worker.mjs", tauri::path::BaseDirectory::Resource)
                .map_err(|e| format!("Bundled worker.mjs unavailable: {e}"))?;
            std::fs::read_to_string(res_path).map_err(|e| format!("Failed reading worker.mjs: {e}"))?
        }
    };
    let http = reqwest::Client::new();
    let explicit_db = d1_database_name.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let d1_id = match explicit_db {
        Some(name) => cloudflare::cf_ensure_d1_database(&http, &token, &account_id, name)
            .await
            .map_err(|e| format!("{e:?}"))?,
        None => match cloudflare::cf_existing_worker_d1_id(&http, &token, &account_id, &clean_name)
            .await
            .map_err(|e| format!("{e:?}"))?
        {
            Some(existing_id) => existing_id,
            None => cloudflare::cf_ensure_d1_database(&http, &token, &account_id, &format!("{clean_name}-db"))
                .await
                .map_err(|e| format!("{e:?}"))?,
        },
    };
    let initialized = cloudflare::cf_has_table(&http, &token, &account_id, &d1_id, "hub_config")
        .await
        .map_err(|e| format!("{e:?}"))?;
    cloudflare::cf_apply_d1_sql(&http, &token, &account_id, &d1_id, D1_LEDGER_INIT_SQL)
        .await
        .map_err(|e| format!("{e:?}"))?;
    if !initialized {
        for (name, sql) in MIGRATIONS {
            cloudflare::cf_apply_d1_sql(&http, &token, &account_id, &d1_id, sql)
                .await
                .map_err(|e| format!("{e:?}"))?;
            cloudflare::cf_apply_d1_sql(
                &http,
                &token,
                &account_id,
                &d1_id,
                &format!("INSERT OR IGNORE INTO d1_migrations (name) VALUES ('{name}');"),
            )
            .await
            .map_err(|e| format!("{e:?}"))?;
        }
    } else {
        for (name, _) in MIGRATIONS {
            cloudflare::cf_apply_d1_sql(
                &http,
                &token,
                &account_id,
                &d1_id,
                &format!("INSERT OR IGNORE INTO d1_migrations (name) VALUES ('{name}');"),
            )
            .await
            .map_err(|e| format!("{e:?}"))?;
        }
    }
    cloudflare::cf_upload_worker(&http, &token, &account_id, &clean_name, &d1_id, &worker_js)
        .await
        .map_err(|e| format!("{e:?}"))?;
    cloudflare::cf_enable_workers_dev_subdomain(&http, &token, &account_id, &clean_name)
        .await
        .map_err(|e| format!("{e:?}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            preview_blueprint_command,
            generate_ai_bundle_command,
            start_cloudflare_pkce,
            deploy_perkules_worker
        ])
        .run(tauri::generate_context!())
        .expect("error while running Perkules");
}
