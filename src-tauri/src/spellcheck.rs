use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};

use crate::spellcheck_core::normalize_dictionary_word;

static DICT_TMP_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpellLanguageInfo {
    pub tag: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpellcheckInfo {
    pub supported: bool,
    pub system_language: Option<String>,
    pub default_language: Option<String>,
    pub languages: Vec<SpellLanguageInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpellErrorItem {
    pub start: usize,
    pub length: usize,
    pub word: String,
    /// `"suggestions"`, `"replace"`, or `"delete"`.
    pub action: String,
    pub replacement: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpellCheckResult {
    pub supported: bool,
    pub active_language: Option<String>,
    pub errors: Vec<SpellErrorItem>,
    pub truncated: bool,
}

/// Loads, normalizes, deduplicates (case-insensitively), and sorts custom dictionary words.
pub fn load_custom_dictionary_from_path(path: &Path) -> Vec<String> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(parsed) = serde_json::from_str::<Vec<String>>(&raw) else {
        return Vec::new();
    };

    let mut out: Vec<String> = Vec::new();
    for entry in parsed {
        if let Some(word) = normalize_dictionary_word(&entry) {
            let lower = word.to_lowercase();
            if !out.iter().any(|existing| existing.to_lowercase() == lower) {
                out.push(word);
            }
        }
    }
    out.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    out
}

/// Atomically writes custom dictionary words as a pretty JSON array.
pub fn save_custom_dictionary_to_path(path: &Path, words: &[String]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create spellcheck dictionary directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(words)
        .map_err(|e| format!("Could not serialize custom dictionary: {e}"))?;

    let seq = DICT_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!("spellcheck-dictionary.{}.{seq}.tmp", std::process::id());
    let tmp_path = path.with_file_name(tmp_name);
    if fs::write(&tmp_path, &json).is_ok() && fs::rename(&tmp_path, path).is_ok() {
        return Ok(());
    }
    let _ = fs::remove_file(&tmp_path);
    fs::write(path, &json).map_err(|e| format!("Could not save custom dictionary: {e}"))
}

#[cfg(target_os = "windows")]
mod imp {
    use std::collections::HashMap;
    use std::ffi::c_void;
    use std::sync::{mpsc, OnceLock};

    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{RPC_E_CHANGED_MODE, S_FALSE, S_OK};
    use windows::Win32::Globalization::{
        GetLocaleInfoEx, GetUserDefaultLocaleName, ISpellChecker, ISpellCheckerFactory,
        ISpellingError, SpellCheckerFactory, CORRECTIVE_ACTION_DELETE, CORRECTIVE_ACTION_NONE,
        CORRECTIVE_ACTION_REPLACE, LOCALE_SLOCALIZEDDISPLAYNAME,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IEnumString,
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };

    use super::{SpellCheckResult, SpellErrorItem, SpellLanguageInfo, SpellcheckInfo};
    use crate::spellcheck_core::{
        chunk_utf16_ranges, mask_markdown_for_spellcheck, matches_word_list,
        merge_custom_suggestions, trim_markdown_edge_delimiters, DEFAULT_CHUNK_UTF16_LIMIT,
    };

    const MAX_SPELL_ERRORS: usize = 2000;
    const MAX_LANGUAGES: usize = 256;
    const CF_UNICODETEXT: u32 = 13;
    const MAX_CLIPBOARD_UTF16_UNITS: usize = 16 * 1024 * 1024;

    #[link(name = "user32")]
    extern "system" {
        fn IsClipboardFormatAvailable(format: u32) -> i32;
        fn OpenClipboard(hwnd_new_owner: *mut c_void) -> i32;
        fn GetClipboardData(format: u32) -> *mut c_void;
        fn CloseClipboard() -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalLock(hmem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(hmem: *mut c_void) -> i32;
    }

    enum WorkerRequest {
        GetInfo {
            reply: mpsc::Sender<SpellcheckInfo>,
        },
        CheckText {
            text: String,
            language: String,
            ignore_markdown: bool,
            custom_words: Vec<String>,
            ignored_words: Vec<String>,
            reply: mpsc::Sender<SpellCheckResult>,
        },
        Suggest {
            word: String,
            language: String,
            custom_words: Vec<String>,
            max_suggestions: usize,
            reply: mpsc::Sender<Vec<String>>,
        },
    }

    fn worker_tx() -> Option<&'static mpsc::Sender<WorkerRequest>> {
        static WORKER: OnceLock<Option<mpsc::Sender<WorkerRequest>>> = OnceLock::new();
        WORKER
            .get_or_init(|| {
                let (tx, rx) = mpsc::channel::<WorkerRequest>();
                let spawned = std::thread::Builder::new()
                    .name("md-reader-spellcheck".to_string())
                    .spawn(move || run_spellcheck_worker(rx));
                spawned.ok().map(|_| tx)
            })
            .as_ref()
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn enum_strings(enum_str: &IEnumString, max: usize) -> Vec<String> {
        let mut out = Vec::new();
        while out.len() < max {
            let mut item = [PWSTR::null()];
            let mut fetched = 0u32;
            let hr = unsafe { enum_str.Next(&mut item, Some(&mut fetched)) };
            if fetched == 0 || item[0].is_null() {
                break;
            }
            if let Ok(s) = unsafe { item[0].to_string() } {
                if !s.is_empty() {
                    out.push(s);
                }
            }
            unsafe {
                CoTaskMemFree(Some(item[0].as_ptr().cast()));
            }
            if hr.is_err() && hr != S_FALSE {
                break;
            }
        }
        out
    }

    fn system_locale_tag() -> Option<String> {
        let mut buf = [0u16; 85];
        let n = unsafe { GetUserDefaultLocaleName(&mut buf) };
        if n > 1 {
            let len = (n as usize).saturating_sub(1).min(buf.len());
            String::from_utf16(&buf[..len])
                .ok()
                .filter(|s| !s.is_empty())
        } else {
            None
        }
    }

    fn locale_display_name(tag: &str) -> String {
        let tag_w = to_wide_null(tag);
        let mut buf = [0u16; 128];
        let n = unsafe {
            GetLocaleInfoEx(
                PCWSTR::from_raw(tag_w.as_ptr()),
                LOCALE_SLOCALIZEDDISPLAYNAME,
                Some(&mut buf),
            )
        };
        if n > 1 {
            let len = (n as usize).saturating_sub(1).min(buf.len());
            if let Ok(label) = String::from_utf16(&buf[..len]) {
                if !label.trim().is_empty() {
                    return label;
                }
            }
        }
        tag.to_string()
    }

    fn supported_language_tags(factory: &ISpellCheckerFactory) -> Vec<String> {
        let Ok(enum_str) = (unsafe { factory.SupportedLanguages() }) else {
            return Vec::new();
        };
        let mut tags = enum_strings(&enum_str, MAX_LANGUAGES);
        tags.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
        tags.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
        tags
    }

    fn is_tag_supported(factory: &ISpellCheckerFactory, tag: &str) -> bool {
        if tag.trim().is_empty() {
            return false;
        }
        let tag_w = to_wide_null(tag);
        unsafe { factory.IsSupported(PCWSTR::from_raw(tag_w.as_ptr())) }
            .map(|b| b.as_bool())
            .unwrap_or(false)
    }

    fn primary_subtag(tag: &str) -> &str {
        tag.split(['-', '_']).next().unwrap_or(tag)
    }

    fn resolve_language_tag(
        factory: &ISpellCheckerFactory,
        requested: &str,
        supported: &[String],
    ) -> Option<String> {
        let req = requested.trim();
        if !req.is_empty() && !req.eq_ignore_ascii_case("system") {
            if is_tag_supported(factory, req) {
                return Some(
                    supported
                        .iter()
                        .find(|t| t.eq_ignore_ascii_case(req))
                        .cloned()
                        .unwrap_or_else(|| req.to_string()),
                );
            }
        }

        if let Some(sys) = system_locale_tag() {
            if is_tag_supported(factory, &sys) {
                return Some(
                    supported
                        .iter()
                        .find(|t| t.eq_ignore_ascii_case(&sys))
                        .cloned()
                        .unwrap_or(sys),
                );
            }
            let sys_primary = primary_subtag(&sys);
            if sys_primary.eq_ignore_ascii_case("en") {
                for preferred in ["en-GB", "en-US"] {
                    if let Some(found) = supported.iter().find(|t| t.eq_ignore_ascii_case(preferred))
                    {
                        return Some(found.clone());
                    }
                }
            }
            if let Some(found) = supported
                .iter()
                .find(|t| primary_subtag(t).eq_ignore_ascii_case(sys_primary))
            {
                return Some(found.clone());
            }
        }

        for fallback in ["en-US", "en-GB"] {
            if let Some(found) = supported.iter().find(|t| t.eq_ignore_ascii_case(fallback)) {
                return Some(found.clone());
            }
        }
        supported.first().cloned()
    }

    fn get_or_create_checker<'a>(
        factory: &ISpellCheckerFactory,
        checkers: &'a mut HashMap<String, ISpellChecker>,
        tag: &str,
    ) -> Option<&'a ISpellChecker> {
        let key = tag.to_lowercase();
        if !checkers.contains_key(&key) {
            let tag_w = to_wide_null(tag);
            let checker =
                unsafe { factory.CreateSpellChecker(PCWSTR::from_raw(tag_w.as_ptr())) }.ok()?;
            checkers.insert(key.clone(), checker);
        }
        checkers.get(&key)
    }

    fn build_info(factory: Option<&ISpellCheckerFactory>) -> SpellcheckInfo {
        let Some(factory) = factory else {
            return SpellcheckInfo {
                supported: false,
                system_language: system_locale_tag(),
                default_language: None,
                languages: Vec::new(),
            };
        };

        let tags = supported_language_tags(factory);
        let default_language = resolve_language_tag(factory, "system", &tags);
        let mut languages: Vec<SpellLanguageInfo> = tags
            .into_iter()
            .map(|tag| {
                let label = locale_display_name(&tag);
                SpellLanguageInfo { tag, label }
            })
            .collect();
        languages.sort_by(|a, b| a.label.to_lowercase().cmp(&b.label.to_lowercase()));

        SpellcheckInfo {
            supported: !languages.is_empty(),
            system_language: system_locale_tag(),
            default_language,
            languages,
        }
    }

    fn run_check_text(
        factory: &ISpellCheckerFactory,
        checkers: &mut HashMap<String, ISpellChecker>,
        text: &str,
        language: &str,
        ignore_markdown: bool,
        custom_words: &[String],
        ignored_words: &[String],
    ) -> SpellCheckResult {
        let supported = supported_language_tags(factory);
        let Some(active_tag) = resolve_language_tag(factory, language, &supported) else {
            return SpellCheckResult {
                supported: false,
                active_language: None,
                errors: Vec::new(),
                truncated: false,
            };
        };

        let Some(checker) = get_or_create_checker(factory, checkers, &active_tag) else {
            return SpellCheckResult {
                supported: false,
                active_language: Some(active_tag),
                errors: Vec::new(),
                truncated: false,
            };
        };

        if text.is_empty() {
            return SpellCheckResult {
                supported: true,
                active_language: Some(active_tag),
                errors: Vec::new(),
                truncated: false,
            };
        }

        let masked = mask_markdown_for_spellcheck(text, ignore_markdown);
        let chunks = chunk_utf16_ranges(&masked, DEFAULT_CHUNK_UTF16_LIMIT);
        let mut errors: Vec<SpellErrorItem> = Vec::new();
        let mut truncated = false;

        for (byte_start, byte_end, utf16_base) in chunks {
            if errors.len() >= MAX_SPELL_ERRORS {
                truncated = true;
                break;
            }
            let Some(chunk) = masked.get(byte_start..byte_end) else {
                continue;
            };
            let chunk_w = to_wide_null(chunk);
            let chunk_ptr = PCWSTR::from_raw(chunk_w.as_ptr());
            let enum_res = unsafe { checker.ComprehensiveCheck(chunk_ptr) }
                .or_else(|_| unsafe { checker.Check(chunk_ptr) });
            let Ok(enum_errors) = enum_res else {
                continue;
            };

            loop {
                let mut err: Option<ISpellingError> = None;
                let hr = unsafe { enum_errors.Next(&mut err) };
                if hr == S_FALSE || hr.is_err() {
                    break;
                }
                let Some(err) = err else {
                    break;
                };

                let Ok(action) = (unsafe { err.CorrectiveAction() }) else {
                    continue;
                };
                if action == CORRECTIVE_ACTION_NONE {
                    continue;
                }

                let Ok(start_idx) = (unsafe { err.StartIndex() }) else {
                    continue;
                };
                let Ok(length) = (unsafe { err.Length() }) else {
                    continue;
                };
                if length == 0 {
                    continue;
                }

                let mut replacement: Option<String> = None;
                if action == CORRECTIVE_ACTION_REPLACE {
                    if let Ok(pwstr) = unsafe { err.Replacement() } {
                        if !pwstr.is_null() {
                            replacement = unsafe { pwstr.to_string() }.ok();
                            unsafe {
                                CoTaskMemFree(Some(pwstr.as_ptr().cast()));
                            }
                        }
                    }
                }

                let Some(abs_start) = utf16_base.checked_add(start_idx as usize) else {
                    continue;
                };
                let Some((trimmed_start, trimmed_len, word)) =
                    trim_markdown_edge_delimiters(text, abs_start, length as usize)
                else {
                    continue;
                };

                let action_str = if action == CORRECTIVE_ACTION_DELETE {
                    "delete"
                } else if action == CORRECTIVE_ACTION_REPLACE {
                    "replace"
                } else {
                    "suggestions"
                };

                if action_str != "delete"
                    && (matches_word_list(&word, custom_words)
                        || matches_word_list(&word, ignored_words))
                {
                    continue;
                }

                errors.push(SpellErrorItem {
                    start: trimmed_start,
                    length: trimmed_len,
                    word,
                    action: action_str.to_string(),
                    replacement,
                });

                if errors.len() >= MAX_SPELL_ERRORS {
                    truncated = true;
                    break;
                }
            }
        }

        SpellCheckResult {
            supported: true,
            active_language: Some(active_tag),
            errors,
            truncated,
        }
    }

    fn run_suggest(
        factory: &ISpellCheckerFactory,
        checkers: &mut HashMap<String, ISpellChecker>,
        word: &str,
        language: &str,
        custom_words: &[String],
        max_suggestions: usize,
    ) -> Vec<String> {
        let trimmed = word.trim();
        if trimmed.is_empty() || max_suggestions == 0 {
            return Vec::new();
        }
        let supported = supported_language_tags(factory);
        let base = if let Some(active_tag) = resolve_language_tag(factory, language, &supported) {
            if let Some(checker) = get_or_create_checker(factory, checkers, &active_tag) {
                let word_w = to_wide_null(trimmed);
                unsafe { checker.Suggest(PCWSTR::from_raw(word_w.as_ptr())) }
                    .map(|e| enum_strings(&e, max_suggestions.saturating_mul(2)))
                    .unwrap_or_default()
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        };

        merge_custom_suggestions(trimmed, base, custom_words, max_suggestions)
    }

    fn run_spellcheck_worker(rx: mpsc::Receiver<WorkerRequest>) {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let owns_com = hr == S_OK || hr == S_FALSE;
        let com_ok = owns_com || hr == RPC_E_CHANGED_MODE;

        let factory: Option<ISpellCheckerFactory> = if com_ok {
            unsafe { CoCreateInstance(&SpellCheckerFactory, None, CLSCTX_INPROC_SERVER) }.ok()
        } else {
            None
        };
        let mut checkers: HashMap<String, ISpellChecker> = HashMap::new();

        while let Ok(req) = rx.recv() {
            match req {
                WorkerRequest::GetInfo { reply } => {
                    let _ = reply.send(build_info(factory.as_ref()));
                }
                WorkerRequest::CheckText {
                    text,
                    language,
                    ignore_markdown,
                    custom_words,
                    ignored_words,
                    reply,
                } => {
                    let res = match factory.as_ref() {
                        Some(f) => run_check_text(
                            f,
                            &mut checkers,
                            &text,
                            &language,
                            ignore_markdown,
                            &custom_words,
                            &ignored_words,
                        ),
                        None => SpellCheckResult {
                            supported: false,
                            active_language: None,
                            errors: Vec::new(),
                            truncated: false,
                        },
                    };
                    let _ = reply.send(res);
                }
                WorkerRequest::Suggest {
                    word,
                    language,
                    custom_words,
                    max_suggestions,
                    reply,
                } => {
                    let res = match factory.as_ref() {
                        Some(f) => run_suggest(
                            f,
                            &mut checkers,
                            &word,
                            &language,
                            &custom_words,
                            max_suggestions,
                        ),
                        None => merge_custom_suggestions(&word, Vec::new(), &custom_words, max_suggestions),
                    };
                    let _ = reply.send(res);
                }
            }
        }

        drop(checkers);
        drop(factory);
        if owns_com {
            unsafe {
                CoUninitialize();
            }
        }
    }

    pub fn get_spellcheck_info() -> SpellcheckInfo {
        let Some(tx) = worker_tx() else {
            return SpellcheckInfo {
                supported: false,
                system_language: None,
                default_language: None,
                languages: Vec::new(),
            };
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        if tx.send(WorkerRequest::GetInfo { reply: reply_tx }).is_err() {
            return SpellcheckInfo {
                supported: false,
                system_language: None,
                default_language: None,
                languages: Vec::new(),
            };
        }
        reply_rx.recv().unwrap_or(SpellcheckInfo {
            supported: false,
            system_language: None,
            default_language: None,
            languages: Vec::new(),
        })
    }

    pub fn check_text(
        text: String,
        language: String,
        ignore_markdown: bool,
        custom_words: Vec<String>,
        ignored_words: Vec<String>,
    ) -> SpellCheckResult {
        let Some(tx) = worker_tx() else {
            return SpellCheckResult {
                supported: false,
                active_language: None,
                errors: Vec::new(),
                truncated: false,
            };
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        if tx
            .send(WorkerRequest::CheckText {
                text,
                language,
                ignore_markdown,
                custom_words,
                ignored_words,
                reply: reply_tx,
            })
            .is_err()
        {
            return SpellCheckResult {
                supported: false,
                active_language: None,
                errors: Vec::new(),
                truncated: false,
            };
        }
        reply_rx.recv().unwrap_or(SpellCheckResult {
            supported: false,
            active_language: None,
            errors: Vec::new(),
            truncated: false,
        })
    }

    pub fn suggest_word(
        word: String,
        language: String,
        custom_words: Vec<String>,
        max_suggestions: usize,
    ) -> Vec<String> {
        let Some(tx) = worker_tx() else {
            return merge_custom_suggestions(&word, Vec::new(), &custom_words, max_suggestions);
        };
        let (reply_tx, reply_rx) = mpsc::channel();
        if tx
            .send(WorkerRequest::Suggest {
                word: word.clone(),
                language,
                custom_words: custom_words.clone(),
                max_suggestions,
                reply: reply_tx,
            })
            .is_err()
        {
            return merge_custom_suggestions(&word, Vec::new(), &custom_words, max_suggestions);
        }
        reply_rx
            .recv()
            .unwrap_or_else(|_| merge_custom_suggestions(&word, Vec::new(), &custom_words, max_suggestions))
    }

    pub fn read_system_clipboard_text() -> Result<Option<String>, String> {
        unsafe {
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                return Ok(None);
            }
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return Err("Could not open Windows clipboard.".to_string());
            }

            let result = (|| {
                let handle = GetClipboardData(CF_UNICODETEXT);
                if handle.is_null() {
                    return Ok(None);
                }
                let ptr = GlobalLock(handle) as *const u16;
                if ptr.is_null() {
                    return Err("Could not read clipboard memory.".to_string());
                }
                let mut len = 0usize;
                while len < MAX_CLIPBOARD_UTF16_UNITS && *ptr.add(len) != 0 {
                    len += 1;
                }
                let slice = std::slice::from_raw_parts(ptr, len);
                let text = String::from_utf16_lossy(slice);
                let _ = GlobalUnlock(handle);
                Ok(Some(text))
            })();

            let _ = CloseClipboard();
            result
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::{SpellCheckResult, SpellcheckInfo};
    use crate::spellcheck_core::merge_custom_suggestions;

    pub fn get_spellcheck_info() -> SpellcheckInfo {
        SpellcheckInfo {
            supported: false,
            system_language: None,
            default_language: None,
            languages: Vec::new(),
        }
    }

    pub fn check_text(
        _text: String,
        _language: String,
        _ignore_markdown: bool,
        _custom_words: Vec<String>,
        _ignored_words: Vec<String>,
    ) -> SpellCheckResult {
        SpellCheckResult {
            supported: false,
            active_language: None,
            errors: Vec::new(),
            truncated: false,
        }
    }

    pub fn suggest_word(
        word: String,
        _language: String,
        custom_words: Vec<String>,
        max_suggestions: usize,
    ) -> Vec<String> {
        merge_custom_suggestions(&word, Vec::new(), &custom_words, max_suggestions)
    }

    pub fn read_system_clipboard_text() -> Result<Option<String>, String> {
        Ok(None)
    }
}

pub use imp::{check_text, get_spellcheck_info, read_system_clipboard_text, suggest_word};
