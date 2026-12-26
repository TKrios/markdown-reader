use tauri::{Theme, WebviewWindow};

#[cfg(target_os = "windows")]
use tauri::window::{Effect, EffectsBuilder};

/// Applies the requested theme ("system" | "light" | "dark") and Windows 11 Mica backdrop.
/// Returns `true` when Windows 11 Mica was successfully applied, `false` when falling back
/// to opaque Fluent surfaces (e.g., Windows 10, remote sessions, or non-Windows platforms).
pub fn apply_window_theme_and_mica(window: &WebviewWindow, mode: &str) -> bool {
    let target_theme = match mode {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    };

    let _ = window.set_theme(target_theme);

    #[cfg(target_os = "windows")]
    {
        let effect = match mode {
            "light" => Effect::MicaLight,
            "dark" => Effect::MicaDark,
            _ => Effect::Mica,
        };

        let config = EffectsBuilder::new().effect(effect).build();
        window.set_effects(config).is_ok()
    }

    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}
