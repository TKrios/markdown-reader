mod markdown;
mod state;
mod window_effects;
mod windows_integration;

use std::fs;
use std::path::PathBuf;

use serde::Serialize;
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::markdown::{
    is_markdown_path, render_markdown, resolve_cli_file_arg, resolve_sandboxed_path,
    split_mdimg_request_path, write_markdown_file, RenderOutput, RenderedDocument,
};
use crate::state::{compute_cascade_position, AppState};
use crate::window_effects::{
    apply_window_theme_and_mica, resolve_effective_theme, ThemeApplyResult,
};
use crate::windows_integration::FileAssociationStatus;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub mica_active: bool,
    pub effective_theme: String,
    pub system_accent: Option<String>,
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

#[tauri::command]
fn open_markdown_file(
    path: String,
    state: State<'_, AppState>,
) -> Result<RenderedDocument, String> {
    let file_path = PathBuf::from(&path);
    if !file_path.is_file() {
        return Err(format!("File not found: {path}"));
    }

    let source = fs::read_to_string(&file_path)
        .map_err(|e| format!("Could not read file \"{path}\": {e}"))?;

    let canonical_path = file_path.canonicalize().unwrap_or(file_path);

    let file_name = canonical_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled.md")
        .to_string();

    let parent_dir = canonical_path
        .parent()
        .map(|p| p.to_string_lossy().into_owned());

    let base_id = canonical_path
        .parent()
        .map(|p| state.register_base_dir(p.to_path_buf()));

    let rendered = render_markdown(&source, base_id.as_deref());
    let title = rendered.title.unwrap_or_else(|| file_name.clone());

    Ok(RenderedDocument {
        file_path: Some(canonical_path.to_string_lossy().into_owned()),
        file_name,
        parent_dir,
        base_id,
        title,
        html: rendered.html,
        raw_markdown: source,
        word_count: rendered.word_count,
        reading_time_minutes: rendered.reading_time_minutes,
    })
}

#[tauri::command]
fn render_markdown_preview(source: String, file_name: String) -> RenderedDocument {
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
}

#[tauri::command]
fn render_markdown_source(source: String, base_id: Option<String>) -> RenderOutput {
    render_markdown(&source, base_id.as_deref())
}

#[tauri::command]
fn save_markdown_file(
    path: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<SavedFileInfo, String> {
    let target = PathBuf::from(&path);
    let canonical_path = write_markdown_file(&target, &content)?;

    let file_name = canonical_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled.md")
        .to_string();

    let parent_dir = canonical_path
        .parent()
        .map(|p| p.to_string_lossy().into_owned());

    let base_id = canonical_path
        .parent()
        .map(|p| state.register_base_dir(p.to_path_buf()));

    Ok(SavedFileInfo {
        file_path: canonical_path.to_string_lossy().into_owned(),
        file_name,
        parent_dir,
        base_id,
    })
}

#[tauri::command]
fn get_initial_file(window: WebviewWindow, state: State<'_, AppState>) -> Option<String> {
    state
        .take_initial_file_for(window.label())
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn get_platform_info(window: WebviewWindow, state: State<'_, AppState>) -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        mica_active: state.mica_active(),
        effective_theme: resolve_effective_theme(&window, "system"),
        system_accent: windows_integration::get_system_accent_color(),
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
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> ThemeApplyResult {
    let result = apply_window_theme_and_mica(&window, &mode);
    state.set_mica_active(result.mica_active);
    result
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
    Ok(resolved.to_string_lossy().into_owned())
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
    state.set_window_summary(window.label(), title, tab_count);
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
async fn create_new_window(
    app: AppHandle,
    caller: WebviewWindow,
    state: State<'_, AppState>,
    initial_file: Option<String>,
) -> Result<String, String> {
    const WIN_WIDTH: f64 = 1100.0;
    const WIN_HEIGHT: f64 = 760.0;

    let label = state.next_window_label();

    if let Some(path_str) = initial_file {
        let candidate = PathBuf::from(&path_str);
        if candidate.is_file() {
            state.set_initial_file_for(&label, Some(candidate));
        }
    }

    // Cascade smoothly over the calling window in logical coordinates
    let cascade_pos = caller.outer_position().ok().map(|pos| {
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

        compute_cascade_position(origin_x, origin_y, WIN_WIDTH, WIN_HEIGHT, monitor_bounds)
    });

    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("Markdown Reader")
        .inner_size(WIN_WIDTH, WIN_HEIGHT)
        .min_inner_size(640.0, 480.0)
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

    state.set_window_summary(&label, "Markdown Reader".to_string(), 0);
    let result = apply_window_theme_and_mica(&window, "system");
    state.set_mica_active(result.mica_active);
    let _ = window.set_focus();
    broadcast_windows_changed(&app, None);

    Ok(label)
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
                .or_else(|| windows.values().next());

            if let Some(window) = target_window {
                let _ = window.unminimize();
                let _ = window.set_focus();

                if let Some(file_path) = resolve_cli_file_arg(&args) {
                    let _ = app.emit_to(
                        window.label(),
                        "open-file",
                        file_path.to_string_lossy().into_owned(),
                    );
                }
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let app = window.app_handle();
                let label = window.label().to_string();
                app.state::<AppState>().remove_window_summary(&label);
                broadcast_windows_changed(app, Some(&label));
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
                Ok(target_path) => match fs::read(&target_path) {
                    Ok(bytes) => {
                        let mime = mime_guess::from_path(&target_path)
                            .first_or_octet_stream()
                            .essence_str()
                            .to_string();
                        Response::builder()
                            .status(StatusCode::OK)
                            .header(CONTENT_TYPE, mime)
                            .body(bytes)
                            .unwrap()
                    }
                    Err(_) => Response::builder()
                        .status(StatusCode::NOT_FOUND)
                        .body(Vec::new())
                        .unwrap(),
                },
                Err(_) => Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .body(Vec::new())
                    .unwrap(),
            }
        })
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let initial_file = resolve_cli_file_arg(&args);

            let state = app.state::<AppState>();
            state.set_initial_file_for("main", initial_file);
            state.set_window_summary("main", "Markdown Reader".to_string(), 0);

            if let Some(window) = app.get_webview_window("main") {
                let result = apply_window_theme_and_mica(&window, "system");
                state.set_mica_active(result.mica_active);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_markdown_file,
            render_markdown_preview,
            render_markdown_source,
            save_markdown_file,
            get_initial_file,
            get_platform_info,
            get_system_accent_color,
            get_file_association_status,
            register_file_associations,
            open_default_apps_settings,
            set_theme_mode,
            resolve_relative_markdown,
            create_new_window,
            list_open_windows,
            update_window_summary,
            focus_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running Markdown Reader");
}
