mod markdown;
mod state;
mod window_effects;

use std::fs;
use std::path::PathBuf;

use serde::Serialize;
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
use tauri::{Emitter, Manager, State, WebviewWindow};

use crate::markdown::{
    is_markdown_path, render_markdown, resolve_cli_file_arg, resolve_sandboxed_path,
    write_markdown_file, RenderOutput, RenderedDocument,
};
use crate::state::AppState;
use crate::window_effects::{
    apply_window_theme_and_mica, resolve_effective_theme, ThemeApplyResult,
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub mica_active: bool,
    pub effective_theme: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedFileInfo {
    pub file_path: String,
    pub file_name: String,
    pub parent_dir: Option<String>,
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
    state.set_current_file(canonical_path.clone());

    let file_name = canonical_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled.md")
        .to_string();

    let parent_dir = canonical_path
        .parent()
        .map(|p| p.to_string_lossy().into_owned());

    let rendered = render_markdown(&source, true);
    let title = rendered.title.unwrap_or_else(|| file_name.clone());

    Ok(RenderedDocument {
        file_path: Some(canonical_path.to_string_lossy().into_owned()),
        file_name,
        parent_dir,
        title,
        html: rendered.html,
        raw_markdown: source,
        word_count: rendered.word_count,
        reading_time_minutes: rendered.reading_time_minutes,
    })
}

#[tauri::command]
fn render_markdown_preview(
    source: String,
    file_name: String,
    state: State<'_, AppState>,
) -> RenderedDocument {
    state.clear_current_file();
    let rendered = render_markdown(&source, false);
    let title = rendered.title.unwrap_or_else(|| file_name.clone());

    RenderedDocument {
        file_path: None,
        file_name,
        parent_dir: None,
        title,
        html: rendered.html,
        raw_markdown: source,
        word_count: rendered.word_count,
        reading_time_minutes: rendered.reading_time_minutes,
    }
}

#[tauri::command]
fn render_markdown_source(source: String, state: State<'_, AppState>) -> RenderOutput {
    let has_local_base = state.current_base_dir().is_some();
    render_markdown(&source, has_local_base)
}

#[tauri::command]
fn save_markdown_file(
    path: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<SavedFileInfo, String> {
    let target = PathBuf::from(&path);
    let canonical_path = write_markdown_file(&target, &content)?;
    state.set_current_file(canonical_path.clone());

    let file_name = canonical_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Untitled.md")
        .to_string();

    let parent_dir = canonical_path
        .parent()
        .map(|p| p.to_string_lossy().into_owned());

    Ok(SavedFileInfo {
        file_path: canonical_path.to_string_lossy().into_owned(),
        file_name,
        parent_dir,
    })
}

#[tauri::command]
fn get_initial_file(state: State<'_, AppState>) -> Option<String> {
    state
        .take_initial_file()
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn get_platform_info(window: WebviewWindow, state: State<'_, AppState>) -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        mica_active: state.mica_active(),
        effective_theme: resolve_effective_theme(&window, "system"),
    }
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
    state: State<'_, AppState>,
) -> Result<String, String> {
    let base_dir = state
        .current_base_dir()
        .ok_or_else(|| "No local document is currently open".to_string())?;

    // Strip any fragment or query portion before resolving the file path
    let path_part = relative_href
        .split(['#', '?'])
        .next()
        .unwrap_or_default();

    let resolved = resolve_sandboxed_path(&base_dir, path_part)?;
    if !is_markdown_path(&resolved) {
        return Err("Target file is not a Markdown document".to_string());
    }
    Ok(resolved.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }

            if let Some(file_path) = resolve_cli_file_arg(&args) {
                let _ = app.emit("open-file", file_path.to_string_lossy().into_owned());
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .register_uri_scheme_protocol("mdimg", |ctx, request| {
            let app_handle = ctx.app_handle();
            let state = app_handle.state::<AppState>();

            let Some(base_dir) = state.current_base_dir() else {
                return Response::builder()
                    .status(StatusCode::FORBIDDEN)
                    .body(Vec::new())
                    .unwrap();
            };

            let req_path = request.uri().path();
            match resolve_sandboxed_path(&base_dir, req_path) {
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
            state.set_initial_file(initial_file);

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
            set_theme_mode,
            resolve_relative_markdown
        ])
        .run(tauri::generate_context!())
        .expect("error while running Markdown Reader");
}
