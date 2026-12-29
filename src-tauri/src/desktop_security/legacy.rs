use sha2::{Digest, Sha256};
use std::{fs, path::Path};

#[derive(Debug, PartialEq)]
pub enum Problem {
    Encoding,
    Unsupported,
    Broken,
}

pub fn decode(raw: &[u8]) -> Result<Vec<u8>, Problem> {
    let mut data = if raw.starts_with(&[255, 254]) || raw.starts_with(&[254, 255]) {
        let mut pairs = raw[2..].chunks_exact(2);
        let units: Vec<u16> = pairs
            .by_ref()
            .map(|p| {
                if raw[0] == 255 {
                    u16::from_le_bytes([p[0], p[1]])
                } else {
                    u16::from_be_bytes([p[0], p[1]])
                }
            })
            .collect();
        if !pairs.remainder().is_empty() {
            return Err(Problem::Encoding);
        }
        String::from_utf16(&units)
            .map_err(|_| Problem::Encoding)?
            .into_bytes()
    } else {
        raw.strip_prefix(&[239, 187, 191]).unwrap_or(raw).to_vec()
    };
    std::str::from_utf8(&data).map_err(|_| Problem::Encoding)?;
    while matches!(data.last(), Some(0 | 9 | 10 | 13 | 32)) {
        data.pop();
    }
    if data.is_empty() {
        return Err(Problem::Broken);
    }
    if data.contains(&0) {
        return Err(Problem::Encoding);
    }
    if let Err(e) = serde_json::from_slice::<serde_json::Value>(&data) {
        let message = e.to_string();
        if e.is_data()
            || message.contains("recursion limit")
            || message.contains("out of range")
            || message.contains("surrogate")
            || message.contains("unicode code point")
        {
            return Err(Problem::Unsupported);
        }
        return Err(Problem::Broken);
    }
    Ok(data)
}

pub type Snapshot = Vec<(&'static str, [u8; 32])>;
pub fn inspect(
    dir: &Path,
    read: fn(&Path) -> Result<Option<Vec<u8>>, String>,
) -> Result<Snapshot, String> {
    let mut bad = vec![];
    for name in [
        "lock.json",
        "accounts.json",
        "session.json",
        "relay.json",
        "cache.json",
        "recall.json",
        "download-settings.json",
    ] {
        let Some(raw) = read(&dir.join(name))
            .map_err(|_| format!("无法读取 {name}，请检查文件权限、大小及目录。"))?
        else {
            continue;
        };
        match decode(&raw) {
            Ok(_) => (),
            Err(Problem::Broken) => bad.push((name, Sha256::digest(&raw).into())),
            Err(_) => return Err(format!("{name} 编码或格式暂不支持，已保留原文件。")),
        }
    }
    Ok(bad)
}

pub fn isolate(
    dir: &Path,
    expected: &Snapshot,
    read: fn(&Path) -> Result<Option<Vec<u8>>, String>,
    suffix: &str,
) -> Result<(), String> {
    if expected.is_empty() || suffix.is_empty() || inspect(dir, read)? != *expected {
        return Err("文件已变化，请重新检查。".into());
    }
    for (name, hash) in expected {
        let path = dir.join(name);
        let target = dir.join(format!("{name}.{suffix}.damaged"));
        let raw = read(&path)?.ok_or("文件已变化，请重新检查。")?;
        if Sha256::digest(&raw)[..] != hash[..] || target.try_exists().unwrap_or(true) {
            return Err("文件已变化，请重新检查。".into());
        }
        fs::rename(&path, &target)
            .map_err(|_| format!("无法移除 {name}，请关闭旧版客户端并检查目录权限。"))?;
        if read(&target)?.as_deref() != Some(raw.as_slice()) {
            if !path.try_exists().unwrap_or(true) {
                let _ = fs::rename(&target, &path);
            }
            return Err("文件已变化，请检查原目录及 .damaged 备份。".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn read(path: &Path) -> Result<Option<Vec<u8>>, String> {
        match fs::read(path) {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    #[test]
    fn legacy_encodings() {
        let text = r#"{"内容":"消息"}"#;
        for prefix in ["", "\u{feff}"] {
            assert_eq!(
                decode(format!("{prefix}{text}\0\0").as_bytes()).unwrap(),
                text.as_bytes()
            );
        }
        for little in [true, false] {
            let raw: Vec<u8> = format!("\u{feff}{text}")
                .encode_utf16()
                .flat_map(|v| {
                    if little {
                        v.to_le_bytes()
                    } else {
                        v.to_be_bytes()
                    }
                })
                .collect();
            assert_eq!(decode(&raw).unwrap(), text.as_bytes());
        }
        assert_eq!(decode(&[0xff, 0x80]), Err(Problem::Encoding));
        assert_eq!(decode(b"1e999"), Err(Problem::Unsupported));
        assert_eq!(decode(b"{"), Err(Problem::Broken));
    }
    #[test]
    fn mixed_directory() {
        let dir = std::env::temp_dir().join(format!("yh-legacy-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        for (file, data) in [
            ("accounts.json", "{}"),
            ("pin.json", "{"),
            ("unrelated.json", "{"),
            ("cache.json", "["),
            ("session.json", ""),
        ] {
            fs::write(dir.join(file), data).unwrap();
        }
        let bad = inspect(&dir, read).unwrap();
        assert_eq!(bad.len(), 2);
        fs::write(dir.join("cache.json"), "[]").unwrap();
        assert!(isolate(&dir, &bad, read, "test").is_err());
        assert!(dir.join("session.json").exists());
        fs::write(dir.join("cache.json"), "[1").unwrap();
        assert!(isolate(&dir, &bad, read, "test").is_err());
        isolate(&dir, &inspect(&dir, read).unwrap(), read, "test").unwrap();
        assert!(inspect(&dir, read).unwrap().is_empty());
        assert_eq!(
            fs::read(dir.join("cache.json.test.damaged")).unwrap(),
            b"[1"
        );
        for file in ["accounts.json", "pin.json", "unrelated.json"] {
            assert!(dir.join(file).exists())
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
