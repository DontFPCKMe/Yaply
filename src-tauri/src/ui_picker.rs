// Only read the file selected in the owned dialog. Never accept a path from JS.
#[tauri::command]
pub async fn pick_ui_file(window: tauri::WebviewWindow) -> Result<tauri::ipc::Response, String> {
    if window.label() != "main" || !crate::is_sidecar_url(&window.url().map_err(|e| e.to_string())?) {
        return Err("请在主窗口中导入".into());
    }
    #[cfg(windows)]
    {
        let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
        let bytes = tauri::async_runtime::spawn_blocking(move || select_file(owner))
            .await.map_err(|e| e.to_string())??;
        Ok(tauri::ipc::Response::new(bytes))
    }
    #[cfg(not(windows))]
    Err("请选择本地文件".into())
}

#[cfg(windows)]
fn select_file(owner: usize) -> Result<Vec<u8>, String> {
    use std::{ffi::OsString, io::Read, os::windows::ffi::OsStringExt, path::PathBuf};
    use windows::{core::{PCWSTR, PWSTR}, Win32::{Foundation::HWND, UI::Controls::Dialogs::*}};
    let mut buf = vec![0u16; 32768];
    let filter: Vec<u16> = "UI 设计包、组件或方案\0*.json;*.zip;*.html;*.htm\0\0".encode_utf16().collect();
    let mut dialog = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: HWND(owner as _),
        lpstrFilter: PCWSTR(filter.as_ptr()),
        nFilterIndex: 1,
        lpstrFile: PWSTR(buf.as_mut_ptr()),
        nMaxFile: buf.len() as u32,
        Flags: OFN_EXPLORER | OFN_NOCHANGEDIR | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST |
            OFN_HIDEREADONLY | OFN_DONTADDTORECENT,
        ..Default::default()
    };
    // The dialog borrows the two buffers until the synchronous call returns.
    if !unsafe { GetOpenFileNameW(&mut dialog) }.as_bool() {
        let error = unsafe { CommDlgExtendedError() }.0;
        return if error == 0 { Ok(Vec::new()) } else { Err(format!("文件选择器错误 {error}")) };
    }
    let end = buf.iter().position(|n| *n == 0).ok_or("路径过长")?;
    let path = PathBuf::from(OsString::from_wide(&buf[..end]));
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(), "json" | "zip" | "html" | "htm") { return Err("不支持的文件类型".into()); }
    let file = std::fs::File::open(&path).map_err(|e| e.to_string())?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() { return Err("请选择普通文件".into()); }
    // Binary IPC envelope: UTF-8 basename, NUL, payload. Empty response means cancel.
    let mut result = path.file_name().ok_or("无效文件名")?.to_string_lossy().as_bytes().to_vec();
    result.push(0);
    let start = result.len();
    const MAX: usize = 8 * 1024 * 1024;
    file.take((MAX+1) as u64).read_to_end(&mut result).map_err(|e| e.to_string())?;
    if result.len() - start > MAX { return Err("导入文件不能超过 8 MiB".into()); }
    Ok(result)
}
