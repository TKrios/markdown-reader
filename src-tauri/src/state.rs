use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct ReaderState {
    base_dirs: HashMap<String, PathBuf>,
    dir_to_id: HashMap<PathBuf, String>,
    next_base_id: u64,
    initial_files: HashMap<String, PathBuf>,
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
}
