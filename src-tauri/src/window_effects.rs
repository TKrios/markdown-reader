use serde::Serialize;
use tauri::{Theme, WebviewWindow};

#[cfg(target_os = "windows")]
use tauri::window::{Effect, EffectsBuilder};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeApplyResult {
    pub mica_active: bool,
    pub effective_theme: String,
}

/// Resolves the active effective theme ("light" | "dark") from the native OS window.
pub fn resolve_effective_theme(window: &WebviewWindow, mode: &str) -> String {
    match mode {
        "light" => "light".to_string(),
        "dark" => "dark".to_string(),
        _ => match window.theme() {
            Ok(Theme::Dark) => "dark".to_string(),
            _ => "light".to_string(),
        },
    }
}

/// Applies the requested theme ("system" | "light" | "dark") and Windows 11 Mica backdrop.
///
/// Queries `window.theme()` *after* `window.set_theme(...)` (both serialize on Tauri's FIFO
/// main-thread queue, and tao applies `CHANGE_THEME_MSG_ID` synchronously via `SendMessageW`)
/// so `"system"` deterministically returns the real Windows 11 OS theme on the first click.
pub fn apply_window_theme_and_mica(window: &WebviewWindow, mode: &str) -> ThemeApplyResult {
    let target_theme = match mode {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    };

    let _ = window.set_theme(target_theme);
    let effective_theme = resolve_effective_theme(window, mode);

    #[cfg(target_os = "windows")]
    let mica_active = {
        let effect = match mode {
            "light" => Effect::MicaLight,
            "dark" => Effect::MicaDark,
            _ => Effect::Mica,
        };

        let config = EffectsBuilder::new().effect(effect).build();
        window.set_effects(config).is_ok()
    };

    #[cfg(not(target_os = "windows"))]
    let mica_active = false;

    ThemeApplyResult {
        mica_active,
        effective_theme,
    }
}
