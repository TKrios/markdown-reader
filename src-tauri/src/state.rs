use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Default)]
pub struct ReaderState {
    pub current_file: Option<PathBuf>,
    pub current_base_dir: Option<PathBuf>,
    pub initial_file: Option<PathBuf>,
    pub mica_active: bool,
}

#[derive(Default)]
pub struct AppState(pub Mutex<ReaderState>);

impl AppState {
    pub fn set_current_file(&self, file_path: PathBuf) {
        if let Ok(mut guard) = self.0.lock() {
            guard.current_base_dir = file_path.parent().map(|p| p.to_path_buf());
            guard.current_file = Some(file_path);
        }
    }

    pub fn clear_current_file(&self) {
        if let Ok(mut guard) = self.0.lock() {
            guard.current_file = None;
            guard.current_base_dir = None;
        }
    }

    pub fn current_base_dir(&self) -> Option<PathBuf> {
        self.0
            .lock()
            .ok()
            .and_then(|guard| guard.current_base_dir.clone())
    }

    pub fn set_initial_file(&self, file_path: Option<PathBuf>) {
        if let Ok(mut guard) = self.0.lock() {
            guard.initial_file = file_path;
        }
    }

    pub fn take_initial_file(&self) -> Option<PathBuf> {
        self.0
            .lock()
            .ok()
            .and_then(|mut guard| guard.initial_file.take())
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
