use serde::Serialize;
use tauri::AppHandle;

pub const ASSOCIATED_EXTENSIONS: &[&str] = &[".md", ".markdown", ".mdown", ".mkd"];

#[cfg(target_os = "windows")]
const PROG_ID: &str = "TKrios.MarkdownReader.md";

#[cfg(target_os = "windows")]
const REGISTERED_APP_NAME: &str = "Markdown Reader";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileAssociationStatus {
    pub supported: bool,
    pub is_registered: bool,
    pub is_default_for_md: bool,
    pub current_md_prog_id: Option<String>,
    pub extensions: Vec<String>,
}

/// Converts a Windows DWM `AccentColor` DWORD (`0xAABBGGRR` little-endian ABGR) into `#RRGGBB`.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn parse_dwm_abgr_accent(value: u32) -> String {
    let r = value & 0xFF;
    let g = (value >> 8) & 0xFF;
    let b = (value >> 16) & 0xFF;
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// Converts a Windows DWM `ColorizationColor` DWORD (`0xAARRGGBB` ARGB) into `#RRGGBB`.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn parse_dwm_argb_colorization(value: u32) -> String {
    let r = (value >> 16) & 0xFF;
    let g = (value >> 8) & 0xFF;
    let b = value & 0xFF;
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// Checks if a Windows `.md` UserChoice ProgId belongs to Markdown Reader (either via
/// our HKCU registration or Tauri's MSI/NSIS installer ProgId).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn matches_markdown_reader_prog_id(prog_id: &str) -> bool {
    let lower = prog_id.to_ascii_lowercase();
    lower == "tkrios.markdownreader.md"
        || lower.contains("markdown-reader")
        || lower.contains("markdownreader")
        || lower.contains("com.tkrios.markdown-reader")
}

/// Reads the live Windows 11 system accent colour (`#rrggbb`) from the Windows DWM registry.
/// Returns `None` on non-Windows platforms or if the registry key cannot be read.
pub fn get_system_accent_color() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let dwm = hkcu.open_subkey("Software\\Microsoft\\Windows\\DWM").ok()?;

        if let Ok(accent) = dwm.get_value::<u32, _>("AccentColor") {
            return Some(parse_dwm_abgr_accent(accent));
        }
        if let Ok(colorization) = dwm.get_value::<u32, _>("ColorizationColor") {
            return Some(parse_dwm_argb_colorization(colorization));
        }
        None
    }

    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

/// Inspects Windows 11 HKCU file association registration and current `.md` UserChoice default.
pub fn get_file_association_status() -> FileAssociationStatus {
    let extensions: Vec<String> = ASSOCIATED_EXTENSIONS
        .iter()
        .map(|ext| (*ext).to_string())
        .collect();

    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        let has_prog_id = hkcu
            .open_subkey(format!("Software\\Classes\\{PROG_ID}\\shell\\open\\command"))
            .is_ok();

        let has_registered_app = hkcu
            .open_subkey("Software\\RegisteredApplications")
            .and_then(|k| k.get_value::<String, _>(REGISTERED_APP_NAME))
            .is_ok();

        let current_md_prog_id = hkcu
            .open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.md\\UserChoice")
            .and_then(|k| k.get_value::<String, _>("ProgId"))
            .ok()
            .filter(|s| !s.trim().is_empty());

        let is_default_for_md = current_md_prog_id
            .as_deref()
            .map(matches_markdown_reader_prog_id)
            .unwrap_or(false);

        FileAssociationStatus {
            supported: true,
            is_registered: has_prog_id && has_registered_app,
            is_default_for_md,
            current_md_prog_id,
            extensions,
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        FileAssociationStatus {
            supported: false,
            is_registered: false,
            is_default_for_md: false,
            current_md_prog_id: None,
            extensions,
        }
    }
}

/// Registers Markdown Reader per-user in `HKCU\Software\Classes` and `RegisteredApplications`
/// without requiring Administrator privileges, then notifies Windows Explorer.
pub fn register_file_associations() -> Result<FileAssociationStatus, String> {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::c_void;
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        #[link(name = "shell32")]
        extern "system" {
            fn SHChangeNotify(
                w_event_id: i32,
                u_flags: u32,
                dw_item1: *const c_void,
                dw_item2: *const c_void,
            );
        }

        let exe_path = std::env::current_exe()
            .map_err(|e| format!("Could not determine application path: {e}"))?;
        let exe_str = crate::markdown::format_display_path(&exe_path);
        if exe_str.is_empty()
            || exe_str.contains('"')
            || exe_str.chars().any(|c| c.is_control())
        {
            return Err("Refusing to register unsafe application executable path".to_string());
        }

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        // 1. Register ProgID
        let (prog_key, _) = hkcu
            .create_subkey(format!("Software\\Classes\\{PROG_ID}"))
            .map_err(|e| format!("Failed to register ProgID: {e}"))?;
        prog_key
            .set_value("", &"Markdown Document")
            .map_err(|e| format!("Failed to set ProgID description: {e}"))?;

        let (icon_key, _) = prog_key
            .create_subkey("DefaultIcon")
            .map_err(|e| format!("Failed to create DefaultIcon key: {e}"))?;
        icon_key
            .set_value("", &format!("\"{exe_str}\",0"))
            .map_err(|e| format!("Failed to set DefaultIcon value: {e}"))?;

        let (cmd_key, _) = prog_key
            .create_subkey("shell\\open\\command")
            .map_err(|e| format!("Failed to create open command key: {e}"))?;
        cmd_key
            .set_value("", &format!("\"{exe_str}\" \"%1\""))
            .map_err(|e| format!("Failed to set open command: {e}"))?;

        // 2. Register OpenWithProgids for each Markdown extension
        for ext in ASSOCIATED_EXTENSIONS {
            let (open_with_key, _) = hkcu
                .create_subkey(format!("Software\\Classes\\{ext}\\OpenWithProgids"))
                .map_err(|e| format!("Failed to register {ext} association: {e}"))?;
            open_with_key
                .set_value(PROG_ID, &"")
                .map_err(|e| format!("Failed to add {ext} ProgID: {e}"))?;
        }

        // 3. Register Application Capabilities & RegisteredApplications (enables Windows 11 Default Apps deep-link)
        let cap_path = "Software\\TKrios\\MarkdownReader\\Capabilities";
        let (cap_key, _) = hkcu
            .create_subkey(cap_path)
            .map_err(|e| format!("Failed to create Capabilities key: {e}"))?;
        cap_key
            .set_value("ApplicationName", &REGISTERED_APP_NAME)
            .map_err(|e| format!("Failed to set ApplicationName: {e}"))?;
        cap_key
            .set_value(
                "ApplicationDescription",
                &"A modern Windows 11 Markdown reader and editor",
            )
            .map_err(|e| format!("Failed to set ApplicationDescription: {e}"))?;

        let (assoc_key, _) = cap_key
            .create_subkey("FileAssociations")
            .map_err(|e| format!("Failed to create FileAssociations key: {e}"))?;
        for ext in ASSOCIATED_EXTENSIONS {
            assoc_key
                .set_value(ext, &PROG_ID)
                .map_err(|e| format!("Failed to register capability for {ext}: {e}"))?;
        }

        let (reg_apps, _) = hkcu
            .create_subkey("Software\\RegisteredApplications")
            .map_err(|e| format!("Failed to open RegisteredApplications: {e}"))?;
        reg_apps
            .set_value(REGISTERED_APP_NAME, &cap_path)
            .map_err(|e| format!("Failed to register application: {e}"))?;

        // Notify Windows Shell that file associations changed (SHCNE_ASSOCCHANGED = 0x08000000)
        unsafe {
            SHChangeNotify(0x0800_0000, 0x0000, std::ptr::null(), std::ptr::null());
        }

        Ok(get_file_association_status())
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("File association registration is only supported on Windows.".to_string())
    }
}

/// Opens Windows 11 Default Apps settings directly to Markdown Reader (falling back to general Default Apps).
pub fn open_default_apps_settings(app: &AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use tauri_plugin_opener::OpenerExt;

        let deep_link = "ms-settings:defaultapps?registeredAppUser=Markdown%20Reader";
        if app.opener().open_url(deep_link, None::<&str>).is_ok() {
            return Ok(());
        }
        app.opener()
            .open_url("ms-settings:defaultapps", None::<&str>)
            .map_err(|e| format!("Could not open Windows Default Apps settings: {e}"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Windows Default Apps settings are only available on Windows.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_dwm_abgr_accent_dword() {
        // Windows DWM AccentColor stores 0xAABBGGRR: for #0078D4 -> R=0x00, G=0x78, B=0xD4 => 0xFFD47800
        assert_eq!(parse_dwm_abgr_accent(0xFF_D4_78_00), "#0078d4");
        // For #E3008C -> R=0xE3, G=0x00, B=0x8C => 0xFF8C00E3
        assert_eq!(parse_dwm_abgr_accent(0xFF_8C_00_E3), "#e3008c");
    }

    #[test]
    fn parses_windows_dwm_argb_colorization_dword() {
        // ColorizationColor stores 0xAARRGGBB: for #0078D4 => 0xC40078D4
        assert_eq!(parse_dwm_argb_colorization(0xC4_00_78_D4), "#0078d4");
        assert_eq!(parse_dwm_argb_colorization(0xFF_10_7C_10), "#107c10");
    }

    #[test]
    fn identifies_markdown_reader_prog_ids() {
        assert!(matches_markdown_reader_prog_id("TKrios.MarkdownReader.md"));
        assert!(matches_markdown_reader_prog_id("com.tkrios.markdown-reader.md"));
        assert!(!matches_markdown_reader_prog_id("VSCode.md"));
        assert!(!matches_markdown_reader_prog_id("txtfile"));
    }
}
