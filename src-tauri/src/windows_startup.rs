//! Establish the WebView and filesystem security settings before spawning either process.
use std::{
    ffi::OsStr,
    fs,
    os::windows::{ffi::OsStrExt, fs::MetadataExt},
    path::Path,
};
use windows::{
    core::{PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, GetLastError, LocalFree, ERROR_ALREADY_EXISTS, HANDLE, HLOCAL},
        Security::{
            Authorization::{
                ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
            },
            GetTokenInformation, SetFileSecurityW, TokenUser, DACL_SECURITY_INFORMATION,
            PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES,
            TOKEN_QUERY, TOKEN_USER,
        },
        Storage::FileSystem::{CreateDirectoryW, FILE_ATTRIBUTE_REPARSE_POINT},
        System::Threading::{CreateMutexW, GetCurrentProcess, OpenProcessToken},
    },
};
use winreg::{
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY},
    RegKey,
};

fn wide(value: &OsStr) -> Vec<u16> {
    value.encode_wide().chain([0]).collect()
}

struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

struct Local(HLOCAL);
impl Drop for Local {
    fn drop(&mut self) {
        unsafe {
            let _ = LocalFree(self.0);
        }
    }
}

fn current_sid() -> windows::core::Result<String> {
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        let token = Handle(token);
        let mut len = 0;
        let _ = GetTokenInformation(token.0, TokenUser, None, 0, &mut len);
        if len == 0 {
            return Err(windows::core::Error::from_win32());
        }
        let mut bytes = vec![0usize; (len as usize).div_ceil(std::mem::size_of::<usize>())];
        GetTokenInformation(
            token.0,
            TokenUser,
            Some(bytes.as_mut_ptr().cast()),
            len,
            &mut len,
        )?;
        let user = &*bytes.as_ptr().cast::<TOKEN_USER>();
        let mut sid = PWSTR::null();
        ConvertSidToStringSidW(user.User.Sid, &mut sid)?;
        let _sid = Local(HLOCAL(sid.0.cast()));
        sid.to_string().map_err(windows::core::Error::from)
    }
}

pub fn private_directory(path: &Path) -> Result<(), String> {
    let context = || "无法设置本地安全数据目录的 Windows 权限".to_owned();
    let sid = current_sid().map_err(|_| context())?;
    let descriptor_text = wide(OsStr::new(&format!(
        "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;{sid})"
    )));
    let path_wide = wide(path.as_os_str());
    unsafe {
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            PCWSTR(descriptor_text.as_ptr()),
            1,
            &mut descriptor,
            None,
        )
        .map_err(|_| context())?;
        let _descriptor = Local(HLOCAL(descriptor.0));
        let attributes = SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor.0,
            bInheritHandle: false.into(),
        };
        if let Err(error) = CreateDirectoryW(PCWSTR(path_wide.as_ptr()), Some(&attributes)) {
            if error.code() != ERROR_ALREADY_EXISTS.to_hresult() {
                return Err(context());
            }
        }
        let info = fs::symlink_metadata(path).map_err(|_| context())?;
        if !info.is_dir() || info.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
            return Err(context());
        }
        SetFileSecurityW(
            PCWSTR(path_wide.as_ptr()),
            DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
            descriptor,
        )
        .ok()
        .map_err(|_| context())
    }
}

pub fn prepare_process() -> Result<impl Drop, String> {
    let sid = current_sid().map_err(|_| "无法识别当前 Windows 用户")?;
    let name = wide(OsStr::new(&format!(r"Global\YunhuLaoda-Desktop-{sid}")));
    let instance = unsafe {
        let handle = CreateMutexW(None, false, PCWSTR(name.as_ptr()))
            .map_err(|_| "无法建立客户端单实例保护")?;
        let already_running = GetLastError() == ERROR_ALREADY_EXISTS;
        let handle = Handle(handle);
        if already_running {
            return Err("此 Windows 用户已经打开了Yaply".into());
        }
        handle
    };

    // Prevent inherited debugger settings. A non-empty safe value takes precedence
    // over registry AdditionalBrowserArguments on supported WebView2 runtimes.
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--disable-background-networking",
    );
    for name in [
        "WEBVIEW2_WAIT_FOR_SCRIPT_DEBUGGER",
        "WEBVIEW2_PIPE_FOR_SCRIPT_DEBUGGER",
        "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
        "WEBVIEW2_USER_DATA_FOLDER",
        "WEBVIEW2_RELEASE_CHANNEL_PREFERENCE",
        "WEBVIEW2_CHANNEL_SEARCH_KIND",
        "WEBVIEW2_RELEASE_CHANNELS",
    ] {
        std::env::remove_var(name);
    }
    // Prevent WebView2 from launching a custom runtime or reusing another app's profile.
    // Explicitly check both policy registry views before creating any WebView.
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [KEY_WOW64_32KEY, KEY_WOW64_64KEY] {
            for policy in [
                "BrowserExecutableFolder",
                "UserDataFolder",
                "AdditionalBrowserArguments",
            ] {
                let path = format!(r"Software\Policies\Microsoft\Edge\WebView2\{policy}");
                let key = match RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ | view) {
                    Ok(key) => key,
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                    Err(_) => return Err("无法验证 WebView2 的 Windows 策略".into()),
                };
                let exe = std::env::current_exe().ok();
                let exe_name = exe
                    .as_ref()
                    .and_then(|p| p.file_name())
                    .and_then(OsStr::to_str)
                    .unwrap_or_default();
                for name in ["*", exe_name, "com.richkobe.yunhulaoda"] {
                    if name.is_empty() {
                        continue;
                    }
                    let args = match key.get_value::<String, _>(name) {
                        Ok(args) => args,
                        Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                        Err(_) => return Err("WebView2 的 Windows 策略格式无效".into()),
                    };
                    if args.trim().is_empty() {
                        continue;
                    }
                    let normalized = args.to_ascii_lowercase();
                    if policy != "AdditionalBrowserArguments"
                        || [
                            "remote-debugging",
                            "user-data-dir",
                            "browser-subprocess-path",
                            "load-extension",
                            "disable-web-security",
                            "no-sandbox",
                        ]
                        .iter()
                        .any(|arg| normalized.contains(arg))
                    {
                        return Err("WebView2 的 Windows 策略启用了不安全的浏览器参数".into());
                    }
                }
            }
        }
    }
    Ok(instance)
}

pub fn show_startup_error(error: &str) {
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
    let title = wide(OsStr::new("Yaply"));
    let error = wide(OsStr::new(error));
    unsafe {
        MessageBoxW(
            None,
            PCWSTR(error.as_ptr()),
            PCWSTR(title.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}
