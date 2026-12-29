//! Serialize notification publication with locking, so a pending Toast cannot reappear after lock.
use std::sync::{Mutex, atomic::{AtomicBool, Ordering}};
use tauri::{AppHandle, Manager, WebviewWindow};
pub static NOTIFICATION_GATE: Mutex<bool> = Mutex::new(cfg!(windows));
static CAPTURE: AtomicBool = AtomicBool::new(false);
pub fn capture_enabled() -> bool { CAPTURE.load(Ordering::SeqCst) }
#[tauri::command]
pub fn set_privacy(app: AppHandle, window: WebviewWindow, locked: bool, capture: bool) -> Result<(), String> {
    if window.label() != "main" { return Err("安全设置来源无效".into()); }
    #[cfg(windows)]
    crate::desktop_security::with_unlocked(|| {
        if locked { return Err("请使用本地安全锁".into()); }
        Ok(())
    })?;
    apply_native_lock(&app, locked, capture);
    Ok(())
}

pub fn apply_native_lock(app: &AppHandle, locked: bool, capture: bool) {
    let Ok(mut gate) = NOTIFICATION_GATE.lock() else { return; };
    let was_locked = *gate;
    *gate = locked;
    if locked && !was_locked { crate::notifications::clear(); }
    CAPTURE.store(capture, Ordering::SeqCst);
    for (label, win) in app.webview_windows() {
        if locked && label != "main" { let _ = win.close(); }
        else { let _ = win.set_content_protected(capture); }
    }
}

/// A reduced WebView memory target keeps background Bots running. Unsupported runtimes fall back safely.
pub fn reduce_webview_memory(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    let _ = window.with_webview(|webview| unsafe {
        use windows_core::Interface;
        use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW};
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(v19) = core.cast::<ICoreWebView2_19>() { let _ = v19.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW); }
        }
    });
    #[cfg(not(windows))]
    let _ = window;
}
