use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone)]
pub struct WindowSummary {
    pub title: String,
    pub tab_count: usize,
}

pub struct ReaderState {
    base_dirs: HashMap<String, PathBuf>,
    dir_to_id: HashMap<PathBuf, String>,
    next_base_id: u64,
    initial_files: HashMap<String, PathBuf>,
    window_summaries: HashMap<String, WindowSummary>,
    next_window_id: u64,
    mica_active: bool,
}

impl Default for ReaderState {
    fn default() -> Self {
        Self {
            base_dirs: HashMap::new(),
            dir_to_id: HashMap::new(),
            next_base_id: 1,
            initial_files: HashMap::new(),
            window_summaries: HashMap::new(),
            next_window_id: 2,
            mica_active: false,
        }
    }
}

#[derive(Default)]
pub struct AppState(pub Mutex<ReaderState>);

impl AppState {
    /// Registers a document's parent directory and returns a stable opaque ID (`b1`, `b2`, ...)
    /// for scoping `mdimg://` local image requests across multiple tabs and windows.
    pub fn register_base_dir(&self, dir: PathBuf) -> String {
        let canonical = dir.canonicalize().unwrap_or(dir);
        if let Ok(mut guard) = self.0.lock() {
            if let Some(existing) = guard.dir_to_id.get(&canonical) {
                return existing.clone();
            }
            let id = format!("b{}", guard.next_base_id);
            guard.next_base_id += 1;
            guard.dir_to_id.insert(canonical.clone(), id.clone());
            guard.base_dirs.insert(id.clone(), canonical);
            return id;
        }
        "b0".to_string()
    }

    pub fn base_dir_for(&self, base_id: &str) -> Option<PathBuf> {
        self.0
            .lock()
            .ok()
            .and_then(|guard| guard.base_dirs.get(base_id).cloned())
    }

    pub fn set_initial_file_for(&self, window_label: &str, file_path: Option<PathBuf>) {
        if let Ok(mut guard) = self.0.lock() {
            if let Some(path) = file_path {
                guard.initial_files.insert(window_label.to_string(), path);
            } else {
                guard.initial_files.remove(window_label);
            }
        }
    }

    pub fn take_initial_file_for(&self, window_label: &str) -> Option<PathBuf> {
        self.0
            .lock()
            .ok()
            .and_then(|mut guard| guard.initial_files.remove(window_label))
    }

    pub fn set_window_summary(&self, window_label: &str, title: String, tab_count: usize) {
        if let Ok(mut guard) = self.0.lock() {
            guard
                .window_summaries
                .insert(window_label.to_string(), WindowSummary { title, tab_count });
        }
    }

    pub fn remove_window_summary(&self, window_label: &str) {
        if let Ok(mut guard) = self.0.lock() {
            guard.window_summaries.remove(window_label);
            guard.initial_files.remove(window_label);
        }
    }

    pub fn window_summary(&self, window_label: &str) -> Option<WindowSummary> {
        self.0
            .lock()
            .ok()
            .and_then(|guard| guard.window_summaries.get(window_label).cloned())
    }

    pub fn next_window_label(&self) -> String {
        if let Ok(mut guard) = self.0.lock() {
            let id = guard.next_window_id;
            guard.next_window_id += 1;
            return format!("win-{id}");
        }
        "win-2".to_string()
    }

    pub fn set_mica_active(&self, active: bool) {
        if let Ok(mut guard) = self.0.lock() {
            guard.mica_active = active;
        }
    }

    pub fn mica_active(&self) -> bool {
        self.0
            .lock()
            .ok()
            .map(|guard| guard.mica_active)
            .unwrap_or(false)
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
}
