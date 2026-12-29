mod markdown;
mod state;
mod window_effects;
mod windows_integration;

use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use serde::Serialize;
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, Size, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::markdown::{
    format_display_path, is_markdown_path, is_safe_image_path, read_markdown_file_bounded,
    render_markdown, resolve_cli_file_arg, resolve_sandboxed_path, split_mdimg_request_path,
    write_markdown_file, RenderOutput, RenderedDocument, MAX_LOCAL_IMAGE_BYTES,
};
use crate::state::{
    compute_cascade_position, compute_detach_window_position, save_window_size_to_path, AppState,
    DelayedTaskScheduler, DetachedTabPayload, MonitorKey, SavedWindowSize, DEFAULT_WIN_HEIGHT,
    DEFAULT_WIN_WIDTH, MIN_WIN_HEIGHT, MIN_WIN_WIDTH,
};
use crate::window_effects::{
    apply_window_theme_and_mica, rebind_window_mica_on_focus, refresh_window_mica,
    resolve_effective_theme, ThemeApplyResult,
};
use crate::windows_integration::FileAssociationStatus;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub mica_active: bool,
    pub effective_theme: String,
    pub system_accent: Option<String>,
    pub is_focused: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedFileInfo {
    pub file_path: String,
    pub file_name: String,
    pub parent_dir: Option<String>,
    pub base_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWindowInfo {
    pub label: String,
    pub title: String,
    pub tab_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeModeChangedPayload {
    pub mode: String,
    pub effective_theme: String,
    pub mica_active: bool,
}

#[tauri::command]
async fn open_markdown_file(path: String, app: AppHandle) -> Result<RenderedDocument, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file_path = PathBuf::from(&path);
        let source = read_markdown_file_bounded(&file_path)?;
        let canonical_path = file_path.canonicalize().unwrap_or(file_path);

        let file_name = canonical_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Untitled.md")
            .to_string();

        let parent_dir = canonical_path.parent().map(format_display_path);

        let state = app.state::<AppState>();
        let base_id = canonical_path
            .parent()
            .map(|p| state.register_base_dir(p.to_path_buf()));

        let rendered = render_markdown(&source, base_id.as_deref());
        let title = rendered.title.unwrap_or_else(|| file_name.clone());

        Ok(RenderedDocument {
            file_path: Some(format_display_path(&canonical_path)),
            file_name,
            parent_dir,
            base_id,
            title,
            html: rendered.html,
            raw_markdown: source,
            word_count: rendered.word_count,
            reading_time_minutes: rendered.reading_time_minutes,
        })
    })
    .await
    .map_err(|e| format!("Failed to open Markdown file: {e}"))?
}

#[tauri::command]
async fn render_markdown_preview(
    source: String,
    file_name: String,
) -> Result<RenderedDocument, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rendered = render_markdown(&source, None);
        let title = rendered.title.unwrap_or_else(|| file_name.clone());

        RenderedDocument {
            file_path: None,
            file_name,
            parent_dir: None,
            base_id: None,
            title,
            html: rendered.html,
            raw_markdown: source,
            word_count: rendered.word_count,
            reading_time_minutes: rendered.reading_time_minutes,
        }
    })
    .await
    .map_err(|e| format!("Failed to render Markdown preview: {e}"))
}

#[tauri::command]
async fn render_markdown_source(
    source: String,
    base_id: Option<String>,
) -> Result<RenderOutput, String> {
    tauri::async_runtime::spawn_blocking(move || render_markdown(&source, base_id.as_deref()))
        .await
        .map_err(|e| format!("Failed to render Markdown source: {e}"))
}

#[tauri::command]
async fn save_markdown_file(
    path: String,
    content: String,
    app: AppHandle,
) -> Result<SavedFileInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = PathBuf::from(&path);
        let canonical_path = write_markdown_file(&target, &content)?;

        let file_name = canonical_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Untitled.md")
            .to_string();

        let parent_dir = canonical_path.parent().map(format_display_path);

        let state = app.state::<AppState>();
        let base_id = canonical_path
            .parent()
            .map(|p| state.register_base_dir(p.to_path_buf()));

        Ok(SavedFileInfo {
            file_path: format_display_path(&canonical_path),
            file_name,
            parent_dir,
            base_id,
        })
    })
    .await
    .map_err(|e| format!("Failed to save Markdown file: {e}"))?
}

#[tauri::command]
fn get_initial_file(window: WebviewWindow, state: State<'_, AppState>) -> Option<String> {
    state
        .take_initial_file_for(window.label())
        .map(|p| format_display_path(&p))
}

#[tauri::command]
fn take_detached_tab(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Option<DetachedTabPayload> {
    state.take_detached_tab_for(window.label())
}

#[tauri::command]
fn get_platform_info(window: WebviewWindow, state: State<'_, AppState>) -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        mica_active: state.mica_active(),
        effective_theme: resolve_effective_theme(&window, "system"),
        system_accent: windows_integration::get_system_accent_color(),
        is_focused: window.is_focused().unwrap_or(true),
    }
}

#[tauri::command]
fn get_system_accent_color() -> Option<String> {
    windows_integration::get_system_accent_color()
}

#[tauri::command]
fn get_file_association_status() -> FileAssociationStatus {
    windows_integration::get_file_association_status()
}

#[tauri::command]
fn register_file_associations() -> Result<FileAssociationStatus, String> {
    windows_integration::register_file_associations()
}

#[tauri::command]
fn open_default_apps_settings(app: AppHandle) -> Result<(), String> {
    windows_integration::open_default_apps_settings(&app)
}

#[tauri::command]
fn set_theme_mode(
    mode: String,
    broadcast: Option<bool>,
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
) -> ThemeApplyResult {
    state.set_theme_mode(&mode);
    let result = apply_window_theme_and_mica(&window, &mode);
    state.set_mica_active(result.mica_active);

    if broadcast.unwrap_or(true) {
        let caller_label = window.label();
        for (label, other_win) in app.webview_windows() {
            if label != caller_label {
                let _ = apply_window_theme_and_mica(&other_win, &mode);
            }
        }
        let _ = app.emit(
            "theme-mode-changed",
            ThemeModeChangedPayload {
                mode,
                effective_theme: result.effective_theme.clone(),
                mica_active: result.mica_active,
            },
        );
    }

    result
}

#[tauri::command]
fn set_window_zoom(
    scale_factor: f64,
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<f64, String> {
    let clamped = state.set_ui_scale(scale_factor);
    window
        .set_zoom(clamped)
        .map_err(|e| format!("Could not update window scaling: {e}"))?;
    Ok(clamped)
}

#[tauri::command]
fn broadcast_settings_changed(app: AppHandle, settings_json: String) {
    let _ = app.emit("settings-changed", settings_json);
}

#[tauri::command]
fn resolve_relative_markdown(
    relative_href: String,
    base_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let id = base_id.ok_or_else(|| "No local document directory is associated".to_string())?;
    let base_dir = state
        .base_dir_for(&id)
        .ok_or_else(|| "Document directory is no longer registered".to_string())?;

    // Strip any fragment or query portion before resolving the file path
    let path_part = relative_href.split(['#', '?']).next().unwrap_or_default();

    let resolved = resolve_sandboxed_path(&base_dir, path_part)?;
    if !is_markdown_path(&resolved) {
        return Err("Target file is not a Markdown document".to_string());
    }
    Ok(format_display_path(&resolved))
}

fn window_sort_key(label: &str) -> (u8, u64, String) {
    if label == "main" {
        return (0, 0, label.to_string());
    }
    if let Some(num_str) = label.strip_prefix("win-") {
        if let Ok(num) = num_str.parse::<u64>() {
            return (1, num, label.to_string());
        }
    }
    (2, u64::MAX, label.to_string())
}

fn build_open_windows_list(
    app: &AppHandle,
    state: &AppState,
    exclude_label: Option<&str>,
) -> Vec<OpenWindowInfo> {
    let mut list: Vec<OpenWindowInfo> = app
        .webview_windows()
        .into_iter()
        .filter(|(label, _)| exclude_label != Some(label.as_str()))
        .map(|(label, win)| {
            let summary = state.window_summary(&label);
            let title = summary
                .as_ref()
                .map(|s| s.title.clone())
                .filter(|t| !t.trim().is_empty())
                .or_else(|| win.title().ok())
                .unwrap_or_else(|| "Markdown Reader".to_string());
            let tab_count = summary.map(|s| s.tab_count).unwrap_or(0);
            OpenWindowInfo {
                label,
                title,
                tab_count,
            }
        })
        .collect();

    list.sort_by_key(|w| window_sort_key(&w.label));
    list
}

fn broadcast_windows_changed(app: &AppHandle, exclude_label: Option<&str>) {
    let state = app.state::<AppState>();
    let list = build_open_windows_list(app, &state, exclude_label);
    let _ = app.emit("windows-changed", list);
}

#[tauri::command]
fn list_open_windows(app: AppHandle, state: State<'_, AppState>) -> Vec<OpenWindowInfo> {
    build_open_windows_list(&app, &state, None)
}

#[tauri::command]
fn update_window_summary(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    tab_count: usize,
) {
    let trimmed = title.trim();
    let window_title = if trimmed.is_empty() {
        "Markdown Reader".to_string()
    } else {
        trimmed.to_string()
    };
    let _ = window.set_title(&window_title);
    state.set_window_summary(window.label(), window_title, tab_count);
    broadcast_windows_changed(&app, None);
}

#[tauri::command]
fn focus_window(app: AppHandle, label: String) -> Result<(), String> {
    let target = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("Window \"{label}\" is no longer open"))?;
    let _ = target.unminimize();
    target
        .set_focus()
        .map_err(|e| format!("Could not focus window \"{label}\": {e}"))
}

#[tauri::command]
fn close_window(app: AppHandle, label: String) -> Result<(), String> {
    let target = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("Window \"{label}\" is no longer open"))?;
    target
        .close()
        .map_err(|e| format!("Could not close window \"{label}\": {e}"))
}

fn monitor_key_for_window(window: &WebviewWindow) -> Option<MonitorKey> {
    let mon = window.current_monitor().ok().flatten()?;
    let pos = mon.position();
    let size = mon.size();
    Some(MonitorKey {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        scale_bits: mon.scale_factor().to_bits(),
    })
}

fn monitor_logical_work_area_size(window: &WebviewWindow) -> Option<(f64, f64)> {
    let mon = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let scale = mon.scale_factor().max(0.5);
    let work = mon.work_area().size;
    Some((f64::from(work.width) / scale, f64::from(work.height) / scale))
}

fn record_and_schedule_window_size_save(
    app: &AppHandle,
    window: &WebviewWindow,
    physical_width: u32,
    physical_height: u32,
) {
    if physical_width == 0 || physical_height == 0 {
        return;
    }
    if window.is_minimized().unwrap_or(false) {
        return;
    }

    let maximized = window.is_maximized().unwrap_or(false);
    let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
    let logical_w = f64::from(physical_width) / scale;
    let logical_h = f64::from(physical_height) / scale;

    if let Some((path, snapshot, seq)) =
        app.state::<AppState>()
            .record_window_size(logical_w, logical_h, maximized)
    {
        let app_clone = app.clone();
        DelayedTaskScheduler::global().schedule(Duration::from_millis(300), move || {
            if app_clone.state::<AppState>().current_window_size_save_seq() == seq {
                let _ = save_window_size_to_path(&path, snapshot);
            }
        });
    }
}

fn flush_window_size_on_close(app: &AppHandle, window: Option<&WebviewWindow>) {
    let state = app.state::<AppState>();
    if let Some(win) = window {
        if !win.is_minimized().unwrap_or(false) {
            if let Ok(size) = win.inner_size() {
                if size.width > 0 && size.height > 0 {
                    let maximized = win.is_maximized().unwrap_or(false);
                    let scale = win.scale_factor().unwrap_or(1.0).max(0.5);
                    let _ = state.record_window_size(
                        f64::from(size.width) / scale,
                        f64::from(size.height) / scale,
                        maximized,
                    );
                }
            }
        }
    }

    if let Some((path, snapshot)) = state.flush_window_size_snapshot() {
        let _ = save_window_size_to_path(&path, snapshot);
    }
}

fn schedule_focus_mica_rebind(app: &AppHandle, label: &str) {
    let state = app.state::<AppState>();
    let mode = state.theme_mode();
    let seq = state.bump_mica_refresh_seq(label);

    // Queue immediately on the next main-thread tick (strictly after DefWindowProcW(WM_NCACTIVATE)),
    // and reveal Mica in CSS right after DWM finishes rebinding the backdrop.
    if let Some(window) = app.get_webview_window(label) {
        let app_emit = app.clone();
        let label_emit = label.to_string();
        rebind_window_mica_on_focus(&window, &mode, move || {
            let _ = app_emit.emit_to(&label_emit, "window-focus-changed", true);
        });
    } else {
        let _ = app.emit_to(label, "window-focus-changed", true);
    }

    // One brief follow-up after DWM finishes activation transition
    let app_clone = app.clone();
    let label_owned = label.to_string();
    DelayedTaskScheduler::global().schedule(Duration::from_millis(60), move || {
        let app_for_ui = app_clone.clone();
        let _ = app_clone.run_on_main_thread(move || {
            let state = app_for_ui.state::<AppState>();
            if state.current_mica_refresh_seq(&label_owned) != seq {
                return;
            }
            let mode = state.theme_mode();
            if let Some(window) = app_for_ui.get_webview_window(&label_owned) {
                if window.is_focused().unwrap_or(false) {
                    rebind_window_mica_on_focus(&window, &mode, || {});
                }
            }
        });
    });
}

fn schedule_mica_refresh(app: &AppHandle, label: &str) {
    let state = app.state::<AppState>();
    let mode = state.theme_mode();
    let seq = state.bump_mica_refresh_seq(label);

    if let Some(window) = app.get_webview_window(label) {
        let result = refresh_window_mica(&window, &mode);
        state.set_mica_active(result.mica_active);
    }

    // Follow up once on the UI thread after WebView2 / DWM settles from a cross-display DPI transition
    let app_clone = app.clone();
    let label_owned = label.to_string();
    DelayedTaskScheduler::global().schedule(Duration::from_millis(120), move || {
        let app_for_ui = app_clone.clone();
        let _ = app_clone.run_on_main_thread(move || {
            let state = app_for_ui.state::<AppState>();
            if state.current_mica_refresh_seq(&label_owned) != seq {
                return;
            }
            let mode = state.theme_mode();
            if let Some(window) = app_for_ui.get_webview_window(&label_owned) {
                let result = refresh_window_mica(&window, &mode);
                state.set_mica_active(result.mica_active);
            }
        });
    });
}

fn spawn_new_window(
    app: &AppHandle,
    reference_window: Option<&WebviewWindow>,
    initial_file: Option<PathBuf>,
) -> Result<String, String> {
    let state = app.state::<AppState>();
    let label = state.next_window_label();

    let saved_size = state
        .saved_window_size()
        .clamped_to_monitor(reference_window.and_then(monitor_logical_work_area_size));
    let win_width = saved_size.width;
    let win_height = saved_size.height;

    let mut initial_title = "Markdown Reader".to_string();
    let mut initial_tab_count = 0;

    if let Some(candidate) = initial_file {
        if candidate.is_file() {
            if let Some(name) = candidate
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|n| !n.trim().is_empty())
            {
                initial_title = name.to_string();
            }
            initial_tab_count = 1;
            state.set_initial_file_for(&label, Some(candidate));
        }
    }

    // Cascade smoothly over the calling/reference window in logical coordinates
    let cascade_pos = reference_window.and_then(|caller| {
        caller.outer_position().ok().map(|pos| {
            let scale = caller.scale_factor().unwrap_or(1.0).max(0.5);
            let origin_x = f64::from(pos.x) / scale;
            let origin_y = f64::from(pos.y) / scale;

            let monitor_bounds = caller.current_monitor().ok().flatten().map(|mon| {
                let mon_pos = mon.position();
                let mon_size = mon.size();
                let mon_scale = mon.scale_factor().max(0.5);
                (
                    f64::from(mon_pos.x) / mon_scale,
                    f64::from(mon_pos.y) / mon_scale,
                    f64::from(mon_size.width) / mon_scale,
                    f64::from(mon_size.height) / mon_scale,
                )
            });

            compute_cascade_position(origin_x, origin_y, win_width, win_height, monitor_bounds)
        })
    });

    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(&initial_title)
        .inner_size(win_width, win_height)
        .min_inner_size(MIN_WIN_WIDTH, MIN_WIN_HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .focused(true);

    builder = if let Some((x, y)) = cascade_pos {
        builder.position(x, y)
    } else {
        builder.center()
    };

    let window = match builder.build() {
        Ok(win) => win,
        Err(e) => {
            state.take_initial_file_for(&label);
            return Err(format!("Failed to create new window: {e}"));
        }
    };

    state.set_window_summary(&label, initial_title, initial_tab_count);
    if let Some(mon_key) = monitor_key_for_window(&window) {
        state.update_window_monitor(&label, mon_key);
    }
    let theme_mode = state.theme_mode();
    let result = apply_window_theme_and_mica(&window, &theme_mode);
    state.set_mica_active(result.mica_active);
    let ui_scale = state.ui_scale();
    if (ui_scale - 1.0).abs() > f64::EPSILON {
        let _ = window.set_zoom(ui_scale);
    }
    let _ = window.set_focus();
    broadcast_windows_changed(app, None);

    Ok(label)
}

#[tauri::command]
async fn create_new_window(
    app: AppHandle,
    caller: WebviewWindow,
    initial_file: Option<String>,
) -> Result<String, String> {
    spawn_new_window(&app, Some(&caller), initial_file.map(PathBuf::from))
}

#[tauri::command]
async fn detach_tab_to_window(
    app: AppHandle,
    caller: WebviewWindow,
    state: State<'_, AppState>,
    mut tab: DetachedTabPayload,
    client_x: f64,
    client_y: f64,
    tab_offset_x: f64,
) -> Result<String, String> {
    let saved_size = state
        .saved_window_size()
        .clamped_to_monitor(monitor_logical_work_area_size(&caller));
    let win_width = saved_size.width;
    let win_height = saved_size.height;

    let label = state.next_window_label();

    // Only preserve base_ids already registered by the backend when opening/saving files;
    // never register arbitrary frontend-supplied directories.
    if let Some(ref id) = tab.base_id {
        if !state.has_base_id(id) {
            tab.base_id = None;
        }
    }

    let summary_title = if tab.file_name.trim().is_empty() {
        "Markdown Reader".to_string()
    } else {
        tab.file_name.clone()
    };

    state.set_detached_tab_for(&label, tab);

    let detach_pos = caller.outer_position().ok().map(|pos| {
        let scale = caller.scale_factor().unwrap_or(1.0).max(0.5);
        let origin_x = f64::from(pos.x) / scale;
        let origin_y = f64::from(pos.y) / scale;

        let monitor_bounds = caller.current_monitor().ok().flatten().map(|mon| {
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let mon_scale = mon.scale_factor().max(0.5);
            (
                f64::from(mon_pos.x) / mon_scale,
                f64::from(mon_pos.y) / mon_scale,
                f64::from(mon_size.width) / mon_scale,
                f64::from(mon_size.height) / mon_scale,
            )
        });

        let anchor_offset_x = tab_offset_x.clamp(24.0, 260.0);
        let target_x = origin_x + client_x - anchor_offset_x;
        let target_y = origin_y + client_y - 20.0;

        compute_detach_window_position(target_x, target_y, win_width, win_height, monitor_bounds)
    });

    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(&summary_title)
        .inner_size(win_width, win_height)
        .min_inner_size(MIN_WIN_WIDTH, MIN_WIN_HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .focused(true);

    builder = if let Some((x, y)) = detach_pos {
        builder.position(x, y)
    } else {
        builder.center()
    };

    let window = match builder.build() {
        Ok(win) => win,
        Err(e) => {
            state.take_detached_tab_for(&label);
            return Err(format!("Failed to detach tab to new window: {e}"));
        }
    };

    state.set_window_summary(&label, summary_title, 1);
    if let Some(mon_key) = monitor_key_for_window(&window) {
        state.update_window_monitor(&label, mon_key);
    }
    let theme_mode = state.theme_mode();
    let result = apply_window_theme_and_mica(&window, &theme_mode);
    state.set_mica_active(result.mica_active);
    let ui_scale = state.ui_scale();
    if (ui_scale - 1.0).abs() > f64::EPSILON {
        let _ = window.set_zoom(ui_scale);
    }
    let _ = window.set_focus();
    broadcast_windows_changed(&app, None);

    Ok(label)
}

#[tauri::command]
fn move_tab_to_window(
    app: AppHandle,
    state: State<'_, AppState>,
    target_label: String,
    mut tab: DetachedTabPayload,
) -> Result<(), String> {
    let target = app
        .get_webview_window(&target_label)
        .ok_or_else(|| format!("Target window \"{target_label}\" is no longer open"))?;

    // Only preserve base_ids already registered by the backend when opening/saving files;
    // never register arbitrary frontend-supplied directories.
    if let Some(ref id) = tab.base_id {
        if !state.has_base_id(id) {
            tab.base_id = None;
        }
    }

    app.emit_to(&target_label, "receive-moved-tab", tab)
        .map_err(|e| format!("Could not move tab to window \"{target_label}\": {e}"))?;

    let _ = target.unminimize();
    let _ = target.set_focus();

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let windows = app.webview_windows();
            let target_window = windows
                .values()
                .find(|w| w.is_focused().unwrap_or(false))
                .or_else(|| windows.get("main"))
                .or_else(|| windows.values().next())
                .cloned();

            if let Some(file_path) = resolve_cli_file_arg(&args) {
                if let Some(window) = target_window {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                    let _ = app.emit_to(
                        window.label(),
                        "open-file",
                        format_display_path(&file_path),
                    );
                } else {
                    let app_handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = spawn_new_window(&app_handle, None, Some(file_path));
                    });
                }
            } else {
                // User launched the app again with no file argument: open a fresh window
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = spawn_new_window(&app_handle, target_window.as_ref(), None);
                });
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .on_window_event(|window, event| {
            let app = window.app_handle();
            let label = window.label().to_string();
            match event {
                tauri::WindowEvent::Resized(size) => {
                    if let Some(webview) = app.get_webview_window(&label) {
                        record_and_schedule_window_size_save(app, &webview, size.width, size.height);
                    }
                }
                tauri::WindowEvent::CloseRequested { .. } => {
                    let webview = app.get_webview_window(&label);
                    flush_window_size_on_close(app, webview.as_ref());
                }
                tauri::WindowEvent::Destroyed => {
                    flush_window_size_on_close(app, None);
                    app.state::<AppState>().remove_window_summary(&label);
                    broadcast_windows_changed(app, Some(&label));
                }
                tauri::WindowEvent::ScaleFactorChanged { .. } => {
                    if let Some(webview) = app.get_webview_window(&label) {
                        if let Some(mon_key) = monitor_key_for_window(&webview) {
                            app.state::<AppState>().update_window_monitor(&label, mon_key);
                        }
                    }
                    schedule_mica_refresh(app, &label);
                }
                tauri::WindowEvent::Moved(_) => {
                    if let Some(webview) = app.get_webview_window(&label) {
                        if let Some(mon_key) = monitor_key_for_window(&webview) {
                            if app.state::<AppState>().update_window_monitor(&label, mon_key) {
                                schedule_mica_refresh(app, &label);
                            }
                        }
                    }
                }
                tauri::WindowEvent::Focused(focused) => {
                    if *focused {
                        schedule_focus_mica_rebind(app, &label);
                    } else {
                        let _ = app.emit_to(&label, "window-focus-changed", false);
                    }
                }
                tauri::WindowEvent::ThemeChanged(_) => {
                    let state = app.state::<AppState>();
                    if state.theme_mode() == "system" {
                        if let Some(webview) = app.get_webview_window(&label) {
                            let result = apply_window_theme_and_mica(&webview, "system");
                            state.set_mica_active(result.mica_active);
                        }
                    }
                }
                _ => {}
            }
        })
        .register_uri_scheme_protocol("mdimg", |ctx, request| {
            let app_handle = ctx.app_handle();
            let state = app_handle.state::<AppState>();

            let Some((base_id, rel_path)) = split_mdimg_request_path(request.uri().path()) else {
                return Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .body(Vec::new())
                    .unwrap();
            };

            let Some(base_dir) = state.base_dir_for(base_id) else {
                return Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .body(Vec::new())
                    .unwrap();
            };

            match resolve_sandboxed_path(&base_dir, rel_path) {
                Ok(target_path) => {
                    if !is_safe_image_path(&target_path) {
                        return Response::builder()
                            .status(StatusCode::FORBIDDEN)
                            .body(Vec::new())
                            .unwrap();
                    }
                    let too_large = fs::metadata(&target_path)
                        .map(|m| m.len() > MAX_LOCAL_IMAGE_BYTES)
                        .unwrap_or(true);
                    if too_large {
                        return Response::builder()
                            .status(StatusCode::PAYLOAD_TOO_LARGE)
                            .body(Vec::new())
                            .unwrap();
                    }
                    match fs::read(&target_path) {
                        Ok(bytes) => {
                            let mime = mime_guess::from_path(&target_path)
                                .first_or_octet_stream()
                                .essence_str()
                                .to_string();
                            Response::builder()
                                .status(StatusCode::OK)
                                .header(CONTENT_TYPE, mime)
                                .header("X-Content-Type-Options", "nosniff")
                                .header(
                                    "Content-Security-Policy",
                                    "default-src 'none'; sandbox",
                                )
                                .body(bytes)
                                .unwrap()
                        }
                        Err(_) => Response::builder()
                            .status(StatusCode::NOT_FOUND)
                            .body(Vec::new())
                            .unwrap(),
                    }
                }
                Err(_) => Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .body(Vec::new())
                    .unwrap(),
            }
        })
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let initial_file = resolve_cli_file_arg(&args);

            let initial_title = initial_file
                .as_ref()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .filter(|n| !n.trim().is_empty())
                .unwrap_or("Markdown Reader")
                .to_string();
            let initial_tab_count = usize::from(initial_file.is_some());

            let state = app.state::<AppState>();
            let saved_size = app
                .path()
                .app_config_dir()
                .ok()
                .map(|dir| state.init_window_state_path(dir.join("window-state.json")))
                .unwrap_or_else(SavedWindowSize::default);

            state.set_initial_file_for("main", initial_file);
            state.set_window_summary("main", initial_title.clone(), initial_tab_count);

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_title(&initial_title);

                let restored =
                    saved_size.clamped_to_monitor(monitor_logical_work_area_size(&window));
                if (restored.width - DEFAULT_WIN_WIDTH).abs() > 0.5
                    || (restored.height - DEFAULT_WIN_HEIGHT).abs() > 0.5
                {
                    let _ = window.set_size(Size::Logical(LogicalSize::new(
                        restored.width,
                        restored.height,
                    )));
                    let _ = window.center();
                }
                if restored.maximized {
                    let _ = window.maximize();
                }

                if let Some(mon_key) = monitor_key_for_window(&window) {
                    state.update_window_monitor("main", mon_key);
                }
                let result = apply_window_theme_and_mica(&window, "system");
                state.set_mica_active(result.mica_active);

                let app_for_ready = app.handle().clone();
                let _ = app.run_on_main_thread(move || {
                    app_for_ready.state::<AppState>().mark_window_size_ready();
                });
            } else {
                state.mark_window_size_ready();
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_markdown_file,
            render_markdown_preview,
            render_markdown_source,
            save_markdown_file,
            get_initial_file,
            take_detached_tab,
            get_platform_info,
            get_system_accent_color,
            get_file_association_status,
            register_file_associations,
            open_default_apps_settings,
            set_theme_mode,
            set_window_zoom,
            broadcast_settings_changed,
            resolve_relative_markdown,
            create_new_window,
            detach_tab_to_window,
            move_tab_to_window,
            list_open_windows,
            update_window_summary,
            focus_window,
            close_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running Markdown Reader");
}
