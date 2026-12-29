#[cfg(windows)]
fn with_runtime<T>(run: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|error| error.to_string())?;
    struct Runtime;
    impl Drop for Runtime {
        fn drop(&mut self) {
            unsafe { RoUninitialize() };
        }
    }
    let _runtime = Runtime;
    run()
}

#[tauri::command]
pub async fn list_call_tts_voices() -> Result<Vec<(String, String)>, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(|| with_runtime(|| {
        use windows::Media::SpeechSynthesis::SpeechSynthesizer;
        let voices = SpeechSynthesizer::AllVoices().map_err(|error| error.to_string())?;
        let mut result = Vec::new();
        for voice in voices {
            let id = voice.Id().map_err(|error| error.to_string())?.to_string();
            let name = voice.DisplayName().map_err(|error| error.to_string())?.to_string();
            let language = voice.Language().map_err(|error| error.to_string())?.to_string();
            result.push((id, format!("{name} · {language}")));
        }
        Ok(result)
    })).await.map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    Err("Windows 语音合成不可用".into())
}

#[tauri::command]
pub async fn synthesize_call_tts(text: String, voice_id: String) -> Result<tauri::ipc::Response, String> {
    if text.trim().is_empty() || text.chars().count() > 300 {
        return Err("请输入 1 到 300 个字符".into());
    }
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || with_runtime(|| {
        use windows::core::HSTRING;
        use windows::Media::SpeechSynthesis::SpeechSynthesizer;
        use windows::Storage::Streams::DataReader;

        let synthesize = || -> windows::core::Result<Option<Vec<u8>>> {
            let engine = SpeechSynthesizer::new()?;
            if !voice_id.is_empty() {
                let voices = SpeechSynthesizer::AllVoices()?;
                if let Some(voice) = voices.into_iter().find(|voice| voice.Id().is_ok_and(|id| id.to_string() == voice_id)) {
                    engine.SetVoice(&voice)?;
                }
            }
            let stream = engine.SynthesizeTextToStreamAsync(&HSTRING::from(text))?.get()?;
            let size = stream.Size()?;
            if size == 0 || size > 16 * 1024 * 1024 {
                return Ok(None);
            }
            let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
            if u64::from(reader.LoadAsync(size as u32)?.get()?) != size {
                return Ok(None);
            }
            let mut bytes = vec![0; size as usize];
            reader.ReadBytes(&mut bytes)?;
            Ok(Some(bytes))
        };
        synthesize().map_err(|error| error.to_string())?
            .map(tauri::ipc::Response::new).ok_or_else(|| "无法读取合成语音".into())
    })).await.map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = voice_id;
        Err("Windows 语音合成不可用".into())
    }
}
