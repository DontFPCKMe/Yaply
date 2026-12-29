//! Native lock state and confidential desktop data. The renderer never receives PIN material.
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, WebviewWindow};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Preferences {
    pub minimize: bool,
    pub blur_minutes: u16,
    pub capture_protection: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    has_pin: bool,
    locked: bool,
    needs_upgrade: bool,
    retry_ms: u64,
    preferences: Preferences,
}

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Action {
    Status,
    RepairLegacy,
    ImportLegacy {
        values: std::collections::BTreeMap<String, String>,
    },
    Lock,
    Unlock {
        pin: String,
    },
    SetPin {
        pin: String,
        old_pin: Option<String>,
    },
    Preferences {
        preferences: Preferences,
    },
}

#[cfg(windows)]
mod legacy;
#[cfg(windows)]
mod vault;
#[cfg(windows)]
pub use vault::{delete, prepare, read, sidecar_directory, with_unlocked, write};

#[tauri::command]
pub async fn desktop_security(
    app: AppHandle,
    window: WebviewWindow,
    request: Action,
) -> Result<Status, String> {
    if window.label() != "main" || !window.url().is_ok_and(|url| crate::is_sidecar_url(&url)) {
        return Err("安全设置来源无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // Locking can only remove access. Complete it even if the sidecar is restarting.
        if !matches!(&request, Action::Lock) {
            crate::userbot_security::verify_sidecar()?;
        }
        #[cfg(windows)]
        {
            vault::apply(&app, request)
        }
        #[cfg(not(windows))]
        {
            let _ = (app, request);
            Err("系统安全存储仅支持 Windows".into())
        }
    })
    .await
    .map_err(|_| "安全存储任务未完成".to_owned())?
}
