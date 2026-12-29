use serde::Serialize;
use tauri::{Theme, WebviewWindow};

#[cfg(target_os = "windows")]
use std::ffi::c_void;

#[cfg(target_os = "windows")]
use tauri::window::{Effect, EffectsBuilder};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeApplyResult {
    pub mica_active: bool,
    pub effective_theme: String,
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct DwmBlurBehind {
    dw_flags: u32,
    f_enable: i32,
    h_rgn_blur: *mut c_void,
    f_transition_on_maximized: i32,
}

#[cfg(target_os = "windows")]
const DWM_BB_ENABLE: u32 = 0x0000_0001;
#[cfg(target_os = "windows")]
const DWM_BB_BLURREGION: u32 = 0x0000_0002;

#[cfg(target_os = "windows")]
const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
#[cfg(target_os = "windows")]
const DWMWA_SYSTEMBACKDROP_TYPE: u32 = 38;

#[cfg(target_os = "windows")]
const DWMSBT_NONE: u32 = 1;
#[cfg(target_os = "windows")]
const DWMSBT_MAINWINDOW: u32 = 2;

#[cfg(target_os = "windows")]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmEnableBlurBehindWindow(hwnd: *mut c_void, p_blur_behind: *const DwmBlurBehind) -> i32;
    fn DwmSetWindowAttribute(
        hwnd: *mut c_void,
        dw_attribute: u32,
        pv_attribute: *const c_void,
        cb_attribute: u32,
    ) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "gdi32")]
extern "system" {
    fn CreateRectRgn(x1: i32, y1: i32, x2: i32, y2: i32) -> *mut c_void;
    fn DeleteObject(ho: *mut c_void) -> i32;
}

/// Re-applies tao's empty-region `DwmEnableBlurBehindWindow` transparency surface,
/// explicitly sets `DWMWA_USE_IMMERSIVE_DARK_MODE`, and cycles `DWMWA_SYSTEMBACKDROP_TYPE`
/// (`DWMSBT_NONE` -> `DWMSBT_MAINWINDOW`) without calling `DwmExtendFrameIntoClientArea`
/// (which conflicts with tao's undecorated top inset) or sending `WM_NCACTIVATE`.
#[cfg(target_os = "windows")]
fn apply_dwm_mica_direct(hwnd: *mut c_void, is_dark: bool, reapply_blur_behind: bool) -> bool {
    unsafe {
        if reapply_blur_behind {
            let region = CreateRectRgn(0, 0, -1, -1);
            let bb = DwmBlurBehind {
                dw_flags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
                f_enable: 1,
                h_rgn_blur: region,
                f_transition_on_maximized: 0,
            };
            let _ = DwmEnableBlurBehindWindow(hwnd, &bb);
            if !region.is_null() {
                let _ = DeleteObject(region);
            }
        }

        let dark_flag: i32 = if is_dark { 1 } else { 0 };
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&dark_flag as *const i32).cast::<c_void>(),
            std::mem::size_of::<i32>() as u32,
        );

        let none = DWMSBT_NONE;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            (&none as *const u32).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
        );

        let mica = DWMSBT_MAINWINDOW;
        let hr = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            (&mica as *const u32).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
        );
        hr == 0
    }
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
        let is_dark = effective_theme == "dark";
        let effect = if is_dark {
            Effect::MicaDark
        } else {
            Effect::MicaLight
        };

        // Run directly on the main thread AFTER `window.set_theme(...)` has been processed
        // so DWM attributes never race with tao's `CHANGE_THEME_MSG_ID` handler.
        let win_clone = window.clone();
        let scheduled = window.run_on_main_thread(move || {
            let direct_ok = win_clone
                .hwnd()
                .ok()
                .map(|hwnd| apply_dwm_mica_direct(hwnd.0, is_dark, true))
                .unwrap_or(false);
            if !direct_ok {
                let config = EffectsBuilder::new().effect(effect).build();
                let _ = win_clone.set_effects(config);
            }
        });
        scheduled.is_ok()
    };

    #[cfg(not(target_os = "windows"))]
    let mica_active = false;

    ThemeApplyResult {
        mica_active,
        effective_theme,
    }
}

/// Rebinds the Windows 11 DWM Mica backdrop and immersive dark-mode flag directly on the
/// HWND *without* calling `window.set_theme` (avoiding `WM_NCACTIVATE` recursion when called
/// from `WindowEvent::Focused(true)` after regaining focus), then invokes `on_applied`.
pub fn rebind_window_mica_on_focus<F>(window: &WebviewWindow, mode: &str, on_applied: F)
where
    F: FnOnce() + Send + 'static,
{
    #[cfg(target_os = "windows")]
    {
        let effective_theme = resolve_effective_theme(window, mode);
        let is_dark = effective_theme == "dark";
        let effect = if is_dark {
            Effect::MicaDark
        } else {
            Effect::MicaLight
        };
        let win_clone = window.clone();
        let _ = window.run_on_main_thread(move || {
            let direct_ok = win_clone
                .hwnd()
                .ok()
                .map(|hwnd| apply_dwm_mica_direct(hwnd.0, is_dark, true))
                .unwrap_or(false);
            if !direct_ok {
                let config = EffectsBuilder::new().effect(effect).build();
                let _ = win_clone.set_effects(config);
            }
            on_applied();
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, mode);
        on_applied();
    }
}

/// Forces Windows 11 DWM to rebind the Mica backdrop and blur-behind transparency surface
/// after a monitor or DPI scale-factor transition (prevents the background turning solid white
/// without disturbing tao's undecorated top inset).
pub fn refresh_window_mica(window: &WebviewWindow, mode: &str) -> ThemeApplyResult {
    apply_window_theme_and_mica(window, mode)
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Clone, Copy)]
struct WinPoint {
    x: i32,
    y: i32,
}

#[cfg(target_os = "windows")]
const GA_ROOT: u32 = 2;

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn GetCursorPos(lp_point: *mut WinPoint) -> i32;
    fn WindowFromPoint(point: WinPoint) -> *mut c_void;
    fn GetAncestor(hwnd: *mut c_void, ga_flags: u32) -> *mut c_void;
}

/// Returns physical screen cursor `(x, y)` and the top-level HWND directly visible under the cursor.
#[cfg(target_os = "windows")]
pub fn get_cursor_pos_and_topmost_hwnd() -> Option<(i32, i32, usize)> {
    unsafe {
        let mut pt = WinPoint { x: 0, y: 0 };
        if GetCursorPos(&mut pt) == 0 {
            return None;
        }
        let hit = WindowFromPoint(pt);
        let root = if !hit.is_null() {
            let ancestor = GetAncestor(hit, GA_ROOT);
            if !ancestor.is_null() {
                ancestor
            } else {
                hit
            }
        } else {
            std::ptr::null_mut()
        };
        Some((pt.x, pt.y, root as usize))
    }
}
