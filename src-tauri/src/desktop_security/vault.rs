use super::{legacy, Action, Preferences, Status};
use crate::{userbot_security::win as dpapi, windows_startup::private_directory};
use aes_gcm::{
    aead::{Aead, Payload},
    Aes256Gcm, KeyInit, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};
use subtle::ConstantTimeEq;
use tauri::AppHandle;
use zeroize::Zeroizing;

const SCHEMA: u32 = 1;
const ROUNDS: u32 = 600_000;
const MAX_DATA: usize = 16 * 1024 * 1024;
const MAX_RETRY_MS: u64 = 300_000;
const BAD_STATE: &str = "本地安全数据无法校验。请保留原始数据并重新启动客户端。";
const STORAGE_ERROR: &str = "无法读写本地安全数据";
type Secret = Zeroizing<[u8; 32]>;
type Result<T> = std::result::Result<T, String>;

static DIRECTORIES: OnceLock<Directories> = OnceLock::new();
static ACTIONS: Mutex<()> = Mutex::new(());
static VAULT: Mutex<Option<Vault>> = Mutex::new(None);

struct Directories {
    vault: PathBuf,
    sidecar: PathBuf,
    legacy: PathBuf,
}

pub fn prepare(local: PathBuf, home: PathBuf) -> Result<()> {
    let app_dir = local.parent().ok_or(STORAGE_ERROR)?;
    fs::create_dir_all(app_dir).map_err(|_| STORAGE_ERROR)?;
    if fs::symlink_metadata(app_dir)
        .map_err(|_| STORAGE_ERROR)?
        .file_attributes()
        & 0x400
        != 0
    {
        return Err("本地数据目录不能是重定向目录".into());
    }
    private_directory(&local)?;
    let vault = local.join("vault-v1");
    let sidecar = local.join("sidecar-v1");
    private_directory(&vault)?;
    private_directory(&sidecar)?;
    // Match 1.0.62's directory precedence for one-time migration only.
    let legacy = std::env::var_os("YH_DATA_DIR")
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            fs::read_to_string(home.join(".yhchat-dir"))
                .ok()
                .and_then(|s| {
                    let s = s.trim();
                    (!s.is_empty()).then(|| PathBuf::from(s))
                })
        })
        .unwrap_or_else(|| home.join("Documents").join("yhchat"));
    DIRECTORIES
        .set(Directories {
            vault,
            sidecar,
            legacy,
        })
        .map_err(|_| STORAGE_ERROR.into())
}

fn dirs() -> Result<&'static Directories> {
    DIRECTORIES.get().ok_or_else(|| STORAGE_ERROR.into())
}
pub fn sidecar_directory() -> Option<&'static Path> {
    DIRECTORIES.get().map(|paths| paths.sidecar.as_path())
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum KeySlot {
    // Stored inside the DPAPI-protected, authenticated record until a PIN is configured.
    Device { key: String },
    // The weak old verifier is held only in the protected record until PIN rotation.
    Legacy { hash: String, key: String },
    Pin { salt: [u8; 16], wrapped: String },
}
impl KeySlot {
    fn has_pin(&self) -> bool {
        !matches!(self, Self::Device { .. })
    }
}

#[derive(Clone, Deserialize, Serialize)]
struct Record {
    schema: u32,
    slot: KeySlot,
    preferences: Preferences,
    locked: bool,
    failures: u32,
    retry_at_ms: u64,
    migrated: bool,
    #[serde(default)]
    browser_migrated: bool,
}

#[derive(Deserialize, Serialize)]
struct Signed {
    data: String,
    mac: String,
}

struct Vault {
    record: Record,
    signing_key: Secret,
    content_key: Option<Secret>,
    legacy_verified: bool,
}

fn epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn decode_key(encoded: &str) -> Result<Secret> {
    let bytes = Zeroizing::new(B64.decode(encoded).map_err(|_| BAD_STATE)?);
    let key = <[u8; 32]>::try_from(bytes.as_slice()).map_err(|_| BAD_STATE)?;
    Ok(Zeroizing::new(key))
}

fn sign(key: &[u8], data: &str) -> Hmac<Sha256> {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).expect("HMAC accepts 32-byte keys");
    mac.update(b"YunhuLaoda lock record v1\0");
    mac.update(data.as_bytes());
    mac
}

fn pin_key(pin: &str, salt: &[u8; 16]) -> Secret {
    let mut key = Zeroizing::new([0; 32]);
    pbkdf2::pbkdf2_hmac::<Sha256>(pin.as_bytes(), salt, ROUNDS, &mut *key);
    key
}

fn encrypt(key: &Secret, label: &str, data: &[u8]) -> Result<Vec<u8>> {
    let nonce = dpapi::random_bytes::<12>()?;
    let cipher = Aes256Gcm::new((&**key).into());
    let mut output = nonce.to_vec();
    output.extend(
        cipher
            .encrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: data,
                    aad: label.as_bytes(),
                },
            )
            .map_err(|_| STORAGE_ERROR)?,
    );
    Ok(output)
}

fn decrypt(key: &Secret, label: &str, data: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if data.len() < 28 {
        return Err(BAD_STATE.into());
    }
    let (nonce, encrypted) = data.split_at(12);
    let cipher = Aes256Gcm::new((&**key).into());
    cipher
        .decrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: encrypted,
                aad: label.as_bytes(),
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| BAD_STATE.into())
}

fn retry_delay(failures: u32) -> u64 {
    (1000u64 << failures.saturating_sub(1).min(9)).min(MAX_RETRY_MS)
}

fn valid_pin(pin: &str) -> bool {
    (6..=12).contains(&pin.len())
        && pin.bytes().all(|byte| byte.is_ascii_digit())
        && !pin.as_bytes().windows(2).all(|pair| pair[0] == pair[1])
}

fn legacy_matches(pin: &str, hash: &str) -> bool {
    if !(4..=6).contains(&pin.len()) || !pin.bytes().all(|byte| byte.is_ascii_digit()) {
        return false;
    }
    let digest = if hash.starts_with("djb2:") {
        let sum = pin.bytes().fold(5381u32, |sum, byte| {
            sum.wrapping_mul(33).wrapping_add(byte as u32)
        });
        format!("djb2:{sum:x}")
    } else {
        format!("{:x}", Sha256::digest(pin.as_bytes()))
    };
    bool::from(digest.as_bytes().ct_eq(hash.as_bytes()))
}

fn file_read(path: &Path) -> Result<Option<Vec<u8>>> {
    let info = match fs::symlink_metadata(path) {
        Ok(info) => info,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(STORAGE_ERROR.into()),
    };
    if !info.is_file()
        || info.file_attributes() & 0x400 != 0
        || info.len() > (MAX_DATA + 4096) as u64
    {
        return Err(STORAGE_ERROR.into());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(|_| STORAGE_ERROR)?
        .take((MAX_DATA + 4097) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| STORAGE_ERROR)?;
    if bytes.len() > MAX_DATA + 4096 {
        return Err(STORAGE_ERROR.into());
    }
    Ok(Some(bytes))
}

fn file_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let suffix = dpapi::random();
    if suffix.is_empty() {
        return Err(STORAGE_ERROR.into());
    }
    let temp = path.with_extension(format!("{suffix}.tmp"));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(|_| STORAGE_ERROR.into())
}

fn file_delete(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(_) => Err("无法清理旧版明文文件，请检查原数据目录的权限".into()),
    }
}

fn json_read(path: &Path) -> Result<Option<Zeroizing<Vec<u8>>>> {
    let Some(bytes) = file_read(path)?.map(Zeroizing::new) else {
        return Ok(None);
    };
    let decoded = legacy::decode(&bytes).map_err(|_| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        format!("无法解析旧版 {name}，请从可信备份恢复该文件。")
    })?;
    Ok(Some(Zeroizing::new(decoded)))
}

static REPAIR: Mutex<legacy::Snapshot> = Mutex::new(Vec::new());

fn check_legacy(dir: &Path) -> Result<()> {
    let mut repair = REPAIR.lock().map_err(|_| STORAGE_ERROR)?;
    repair.clear();
    *repair = legacy::inspect(dir, file_read)?;
    if repair.is_empty() {
        return Ok(());
    }
    let names = repair
        .iter()
        .map(|item| item.0)
        .collect::<Vec<_>>()
        .join("、");
    Err(format!("旧版 JSON 文件损坏：{names}"))
}

impl Vault {
    fn load() -> Result<Self> {
        let paths = dirs()?;
        let anchor = paths.vault.join("initialized");
        let stored = dpapi::read("lock-record")?.map(Zeroizing::new);
        let signing = dpapi::read("lock-signing-key")?.map(Zeroizing::new);
        let record;
        let signing_key;
        match (stored, signing) {
            (Some(stored), Some(signing)) => {
                let signed: Signed = serde_json::from_str(&stored).map_err(|_| BAD_STATE)?;
                signing_key = decode_key(&signing)?;
                let tag = B64.decode(&signed.mac).map_err(|_| BAD_STATE)?;
                sign(signing_key.as_slice(), &signed.data)
                    .verify_slice(&tag)
                    .map_err(|_| BAD_STATE)?;
                record = serde_json::from_str::<Record>(&signed.data).map_err(|_| BAD_STATE)?;
                if record.schema != SCHEMA {
                    return Err(BAD_STATE.into());
                }
            }
            (None, None) => {
                let legacy_dir = &paths.legacy;
                if anchor.exists()
                    || ["cache", "recall"].into_iter().any(|name| {
                        ["bin", "pending"]
                            .iter()
                            .any(|ext| paths.vault.join(format!("{name}.{ext}")).exists())
                    })
                {
                    return Err(BAD_STATE.into());
                }
                let pin_file = json_read(&legacy_dir.join("pin.json"))?;
                let pin: serde_json::Value = pin_file
                    .as_ref()
                    .map(|bytes| serde_json::from_slice(bytes))
                    .transpose()
                    .map_err(|_| BAD_STATE)?
                    .unwrap_or_default();
                check_legacy(legacy_dir)?;
                let migrated_key = Zeroizing::new(dpapi::random_bytes::<32>()?);
                let slot = match pin.get("hash") {
                    Some(value) => {
                        let hash = value
                            .as_str()
                            .filter(|hash| !hash.is_empty() && hash.len() <= 64)
                            .ok_or(BAD_STATE)?;
                        KeySlot::Legacy {
                            hash: hash.to_owned(),
                            key: B64.encode(&*migrated_key),
                        }
                    }
                    None => KeySlot::Device {
                        key: B64.encode(&*migrated_key),
                    },
                };
                let preferences = json_read(&legacy_dir.join("lock.json"))?
                    .and_then(|bytes| {
                        let value: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
                        serde_json::from_value(value.get("preferences")?.clone()).ok()
                    })
                    .unwrap_or_default();
                record = Record {
                    schema: SCHEMA,
                    locked: slot.has_pin(),
                    slot,
                    preferences,
                    failures: 0,
                    retry_at_ms: 0,
                    migrated: false,
                    browser_migrated: false,
                };
                signing_key = Zeroizing::new(dpapi::random_bytes::<32>()?);
                dpapi::write(
                    "lock-signing-key",
                    &Zeroizing::new(B64.encode(&*signing_key)),
                )?;
                Self::persist(&record, &signing_key)?;
            }
            _ => return Err(BAD_STATE.into()),
        }
        if !anchor.exists() {
            file_write(&anchor, b"YunhuLaoda Vault v1")?;
        }
        let content_key = match &record.slot {
            KeySlot::Device { key } => Some(decode_key(key)?),
            // Always require PIN on a fresh process, even if the last session ended unlocked.
            KeySlot::Legacy { .. } | KeySlot::Pin { .. } => None,
        };
        let mut vault = Self {
            record,
            content_key,
            signing_key,
            legacy_verified: false,
        };
        vault.migrate()?;
        if let Some(key) = &vault.content_key {
            vault.finish_caches(key)?;
        }
        Ok(vault)
    }

    fn persist(record: &Record, key: &Secret) -> Result<()> {
        let data = serde_json::to_string(record).map_err(|_| BAD_STATE)?;
        let mac = B64.encode(sign(key.as_slice(), &data).finalize().into_bytes());
        let signed =
            Zeroizing::new(serde_json::to_string(&Signed { data, mac }).map_err(|_| BAD_STATE)?);
        dpapi::write("lock-record", &signed)
    }

    fn update(&mut self, record: Record) -> Result<()> {
        Self::persist(&record, &self.signing_key)?;
        self.record = record;
        Ok(())
    }

    fn migrate(&mut self) -> Result<()> {
        if self.record.migrated {
            return Ok(());
        }
        let dirs = dirs()?;
        check_legacy(&dirs.legacy)?;
        for name in ["accounts", "session", "relay", "cache", "recall"] {
            let old = dirs.legacy.join(format!("{name}.json"));
            if let Some(data) = json_read(&old)? {
                if Self::is_cache(name) {
                    let pending = dirs.vault.join(format!("{name}.pending"));
                    if !pending.exists() && !dirs.vault.join(format!("{name}.bin")).exists() {
                        file_write(&pending, &dpapi::transform(&data, true)?)?;
                    } else {
                        // A pre-existing vault may contain different data. Keep both.
                        continue;
                    }
                    let saved = file_read(&pending)?.ok_or(STORAGE_ERROR)?;
                    if dpapi::transform(&saved, false)? != *data {
                        return Err(STORAGE_ERROR.into());
                    }
                } else {
                    let text = std::str::from_utf8(&data).map_err(|_| BAD_STATE)?;
                    if let Some(existing) = dpapi::read(name)? {
                        if existing != text {
                            continue;
                        }
                    } else {
                        dpapi::write(name, text)?;
                    }
                    if dpapi::read(name)?.as_deref() != Some(text) {
                        return Err(STORAGE_ERROR.into());
                    }
                }
                if json_read(&old)?.as_deref() != Some(&*data) {
                    return Err("旧版文件正在变化，请关闭旧客户端后重试。".into());
                } else {
                    file_delete(&old)?;
                }
            }
        }
        // Preserve download preferences when moving the sidecar to its private data directory.
        let old_downloads = dirs.legacy.join("download-settings.json");
        let downloads = dirs.sidecar.join("download-settings.json");
        if !downloads.exists() {
            if let Some(data) = json_read(&old_downloads)? {
                file_write(&downloads, &data)?;
            }
        }
        file_delete(&dirs.legacy.join("pin.json"))?;
        file_delete(&dirs.legacy.join("lock.json"))?;
        let mut record = self.record.clone();
        record.migrated = true;
        self.update(record)
    }

    fn import_browser(
        &mut self,
        values: &std::collections::BTreeMap<String, String>,
    ) -> Result<()> {
        if self.record.browser_migrated {
            return Ok(());
        }
        let object = |name: &str| -> Result<serde_json::Value> {
            let Some(raw) = values.get(name) else {
                return Ok(serde_json::json!({}));
            };
            if raw.len() > MAX_DATA {
                return Err(STORAGE_ERROR.into());
            }
            serde_json::from_str(raw).map_err(|_| "旧版浏览器存储数据损坏".into())
        };
        if !self.record.slot.has_pin() {
            let pin = object("pin")?;
            if let Some(hash) = pin.get("hash") {
                let hash = hash
                    .as_str()
                    .filter(|hash| !hash.is_empty() && hash.len() <= 64)
                    .ok_or(BAD_STATE)?;
                let key = self.unlocked()?;
                let mut record = self.record.clone();
                record.slot = KeySlot::Legacy {
                    hash: hash.to_owned(),
                    key: B64.encode(key.as_slice()),
                };
                record.locked = true;
                self.update(record)?;
                self.content_key = None;
            }
        }
        for name in ["accounts", "session", "relay", "cache", "recall"] {
            let mut value = object(name)?;
            if name == "session" && value.get("token").is_none() {
                if let Some(token) = values
                    .get("token")
                    .filter(|s| !s.is_empty() && s.len() < 4096)
                {
                    if let Some(fields) = value.as_object_mut() {
                        fields.insert("token".into(), serde_json::Value::String(token.clone()));
                        if let Some(device) = values.get("device").filter(|s| s.len() < 4096) {
                            fields
                                .insert("device".into(), serde_json::Value::String(device.clone()));
                        }
                    }
                }
            }
            if value.as_object().is_none_or(|fields| fields.is_empty()) {
                continue;
            }
            let json = Zeroizing::new(value.to_string());
            if Self::is_cache(name) {
                let pending = dirs()?.vault.join(format!("{name}.pending"));
                if !pending.exists() && !Self::cache_path(name)?.exists() {
                    file_write(&pending, &dpapi::transform(json.as_bytes(), true)?)?;
                }
            } else if dpapi::read(name)?.is_none() {
                dpapi::write(name, &json)?;
            }
        }
        if let Some(key) = &self.content_key {
            self.finish_caches(key)?;
        }
        let mut record = self.record.clone();
        record.browser_migrated = true;
        self.update(record)
    }

    fn finish_caches(&self, key: &Secret) -> Result<()> {
        for name in ["cache", "recall"] {
            let pending = dirs()?.vault.join(format!("{name}.pending"));
            if let Some(data) = file_read(&pending)? {
                let destination = Self::cache_path(name)?;
                if !destination.exists() {
                    let data = Zeroizing::new(dpapi::transform(&data, false)?);
                    file_write(&destination, &encrypt(key, name, &data)?)?;
                }
                file_delete(&pending)?;
            }
        }
        Ok(())
    }

    fn is_cache(name: &str) -> bool {
        matches!(name, "cache" | "recall")
    }
    fn cache_path(name: &str) -> Result<PathBuf> {
        Ok(dirs()?.vault.join(format!("{name}.bin")))
    }

    fn unlocked(&self) -> Result<&Secret> {
        self.content_key
            .as_ref()
            .ok_or_else(|| "请先解锁客户端".into())
    }

    fn remaining(&self) -> u64 {
        self.record
            .retry_at_ms
            .saturating_sub(epoch_ms())
            .min(MAX_RETRY_MS)
    }

    fn status(&self) -> Status {
        Status {
            has_pin: self.record.slot.has_pin(),
            locked: self.content_key.is_none(),
            needs_upgrade: self.legacy_verified,
            retry_ms: self.remaining(),
            preferences: self.record.preferences.clone(),
        }
    }

    fn verify(&mut self, pin: &str) -> Result<Secret> {
        let remaining = self.remaining();
        if remaining > 0 {
            return Err(format!(
                "尝试过于频繁，请在 {} 秒后重试",
                remaining.div_ceil(1000)
            ));
        }
        let result = match &self.record.slot {
            KeySlot::Legacy { hash, key } if legacy_matches(pin, hash) => Some(decode_key(key)?),
            KeySlot::Pin { salt, wrapped } if valid_pin(pin) => {
                let wrapped = B64.decode(wrapped).map_err(|_| BAD_STATE)?;
                decrypt(&pin_key(pin, salt), "YunhuLaoda cache key v1", &wrapped)
                    .ok()
                    .and_then(|bytes| <[u8; 32]>::try_from(bytes.as_slice()).ok())
                    .map(Zeroizing::new)
            }
            _ => None,
        };
        if let Some(key) = result {
            return Ok(key);
        }
        let mut record = self.record.clone();
        record.failures = record.failures.saturating_add(1);
        let wait = retry_delay(record.failures);
        record.retry_at_ms = epoch_ms().saturating_add(wait);
        // Retain the backoff in memory even if a disk or registry error prevents saving it.
        self.record = record;
        Self::persist(&self.record, &self.signing_key)?;
        Err(format!("PIN 不正确，请在 {} 秒后重试", wait.div_ceil(1000)))
    }

    fn unlock(&mut self, pin: SecretInput) -> Result<()> {
        if !self.record.slot.has_pin() || self.content_key.is_some() {
            return Ok(());
        }
        let key = self.verify(pin.as_str())?;
        if matches!(self.record.slot, KeySlot::Legacy { .. }) {
            self.legacy_verified = true;
            return Ok(());
        }
        self.finish_caches(&key)?;
        let mut record = self.record.clone();
        record.locked = false;
        record.failures = 0;
        record.retry_at_ms = 0;
        self.update(record)?;
        self.content_key = Some(key);
        Ok(())
    }

    fn set_pin(&mut self, pin: SecretInput, old_pin: Option<SecretInput>) -> Result<()> {
        if !valid_pin(&pin) {
            return Err("请输入 6–12 位数字，避免使用由同一个数字组成的 PIN".into());
        }
        let key = match &self.record.slot {
            KeySlot::Device { .. } => self.unlocked()?.clone(),
            KeySlot::Legacy { key, .. } if self.legacy_verified => decode_key(key)?,
            KeySlot::Pin { .. } if self.content_key.is_some() => {
                self.verify(old_pin.as_deref().map(String::as_str).unwrap_or_default())?
            }
            _ => return Err("请先验证当前 PIN".into()),
        };
        self.finish_caches(&key)?;
        let salt = dpapi::random_bytes::<16>()?;
        let wrapped = B64.encode(encrypt(
            &pin_key(&pin, &salt),
            "YunhuLaoda cache key v1",
            key.as_slice(),
        )?);
        let mut record = self.record.clone();
        record.slot = KeySlot::Pin { salt, wrapped };
        record.locked = false;
        record.failures = 0;
        record.retry_at_ms = 0;
        self.update(record)?;
        self.legacy_verified = false;
        self.content_key = Some(key);
        Ok(())
    }

    fn lock(&mut self) -> Result<()> {
        if !self.record.slot.has_pin() {
            return Err("请先在安全设置中创建 PIN".into());
        }
        self.content_key = None;
        self.legacy_verified = false;
        let mut record = self.record.clone();
        record.locked = true;
        self.update(record)
    }
}

type SecretInput = Zeroizing<String>;

fn loaded() -> Result<MutexGuard<'static, Option<Vault>>> {
    let mut vault = VAULT.lock().map_err(|_| STORAGE_ERROR)?;
    if vault.is_none() {
        *vault = Some(Vault::load()?);
    }
    Ok(vault)
}

pub fn with_unlocked<T>(operation: impl FnOnce() -> Result<T>) -> Result<T> {
    let vault = loaded()?;
    vault.as_ref().ok_or(STORAGE_ERROR)?.unlocked()?;
    operation()
}

fn data<T>(name: &str, operation: impl FnOnce(&Secret) -> Result<T>) -> Result<T> {
    if !matches!(
        name,
        "accounts" | "session" | "botkeys" | "userbots" | "relay" | "cache" | "recall"
    ) {
        return Err("无效的安全存储名称".into());
    }
    let vault = loaded()?;
    let key = vault.as_ref().ok_or(STORAGE_ERROR)?.unlocked()?;
    operation(key)
}

pub fn read(name: &str) -> Result<Option<String>> {
    data(name, |key| {
        if !Vault::is_cache(name) {
            return dpapi::read(name);
        }
        file_read(&Vault::cache_path(name)?)?
            .map(|bytes| {
                let plain = decrypt(key, name, &bytes)?;
                std::str::from_utf8(&plain)
                    .map(str::to_owned)
                    .map_err(|_| BAD_STATE.into())
            })
            .transpose()
    })
}

pub fn write(name: &str, value: &str) -> Result<()> {
    data(name, |key| {
        if value.len() > MAX_DATA {
            return Err("安全存储数据过大".into());
        }
        if !Vault::is_cache(name) {
            return dpapi::write(name, value);
        }
        file_write(
            &Vault::cache_path(name)?,
            &encrypt(key, name, value.as_bytes())?,
        )
    })
}

pub fn delete(name: &str) -> Result<()> {
    data(name, |_| {
        if !Vault::is_cache(name) {
            return dpapi::delete(name);
        }
        file_delete(&Vault::cache_path(name)?)
    })
}

pub fn apply(app: &AppHandle, request: Action) -> Result<Status> {
    let _action = ACTIONS.lock().map_err(|_| STORAGE_ERROR)?;
    if matches!(&request, Action::RepairLegacy) {
        let guard = VAULT.lock().map_err(|_| STORAGE_ERROR)?;
        if guard.is_some() {
            return Err("数据已加载，请重新检查。".into());
        }
        let mut repair = REPAIR.lock().map_err(|_| STORAGE_ERROR)?;
        legacy::isolate(&dirs()?.legacy, &repair, file_read, &dpapi::random())?;
        repair.clear();
    }
    let mut guard = loaded()?;
    let vault = guard.as_mut().ok_or(STORAGE_ERROR)?;
    let result = match request {
        Action::Status | Action::RepairLegacy => Ok(()),
        Action::ImportLegacy { values } => vault.import_browser(&values),
        Action::Lock => vault.lock(),
        Action::Unlock { pin } => vault.unlock(Zeroizing::new(pin)),
        Action::SetPin { old_pin, pin } => {
            vault.set_pin(Zeroizing::new(pin), old_pin.map(Zeroizing::new))
        }
        Action::Preferences { mut preferences } => {
            vault.unlocked()?;
            preferences.blur_minutes = preferences.blur_minutes.min(1440);
            let mut record = vault.record.clone();
            record.preferences = preferences;
            vault.update(record)
        }
    };
    let status = vault.status();
    drop(guard);
    crate::privacy::apply_native_lock(app, status.locked, status.preferences.capture_protection);
    result?;
    Ok(status)
}
