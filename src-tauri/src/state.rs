use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::spellcheck::{load_custom_dictionary_from_path, save_custom_dictionary_to_path};
use crate::spellcheck_core::normalize_dictionary_word;

static TMP_WRITE_SEQ: AtomicU64 = AtomicU64::new(1);

type DelayedJob = Box<dyn FnOnce() + Send + 'static>;
type ScheduledQueue = Arc<(Mutex<Vec<(Instant, DelayedJob)>>, Condvar)>;

/// Single background thread that executes delayed callbacks without spawning a new OS thread
/// on every window resize, move, or focus event.
pub struct DelayedTaskScheduler {
    inner: ScheduledQueue,
}

impl DelayedTaskScheduler {
    fn new() -> Self {
        let inner: ScheduledQueue = Arc::new((Mutex::new(Vec::new()), Condvar::new()));
        let worker = Arc::clone(&inner);
        std::thread::Builder::new()
            .name("md-reader-timer".to_string())
            .spawn(move || {
                let (lock, cvar) = &*worker;
                loop {
                    let due_jobs: Vec<DelayedJob> = {
                        let mut queue = lock.lock().unwrap_or_else(|e| e.into_inner());
                        loop {
                            let now = Instant::now();
                            let next_deadline = queue.iter().map(|(at, _)| *at).min();
                            match next_deadline {
                                None => {
                                    queue = cvar.wait(queue).unwrap_or_else(|e| e.into_inner());
                                }
                                Some(deadline) if deadline <= now => {
                                    let mut ready = Vec::new();
                                    let mut i = 0;
                                    while i < queue.len() {
                                        if queue[i].0 <= now {
                                            ready.push(queue.swap_remove(i).1);
                                        } else {
                                            i += 1;
                                        }
                                    }
                                    break ready;
                                }
                                Some(deadline) => {
                                    let wait_for = deadline.saturating_duration_since(now);
                                    let (guard, _) = cvar
                                        .wait_timeout(queue, wait_for)
                                        .unwrap_or_else(|e| e.into_inner());
                                    queue = guard;
                                }
                            }
                        }
                    };

                    for job in due_jobs {
                        job();
                    }
                }
            })
            .expect("failed to start delayed task scheduler thread");
        Self { inner }
    }

    pub fn global() -> &'static Self {
        static SCHEDULER: OnceLock<DelayedTaskScheduler> = OnceLock::new();
        SCHEDULER.get_or_init(DelayedTaskScheduler::new)
    }

    pub fn schedule<F>(&self, delay: Duration, task: F)
    where
        F: FnOnce() + Send + 'static,
    {
        let (lock, cvar) = &*self.inner;
        let mut queue = lock.lock().unwrap_or_else(|e| e.into_inner());
        queue.push((Instant::now() + delay, Box::new(task)));
        cvar.notify_one();
    }
}

pub const DEFAULT_WIN_WIDTH: f64 = 1100.0;
pub const DEFAULT_WIN_HEIGHT: f64 = 760.0;
pub const MIN_WIN_WIDTH: f64 = 640.0;
pub const MIN_WIN_HEIGHT: f64 = 480.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedWindowSize {
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub maximized: bool,
}

impl Default for SavedWindowSize {
    fn default() -> Self {
        Self {
            width: DEFAULT_WIN_WIDTH,
            height: DEFAULT_WIN_HEIGHT,
            maximized: false,
        }
    }
}

impl SavedWindowSize {
    /// Ensures stored logical dimensions are finite and respect minimum window constraints.
    pub fn sanitized(self) -> Self {
        let width = if self.width.is_finite() && self.width > 0.0 {
            self.width.round().max(MIN_WIN_WIDTH)
        } else {
            DEFAULT_WIN_WIDTH
        };
        let height = if self.height.is_finite() && self.height > 0.0 {
            self.height.round().max(MIN_WIN_HEIGHT)
        } else {
            DEFAULT_WIN_HEIGHT
        };
        Self {
            width,
            height,
            maximized: self.maximized,
        }
    }

    /// Clamps logical dimensions to fit within the available monitor work area
    /// while preserving minimum usable window dimensions.
    pub fn clamped_to_monitor(self, monitor_logical_size: Option<(f64, f64)>) -> Self {
        let mut s = self.sanitized();
        if let Some((mon_w, mon_h)) = monitor_logical_size {
            if mon_w.is_finite() && mon_w > 0.0 {
                let max_w = mon_w.floor().max(MIN_WIN_WIDTH);
                s.width = s.width.min(max_w);
            }
            if mon_h.is_finite() && mon_h > 0.0 {
                let max_h = mon_h.floor().max(MIN_WIN_HEIGHT);
                s.height = s.height.min(max_h);
            }
        }
        s
    }
}

pub fn load_window_size_from_path(path: &Path) -> Option<SavedWindowSize> {
    let raw = fs::read_to_string(path).ok()?;
    let parsed: SavedWindowSize = serde_json::from_str(&raw).ok()?;
    Some(parsed.sanitized())
}

pub fn save_window_size_to_path(path: &Path, size: SavedWindowSize) -> Result<(), String> {
    let sanitized = size.sanitized();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create window state directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("Could not serialize window state: {e}"))?;

    let seq = TMP_WRITE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!(
        "window-state.{}.{seq}.tmp",
        std::process::id()
    );
    let tmp_path = path.with_file_name(tmp_name);
    if fs::write(&tmp_path, &json).is_ok() && fs::rename(&tmp_path, path).is_ok() {
        return Ok(());
    }
    let _ = fs::remove_file(&tmp_path);
    fs::write(path, &json).map_err(|e| format!("Could not save window state: {e}"))
}

#[derive(Debug, Clone)]
pub struct WindowSummary {
    pub title: String,
    pub tab_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DetachedTabPayload {
    pub file_path: Option<String>,
    pub file_name: String,
    pub parent_dir: Option<String>,
    pub base_id: Option<String>,
    pub title: String,
    pub raw_markdown: String,
    pub saved_markdown: String,
    pub view_mode: String,
    pub preview_scroll_top: f64,
    pub editor_scroll_top: f64,
    pub is_sample: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonitorKey {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_bits: u64,
}

pub struct ReaderState {
    base_dirs: HashMap<String, PathBuf>,
    dir_to_id: HashMap<PathBuf, String>,
    next_base_id: u64,
    initial_files: HashMap<String, PathBuf>,
    detached_tabs: HashMap<String, DetachedTabPayload>,
    window_summaries: HashMap<String, WindowSummary>,
    window_monitors: HashMap<String, MonitorKey>,
    window_focus_order: Vec<String>,
    active_drag_hover: Option<(String, String)>,
    mica_refresh_seq: HashMap<String, u64>,
    saved_window_size: SavedWindowSize,
    window_state_path: Option<PathBuf>,
    window_size_save_seq: u64,
    window_size_ready: bool,
    theme_mode: String,
    ui_scale: f64,
    next_window_id: u64,
    mica_active: bool,
    custom_dictionary_path: Option<PathBuf>,
    custom_dictionary_words: Vec<String>,
    session_ignored_words: Vec<String>,
}

impl Default for ReaderState {
    fn default() -> Self {
        Self {
            base_dirs: HashMap::new(),
            dir_to_id: HashMap::new(),
            next_base_id: 1,
            initial_files: HashMap::new(),
            detached_tabs: HashMap::new(),
            window_summaries: HashMap::new(),
            window_monitors: HashMap::new(),
            window_focus_order: Vec::new(),
            active_drag_hover: None,
            mica_refresh_seq: HashMap::new(),
            saved_window_size: SavedWindowSize::default(),
            window_state_path: None,
            window_size_save_seq: 0,
            window_size_ready: false,
            theme_mode: "system".to_string(),
            ui_scale: 1.0,
            next_window_id: 2,
            mica_active: false,
            custom_dictionary_path: None,
            custom_dictionary_words: Vec::new(),
            session_ignored_words: Vec::new(),
        }
    }
}

#[derive(Default)]
pub struct AppState(pub Mutex<ReaderState>);

impl AppState {
    fn lock_state(&self) -> MutexGuard<'_, ReaderState> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Registers a document's parent directory and returns a stable opaque ID (`b1`, `b2`, ...)
    /// for scoping `mdimg://` local image requests across multiple tabs and windows.
    pub fn register_base_dir(&self, dir: PathBuf) -> String {
        let canonical = dir.canonicalize().unwrap_or(dir);
        let mut guard = self.lock_state();
        if let Some(existing) = guard.dir_to_id.get(&canonical) {
            return existing.clone();
        }
        let id = format!("b{}", guard.next_base_id);
        guard.next_base_id += 1;
        guard.dir_to_id.insert(canonical.clone(), id.clone());
        guard.base_dirs.insert(id.clone(), canonical);
        id
    }

    pub fn base_dir_for(&self, base_id: &str) -> Option<PathBuf> {
        self.lock_state().base_dirs.get(base_id).cloned()
    }

    pub fn has_base_id(&self, base_id: &str) -> bool {
        self.lock_state().base_dirs.contains_key(base_id)
    }

    pub fn set_initial_file_for(&self, window_label: &str, file_path: Option<PathBuf>) {
        let mut guard = self.lock_state();
        if let Some(path) = file_path {
            guard.initial_files.insert(window_label.to_string(), path);
        } else {
            guard.initial_files.remove(window_label);
        }
    }

    pub fn take_initial_file_for(&self, window_label: &str) -> Option<PathBuf> {
        self.lock_state().initial_files.remove(window_label)
    }

    pub fn set_detached_tab_for(&self, window_label: &str, payload: DetachedTabPayload) {
        self.lock_state()
            .detached_tabs
            .insert(window_label.to_string(), payload);
    }

    pub fn take_detached_tab_for(&self, window_label: &str) -> Option<DetachedTabPayload> {
        self.lock_state().detached_tabs.remove(window_label)
    }

    pub fn set_window_summary(&self, window_label: &str, title: String, tab_count: usize) {
        self.lock_state()
            .window_summaries
            .insert(window_label.to_string(), WindowSummary { title, tab_count });
    }

    pub fn remove_window_summary(&self, window_label: &str) -> Option<String> {
        let mut guard = self.lock_state();
        guard.window_summaries.remove(window_label);
        guard.initial_files.remove(window_label);
        guard.detached_tabs.remove(window_label);
        guard.window_monitors.remove(window_label);
        guard.mica_refresh_seq.remove(window_label);
        guard.window_focus_order.retain(|l| l != window_label);
        if let Some((ref source, ref target)) = guard.active_drag_hover {
            if source == window_label {
                let prev_target = target.clone();
                guard.active_drag_hover = None;
                return Some(prev_target);
            }
            if target == window_label {
                guard.active_drag_hover = None;
            }
        }
        None
    }

    pub fn record_window_focus(&self, window_label: &str) {
        let mut guard = self.lock_state();
        guard.window_focus_order.retain(|l| l != window_label);
        guard.window_focus_order.insert(0, window_label.to_string());
    }

    #[cfg_attr(target_os = "windows", allow(dead_code))]
    pub fn window_focus_order(&self) -> Vec<String> {
        self.lock_state().window_focus_order.clone()
    }

    /// Updates the hovered target window for an active drag from `source_label`.
    /// Returns the previously hovered target label if it differs from the new target.
    pub fn set_drag_hover_target(
        &self,
        source_label: &str,
        target_label: Option<&str>,
    ) -> Option<String> {
        let mut guard = self.lock_state();
        let prev_target = match guard.active_drag_hover {
            Some((ref src, ref tgt)) if src == source_label => Some(tgt.clone()),
            _ => None,
        };

        if prev_target.as_deref() == target_label {
            return None;
        }

        match target_label {
            Some(tgt) => {
                guard.active_drag_hover = Some((source_label.to_string(), tgt.to_string()));
            }
            None => {
                if matches!(guard.active_drag_hover, Some((ref src, _)) if src == source_label) {
                    guard.active_drag_hover = None;
                }
            }
        }

        prev_target
    }

    pub fn clear_drag_hover_for_source(&self, source_label: &str) -> Option<String> {
        let mut guard = self.lock_state();
        if matches!(guard.active_drag_hover, Some((ref src, _)) if src == source_label) {
            return guard.active_drag_hover.take().map(|(_, target)| target);
        }
        None
    }

    pub fn set_theme_mode(&self, mode: &str) {
        self.lock_state().theme_mode = mode.to_string();
    }

    pub fn theme_mode(&self) -> String {
        self.lock_state().theme_mode.clone()
    }

    pub fn set_ui_scale(&self, scale: f64) -> f64 {
        let clamped = if scale.is_finite() {
            scale.clamp(0.5, 2.0)
        } else {
            1.0
        };
        self.lock_state().ui_scale = clamped;
        clamped
    }

    pub fn ui_scale(&self) -> f64 {
        self.lock_state().ui_scale
    }

    /// Updates the recorded monitor for `window_label`. Returns `true` when the window
    /// transitioned from one known monitor to a different monitor.
    pub fn update_window_monitor(&self, window_label: &str, key: MonitorKey) -> bool {
        let mut guard = self.lock_state();
        let previous = guard
            .window_monitors
            .insert(window_label.to_string(), key.clone());
        matches!(previous, Some(prev) if prev != key)
    }

    pub fn bump_mica_refresh_seq(&self, window_label: &str) -> u64 {
        let mut guard = self.lock_state();
        let entry = guard
            .mica_refresh_seq
            .entry(window_label.to_string())
            .or_insert(0);
        *entry += 1;
        *entry
    }

    pub fn current_mica_refresh_seq(&self, window_label: &str) -> u64 {
        self.lock_state()
            .mica_refresh_seq
            .get(window_label)
            .copied()
            .unwrap_or(0)
    }

    pub fn window_summary(&self, window_label: &str) -> Option<WindowSummary> {
        self.lock_state()
            .window_summaries
            .get(window_label)
            .cloned()
    }

    pub fn next_window_label(&self) -> String {
        let mut guard = self.lock_state();
        let id = guard.next_window_id;
        guard.next_window_id += 1;
        format!("win-{id}")
    }

    pub fn set_mica_active(&self, active: bool) {
        self.lock_state().mica_active = active;
    }

    pub fn mica_active(&self) -> bool {
        self.lock_state().mica_active
    }

    /// Configures the on-disk persistence path and loads any previously saved window size.
    pub fn init_window_state_path(&self, path: PathBuf) -> SavedWindowSize {
        let loaded = load_window_size_from_path(&path).unwrap_or_default();
        let mut guard = self.lock_state();
        guard.window_state_path = Some(path);
        guard.saved_window_size = loaded;
        loaded
    }

    pub fn mark_window_size_ready(&self) {
        self.lock_state().window_size_ready = true;
    }

    pub fn saved_window_size(&self) -> SavedWindowSize {
        self.lock_state().saved_window_size
    }

    /// Updates the in-memory remembered window size (preserving normal non-maximized
    /// dimensions when maximized) and returns a debounced write token when the state changed.
    pub fn record_window_size(
        &self,
        logical_width: f64,
        logical_height: f64,
        maximized: bool,
    ) -> Option<(PathBuf, SavedWindowSize, u64)> {
        let mut guard = self.lock_state();
        if !guard.window_size_ready {
            return None;
        }

        let mut next = guard.saved_window_size;
        if maximized {
            next.maximized = true;
        } else {
            if !logical_width.is_finite()
                || !logical_height.is_finite()
                || logical_width < MIN_WIN_WIDTH
                || logical_height < MIN_WIN_HEIGHT
            {
                return None;
            }
            next.width = logical_width.round();
            next.height = logical_height.round();
            next.maximized = false;
        }

        if next == guard.saved_window_size {
            return None;
        }

        guard.saved_window_size = next;
        guard.window_size_save_seq += 1;
        let seq = guard.window_size_save_seq;
        let path = guard.window_state_path.clone()?;
        Some((path, next, seq))
    }

    pub fn current_window_size_save_seq(&self) -> u64 {
        self.lock_state().window_size_save_seq
    }

    pub fn flush_window_size_snapshot(&self) -> Option<(PathBuf, SavedWindowSize)> {
        let guard = self.lock_state();
        if !guard.window_size_ready {
            return None;
        }
        let path = guard.window_state_path.clone()?;
        Some((path, guard.saved_window_size))
    }

    /// Configures the on-disk custom dictionary path and loads persisted words.
    pub fn init_custom_dictionary_path(&self, path: PathBuf) -> Vec<String> {
        let loaded = load_custom_dictionary_from_path(&path);
        let mut guard = self.lock_state();
        guard.custom_dictionary_path = Some(path);
        guard.custom_dictionary_words = loaded.clone();
        loaded
    }

    pub fn custom_dictionary_words(&self) -> Vec<String> {
        self.lock_state().custom_dictionary_words.clone()
    }

    pub fn add_custom_dictionary_word(&self, raw: &str) -> Result<Vec<String>, String> {
        let word = normalize_dictionary_word(raw)
            .ok_or_else(|| "Enter a single word without spaces or control characters.".to_string())?;
        let lower = word.to_lowercase();

        let (snapshot, path) = {
            let mut guard = self.lock_state();
            if !guard
                .custom_dictionary_words
                .iter()
                .any(|existing| existing.to_lowercase() == lower)
            {
                guard.custom_dictionary_words.push(word);
                guard
                    .custom_dictionary_words
                    .sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
            }
            (
                guard.custom_dictionary_words.clone(),
                guard.custom_dictionary_path.clone(),
            )
        };

        if let Some(dict_path) = path {
            save_custom_dictionary_to_path(&dict_path, &snapshot)?;
        }
        Ok(snapshot)
    }

    pub fn remove_custom_dictionary_word(&self, raw: &str) -> Result<Vec<String>, String> {
        let target = raw.trim().to_lowercase();
        let (snapshot, path, changed) = {
            let mut guard = self.lock_state();
            let before = guard.custom_dictionary_words.len();
            guard
                .custom_dictionary_words
                .retain(|existing| existing.to_lowercase() != target);
            let changed = guard.custom_dictionary_words.len() != before;
            (
                guard.custom_dictionary_words.clone(),
                guard.custom_dictionary_path.clone(),
                changed,
            )
        };

        if changed {
            if let Some(dict_path) = path {
                save_custom_dictionary_to_path(&dict_path, &snapshot)?;
            }
        }
        Ok(snapshot)
    }

    pub fn session_ignored_words(&self) -> Vec<String> {
        self.lock_state().session_ignored_words.clone()
    }

    pub fn add_session_ignored_word(&self, raw: &str) -> Vec<String> {
        let Some(word) = normalize_dictionary_word(raw) else {
            return self.session_ignored_words();
        };
        let lower = word.to_lowercase();
        let mut guard = self.lock_state();
        if !guard
            .session_ignored_words
            .iter()
            .any(|existing| existing.to_lowercase() == lower)
        {
            guard.session_ignored_words.push(word);
        }
        guard.session_ignored_words.clone()
    }
}

/// Computes a cascaded logical `(x, y)` position offset from the calling window,
/// wrapping cleanly inside the monitor's work area when available so new windows stay visible.
pub fn compute_cascade_position(
    origin_x: f64,
    origin_y: f64,
    win_width: f64,
    win_height: f64,
    monitor_bounds: Option<(f64, f64, f64, f64)>,
) -> (f64, f64) {
    const CASCADE_STEP: f64 = 36.0;
    const EDGE_MARGIN: f64 = 40.0;

    let mut next_x = origin_x + CASCADE_STEP;
    let mut next_y = origin_y + CASCADE_STEP;

    if let Some((mon_x, mon_y, mon_w, mon_h)) = monitor_bounds {
        let max_x = mon_x + mon_w - win_width;
        let max_y = mon_y + mon_h - win_height;

        if next_x > max_x {
            next_x = mon_x + EDGE_MARGIN;
        }
        if next_y > max_y {
            next_y = mon_y + EDGE_MARGIN;
        }
        if next_x < mon_x {
            next_x = mon_x + EDGE_MARGIN;
        }
        if next_y < mon_y {
            next_y = mon_y + EDGE_MARGIN;
        }
    }

    (next_x, next_y)
}

/// Computes a clamped logical `(x, y)` position for a window created by detaching a tab,
/// ensuring the window remains accessible inside the monitor bounds when available.
pub fn compute_detach_window_position(
    target_x: f64,
    target_y: f64,
    win_width: f64,
    win_height: f64,
    monitor_bounds: Option<(f64, f64, f64, f64)>,
) -> (f64, f64) {
    const EDGE_PADDING: f64 = 12.0;

    let mut x = target_x;
    let mut y = target_y;

    if let Some((mon_x, mon_y, mon_w, mon_h)) = monitor_bounds {
        let min_x = mon_x + EDGE_PADDING;
        let min_y = mon_y + EDGE_PADDING;
        let max_x = (mon_x + mon_w - win_width - EDGE_PADDING).max(min_x);
        let max_y = (mon_y + mon_h - win_height - EDGE_PADDING).max(min_y);

        x = x.clamp(min_x, max_x);
        y = y.clamp(min_y, max_y);
    }

    (x, y)
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(target_os = "windows", allow(dead_code))]
pub struct WindowBounds {
    pub label: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct WindowHit {
    pub label: String,
    pub client_x: f64,
    pub client_y: f64,
}

pub fn compute_client_coords(
    cursor_x: f64,
    cursor_y: f64,
    win_x: f64,
    win_y: f64,
    scale_factor: f64,
    ui_scale: f64,
) -> (f64, f64) {
    let effective_scale = scale_factor.max(0.5) * ui_scale.clamp(0.5, 2.0);
    (
        (cursor_x - win_x) / effective_scale,
        (cursor_y - win_y) / effective_scale,
    )
}

/// Cross-platform fallback hit-testing using physical window bounds ordered by MRU focus.
#[cfg_attr(target_os = "windows", allow(dead_code))]
pub fn find_drop_target_window(
    cursor_x: f64,
    cursor_y: f64,
    source_label: &str,
    windows: &[WindowBounds],
    focus_order: &[String],
    ui_scale: f64,
) -> Option<WindowHit> {
    let rank = |label: &str| -> usize {
        focus_order
            .iter()
            .position(|l| l == label)
            .unwrap_or(usize::MAX)
    };

    let mut best: Option<(usize, &WindowBounds)> = None;
    for win in windows {
        if win.label == source_label || win.width <= 0.0 || win.height <= 0.0 {
            continue;
        }
        let inside = cursor_x >= win.x
            && cursor_x < win.x + win.width
            && cursor_y >= win.y
            && cursor_y < win.y + win.height;
        if !inside {
            continue;
        }
        let r = rank(&win.label);
        let is_better = match best {
            None => true,
            Some((best_r, _)) => r < best_r,
        };
        if is_better {
            best = Some((r, win));
        }
    }

    best.map(|(_, win)| {
        let (client_x, client_y) = compute_client_coords(
            cursor_x,
            cursor_y,
            win.x,
            win.y,
            win.scale_factor,
            ui_scale,
        );
        WindowHit {
            label: win.label.clone(),
            client_x,
            client_y,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registers_and_deduplicates_base_dirs() {
        let state = AppState::default();
        let dir_a = std::env::temp_dir();
        let id1 = state.register_base_dir(dir_a.clone());
        let id2 = state.register_base_dir(dir_a.clone());
        assert_eq!(id1, id2);
        assert!(state.base_dir_for(&id1).is_some());
        assert!(state.base_dir_for("nonexistent").is_none());
    }

    #[test]
    fn stores_per_window_initial_files_and_increments_window_labels() {
        let state = AppState::default();
        assert_eq!(state.next_window_label(), "win-2");
        assert_eq!(state.next_window_label(), "win-3");

        let p = PathBuf::from("README.md");
        state.set_initial_file_for("win-2", Some(p.clone()));
        assert_eq!(state.take_initial_file_for("main"), None);
        assert_eq!(state.take_initial_file_for("win-2"), Some(p));
        assert_eq!(state.take_initial_file_for("win-2"), None);
    }

    #[test]
    fn tracks_window_summaries_and_cleans_up_on_remove() {
        let state = AppState::default();
        state.set_window_summary("main", "README.md".to_string(), 2);
        let summary = state.window_summary("main").expect("summary exists");
        assert_eq!(summary.title, "README.md");
        assert_eq!(summary.tab_count, 2);

        state.remove_window_summary("main");
        assert!(state.window_summary("main").is_none());
    }

    #[test]
    fn cascades_window_and_wraps_within_monitor_bounds() {
        // Normal cascade inside 1920x1080 monitor
        assert_eq!(
            compute_cascade_position(200.0, 100.0, 1100.0, 760.0, Some((0.0, 0.0, 1920.0, 1080.0))),
            (236.0, 136.0)
        );
        // Wraps back to top-left margin when cascading past bottom-right edge
        assert_eq!(
            compute_cascade_position(810.0, 310.0, 1100.0, 760.0, Some((0.0, 0.0, 1920.0, 1080.0))),
            (40.0, 40.0)
        );
    }

    #[test]
    fn stores_and_consumes_detached_tab_payload() {
        let state = AppState::default();
        let payload = DetachedTabPayload {
            file_path: Some("C:\\docs\\notes.md".to_string()),
            file_name: "notes.md".to_string(),
            parent_dir: Some("C:\\docs".to_string()),
            base_id: Some("b1".to_string()),
            title: "Notes".to_string(),
            raw_markdown: "# Notes\n\nUnsaved edit".to_string(),
            saved_markdown: "# Notes\n".to_string(),
            view_mode: "split".to_string(),
            preview_scroll_top: 120.5,
            editor_scroll_top: 84.0,
            is_sample: false,
        };

        state.set_detached_tab_for("win-2", payload.clone());
        assert_eq!(state.take_detached_tab_for("main"), None);
        assert_eq!(state.take_detached_tab_for("win-2"), Some(payload));
        assert_eq!(state.take_detached_tab_for("win-2"), None);
    }

    #[test]
    fn clamps_detached_window_position_within_monitor() {
        assert_eq!(
            compute_detach_window_position(
                320.0,
                140.0,
                1100.0,
                760.0,
                Some((0.0, 0.0, 1920.0, 1080.0))
            ),
            (320.0, 140.0)
        );
        assert_eq!(
            compute_detach_window_position(
                -50.0,
                900.0,
                1100.0,
                760.0,
                Some((0.0, 0.0, 1920.0, 1080.0))
            ),
            (12.0, 308.0)
        );
    }

    #[test]
    fn detects_monitor_transitions_per_window() {
        let state = AppState::default();
        let mon_a = MonitorKey {
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            scale_bits: 1.0_f64.to_bits(),
        };
        let mon_b = MonitorKey {
            x: 1920,
            y: 0,
            width: 2560,
            height: 1440,
            scale_bits: 1.25_f64.to_bits(),
        };

        // Initial monitor assignment is not a transition
        assert!(!state.update_window_monitor("main", mon_a.clone()));
        // Staying on the same monitor is not a transition
        assert!(!state.update_window_monitor("main", mon_a));
        // Moving onto a different monitor reports a transition
        assert!(state.update_window_monitor("main", mon_b.clone()));
        assert!(!state.update_window_monitor("main", mon_b));
    }

    #[test]
    fn clamps_and_stores_ui_scale() {
        let state = AppState::default();
        assert!((state.ui_scale() - 1.0).abs() < f64::EPSILON);
        assert!((state.set_ui_scale(1.25) - 1.25).abs() < f64::EPSILON);
        assert!((state.ui_scale() - 1.25).abs() < f64::EPSILON);
        assert!((state.set_ui_scale(0.1) - 0.5).abs() < f64::EPSILON);
        assert!((state.set_ui_scale(4.0) - 2.0).abs() < f64::EPSILON);
        assert!((state.set_ui_scale(f64::NAN) - 1.0).abs() < f64::EPSILON);
    }

    #[test]
    fn remembers_window_size_preserves_normal_size_when_maximized_and_persists() {
        let unique = format!(
            "markdown-reader-winstate-test-{}.json",
            std::process::id()
        );
        let path = std::env::temp_dir().join(unique);
        let _ = fs::remove_file(&path);

        let state = AppState::default();
        let initial = state.init_window_state_path(path.clone());
        assert_eq!(initial, SavedWindowSize::default());

        // Ignores resize events before startup restoration completes
        assert!(state.record_window_size(1400.0, 900.0, false).is_none());

        state.mark_window_size_ready();

        // Ignores sub-minimum or non-finite sizes (e.g. minimized 0x0)
        assert!(state.record_window_size(0.0, 0.0, false).is_none());
        assert!(state.record_window_size(300.0, 200.0, false).is_none());

        // Records normal resized dimensions
        let (save_path, snap1, seq1) = state
            .record_window_size(1340.4, 880.6, false)
            .expect("records normal size");
        assert_eq!(save_path, path);
        assert_eq!(
            snap1,
            SavedWindowSize {
                width: 1340.0,
                height: 881.0,
                maximized: false,
            }
        );
        assert_eq!(seq1, 1);

        // Maximizing preserves the normal width/height while recording maximized = true
        let (_, snap2, seq2) = state
            .record_window_size(1920.0, 1040.0, true)
            .expect("records maximized flag");
        assert_eq!(
            snap2,
            SavedWindowSize {
                width: 1340.0,
                height: 881.0,
                maximized: true,
            }
        );
        assert_eq!(seq2, 2);

        // Persist and reload from disk
        save_window_size_to_path(&path, snap2).expect("saves window state");
        let reloaded = load_window_size_from_path(&path).expect("loads window state");
        assert_eq!(reloaded, snap2);

        // Monitor clamping caps oversized dimensions to the monitor work area
        let clamped = SavedWindowSize {
            width: 2400.0,
            height: 1500.0,
            maximized: false,
        }
        .clamped_to_monitor(Some((1366.0, 728.0)));
        assert_eq!(clamped.width, 1366.0);
        assert_eq!(clamped.height, 728.0);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn hits_topmost_overlapping_target_window_and_scales_client_coords() {
        let windows = vec![
            WindowBounds {
                label: "main".to_string(),
                x: 0.0,
                y: 0.0,
                width: 1000.0,
                height: 800.0,
                scale_factor: 1.0,
            },
            WindowBounds {
                label: "win-2".to_string(),
                x: 200.0,
                y: 100.0,
                width: 900.0,
                height: 700.0,
                scale_factor: 1.25,
            },
            WindowBounds {
                label: "win-3".to_string(),
                x: 200.0,
                y: 100.0,
                width: 900.0,
                height: 700.0,
                scale_factor: 1.5,
            },
        ];
        let focus_order = vec!["win-3".to_string(), "win-2".to_string(), "main".to_string()];

        let hit = find_drop_target_window(500.0, 250.0, "main", &windows, &focus_order, 1.0)
            .expect("should hit topmost overlapping window");
        assert_eq!(hit.label, "win-3");
        assert!((hit.client_x - 200.0).abs() < 1e-6);
        assert!((hit.client_y - 100.0).abs() < 1e-6);

        let scaled = compute_client_coords(500.0, 250.0, 200.0, 100.0, 1.25, 1.2);
        assert!((scaled.0 - 200.0).abs() < 1e-6);
        assert!((scaled.1 - 100.0).abs() < 1e-6);
    }

    #[test]
    fn ignores_source_window_and_out_of_bounds_cursor() {
        let windows = vec![WindowBounds {
            label: "main".to_string(),
            x: 100.0,
            y: 100.0,
            width: 800.0,
            height: 600.0,
            scale_factor: 1.0,
        }];
        let focus_order = vec!["main".to_string()];

        assert!(find_drop_target_window(200.0, 200.0, "main", &windows, &focus_order, 1.0).is_none());
        assert!(find_drop_target_window(50.0, 50.0, "win-2", &windows, &focus_order, 1.0).is_none());
        assert!(find_drop_target_window(900.0, 200.0, "win-2", &windows, &focus_order, 1.0).is_none());
    }

    #[test]
    fn tracks_focus_order_and_drag_hover_cleanup_on_remove() {
        let state = AppState::default();
        state.record_window_focus("main");
        state.record_window_focus("win-2");
        state.record_window_focus("win-3");
        state.record_window_focus("main");
        assert_eq!(
            state.window_focus_order(),
            vec!["main".to_string(), "win-3".to_string(), "win-2".to_string()]
        );

        assert_eq!(state.set_drag_hover_target("main", Some("win-2")), None);
        assert_eq!(state.set_drag_hover_target("main", Some("win-2")), None);
        assert_eq!(
            state.set_drag_hover_target("main", Some("win-3")),
            Some("win-2".to_string())
        );
        assert_eq!(
            state.remove_window_summary("main"),
            Some("win-3".to_string())
        );
        assert_eq!(state.clear_drag_hover_for_source("main"), None);
        assert_eq!(
            state.window_focus_order(),
            vec!["win-3".to_string(), "win-2".to_string()]
        );
    }
}
