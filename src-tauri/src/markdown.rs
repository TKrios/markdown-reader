use std::borrow::Cow;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

use ammonia::UrlRelative;
use comrak::nodes::{AstNode, NodeValue};
use comrak::{format_html, parse_document, Arena, Options};
use serde::Serialize;

const MARKDOWN_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mkd", "mkdn", "mdx"];
const ALLOWED_DOCUMENT_EXTENSIONS: &[&str] =
    &["md", "markdown", "mdown", "mkd", "mkdn", "mdx", "txt"];
const SAFE_IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "svg",
];

pub const MAX_MARKDOWN_FILE_BYTES: u64 = 25 * 1024 * 1024;
pub const MAX_LOCAL_IMAGE_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedDocument {
    pub file_path: Option<String>,
    pub file_name: String,
    pub parent_dir: Option<String>,
    pub base_id: Option<String>,
    pub title: String,
    pub html: String,
    pub raw_markdown: String,
    pub word_count: usize,
    pub reading_time_minutes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderOutput {
    pub html: String,
    pub title: Option<String>,
    pub word_count: usize,
    pub reading_time_minutes: usize,
}

/// Converts a filesystem path into a clean user-facing string, stripping Windows
/// verbatim prefixes (`\\?\C:\...` -> `C:\...`, `\\?\UNC\server\share` -> `\\server\share`)
/// returned by `Path::canonicalize()`.
pub fn format_display_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc}");
    }
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        return stripped.to_string();
    }
    raw.into_owned()
}

/// Reads a UTF-8 Markdown/text document with extension validation and an upper size limit
/// to protect against accidental reads of non-document files or memory exhaustion.
pub fn read_markdown_file_bounded(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("File not found: {}", path.display()));
    }
    if !is_allowed_document_path(path) {
        return Err(format!(
            "Unsupported file type (expected Markdown or text document): {}",
            path.display()
        ));
    }
    let metadata = std::fs::metadata(path)
        .map_err(|e| format!("Could not inspect file \"{}\": {e}", path.display()))?;
    if metadata.len() > MAX_MARKDOWN_FILE_BYTES {
        return Err(format!(
            "File exceeds maximum supported size of {} MB",
            MAX_MARKDOWN_FILE_BYTES / (1024 * 1024)
        ));
    }
    std::fs::read_to_string(path)
        .map_err(|e| format!("Could not read file \"{}\": {e}", path.display()))
}

/// Writes UTF-8 Markdown content to disk (restricted to Markdown/text extensions)
/// and returns the canonicalized path when available.
pub fn write_markdown_file(path: &Path, content: &str) -> Result<PathBuf, String> {
    if !is_allowed_document_path(path) {
        return Err(format!(
            "Refusing to save unsupported file extension: {}",
            path.display()
        ));
    }
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            return Err(format!(
                "Target directory does not exist: {}",
                parent.display()
            ));
        }
    }

    std::fs::write(path, content)
        .map_err(|e| format!("Could not save file \"{}\": {e}", path.display()))?;

    Ok(path.canonicalize().unwrap_or_else(|_| path.to_path_buf()))
}

/// Returns true if the given path has a recognized Markdown file extension.
pub fn is_markdown_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| MARKDOWN_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Returns true if the given path has a Markdown or plain-text extension allowed by the reader.
pub fn is_allowed_document_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ALLOWED_DOCUMENT_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Returns true if the given path has an allowlisted image extension served by `mdimg://`.
pub fn is_safe_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| SAFE_IMAGE_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Extracts the first readable Markdown/text CLI argument from argv.
pub fn resolve_cli_file_arg(args: &[String]) -> Option<PathBuf> {
    for arg in args.iter().skip(1) {
        if arg.starts_with('-') {
            continue;
        }
        let candidate = PathBuf::from(arg);
        if candidate.is_file() && is_allowed_document_path(&candidate) {
            return Some(candidate);
        }
    }
    None
}

/// Builds the custom `mdimg` protocol URL for a relative local image path scoped by `base_id`.
pub fn build_local_image_url(base_id: &str, relative_path: &str) -> String {
    let normalized = relative_path.replace('\\', "/");
    let trimmed = normalized.trim_start_matches("./").trim_start_matches('/');
    let encoded_segments: Vec<String> = trimmed
        .split('/')
        .filter(|segment| !segment.is_empty())
        .map(|segment| urlencoding::encode(segment).into_owned())
        .collect();
    let encoded_path = encoded_segments.join("/");

    #[cfg(target_os = "windows")]
    {
        format!("http://mdimg.localhost/{base_id}/{encoded_path}")
    }

    #[cfg(not(target_os = "windows"))]
    {
        format!("mdimg://localhost/{base_id}/{encoded_path}")
    }
}

/// Splits an incoming `mdimg` URI path (`/<base_id>/<relative_path>`) into `(base_id, relative_path)`.
pub fn split_mdimg_request_path(req_path: &str) -> Option<(&str, &str)> {
    let trimmed = req_path.trim_start_matches('/');
    let (base_id, rel) = trimmed.split_once('/')?;
    if base_id.is_empty() || rel.is_empty() {
        return None;
    }
    Some((base_id, rel))
}

/// Returns true if the URL is a relative local asset reference rather than a remote/data/anchor URL.
fn is_relative_local_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.starts_with("//")
        || trimmed.starts_with('/')
    {
        return false;
    }

    let lower = trimmed.to_ascii_lowercase();
    !(lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("data:")
        || lower.starts_with("mailto:")
        || lower.starts_with("mdimg:")
        || lower.starts_with("javascript:"))
}

/// Safely resolves a requested relative path inside `base_dir`, rejecting any path traversal.
pub fn resolve_sandboxed_path(base_dir: &Path, relative_request: &str) -> Result<PathBuf, String> {
    let decoded = urlencoding::decode(relative_request)
        .map_err(|_| "Invalid URL encoding in asset path".to_string())?;
    let trimmed = decoded.trim_start_matches('/');

    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Empty or invalid asset path".to_string());
    }

    let canonical_base = base_dir
        .canonicalize()
        .map_err(|e| format!("Failed to resolve document directory: {e}"))?;

    let candidate = canonical_base.join(trimmed);
    let canonical_target = candidate
        .canonicalize()
        .map_err(|e| format!("Asset not found: {e}"))?;

    if !canonical_target.starts_with(&canonical_base) {
        return Err("Access denied: path escapes document directory".to_string());
    }

    if !canonical_target.is_file() {
        return Err("Requested asset is not a file".to_string());
    }

    Ok(canonical_target)
}

fn collect_plain_text<'a>(node: &'a AstNode<'a>, out: &mut String) {
    match &node.data.borrow().value {
        NodeValue::Text(text) => {
            out.push_str(text);
        }
        NodeValue::Code(code) => {
            out.push_str(&code.literal);
        }
        NodeValue::SoftBreak | NodeValue::LineBreak => {
            out.push(' ');
        }
        NodeValue::CodeBlock(_) => {}
        _ => {
            for child in node.children() {
                collect_plain_text(child, out);
            }
            if !out.is_empty() && !out.ends_with(char::is_whitespace) {
                out.push(' ');
            }
        }
    }
}

fn is_allowed_markdown_class(token: &str) -> bool {
    matches!(
        token,
        "markdown-alert"
            | "markdown-alert-title"
            | "markdown-alert-note"
            | "markdown-alert-tip"
            | "markdown-alert-important"
            | "markdown-alert-warning"
            | "markdown-alert-caution"
            | "footnotes"
            | "footnote-ref"
            | "footnote-backref"
            | "contains-task-list"
            | "task-list-item"
            | "task-list-item-checkbox"
            | "math-inline"
            | "math-display"
            | "anchor"
    ) || token
        .strip_prefix("language-")
        .map(|lang| {
            !lang.is_empty()
                && lang.len() <= 40
                && lang
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'+' | b'#'))
        })
        .unwrap_or(false)
}

fn is_safe_srcset_value(value: &str) -> bool {
    let mut saw_candidate = false;
    for candidate in value.split(',') {
        let trimmed = candidate.trim();
        if trimmed.is_empty() {
            continue;
        }
        let url = trimmed.split_whitespace().next().unwrap_or_default();
        let lower = url.to_ascii_lowercase();
        let allowed = lower.starts_with("https://")
            || lower.starts_with("http://")
            || lower.starts_with("mdimg:");
        if !allowed {
            return false;
        }
        saw_candidate = true;
    }
    saw_candidate
}

fn build_comrak_options() -> Options<'static> {
    let mut options = Options::default();
    options.extension.strikethrough = true;
    options.extension.table = true;
    options.extension.autolink = true;
    options.extension.tasklist = true;
    options.extension.footnotes = true;
    options.extension.alerts = true;
    options.extension.math_dollars = true;
    options.extension.math_dollars_block = true;
    options.extension.math_code = true;
    options.extension.header_id_prefix = Some("user-content-".to_string());
    options.extension.front_matter_delimiter = Some("---".to_string());
    options.render.r#unsafe = true;
    options.render.sourcepos = true;
    options
}

fn build_ammonia_sanitizer() -> ammonia::Builder<'static> {
    let mut builder = ammonia::Builder::default();

    builder.url_relative(UrlRelative::PassThrough);

    let mut schemes: HashSet<&str> = HashSet::new();
    schemes.insert("http");
    schemes.insert("https");
    schemes.insert("mailto");
    schemes.insert("mdimg");
    builder.url_schemes(schemes);

    // Additional semantic/GFM tags common in modern Markdown & GitHub READMEs
    builder.add_tags([
        "input", "section", "details", "summary", "kbd", "mark", "picture", "source", "figure",
        "figcaption",
    ]);

    // Safe attributes required for GFM alerts, task lists, footnotes, and syntax highlighting.
    // `id` and `class` are further constrained by `attribute_filter` below to prevent DOM clobbering
    // and UI class spoofing from untrusted Markdown documents.
    builder.add_generic_attributes([
        "id",
        "class",
        "title",
        "align",
        "aria-hidden",
        "aria-label",
        "data-footnotes",
        "data-footnote-ref",
        "data-footnote-backref",
    ]);

    // Restrict math marker strictly to the elements Comrak emits for math spans/blocks
    for math_tag in ["span", "code", "div"] {
        builder.add_tag_attributes(math_tag, ["data-math-style"]);
    }

    for block_tag in [
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "p",
        "pre",
        "ul",
        "ol",
        "li",
        "blockquote",
        "table",
        "tr",
        "hr",
        "div",
    ] {
        builder.add_tag_attributes(block_tag, ["data-sourcepos"]);
    }

    builder.add_tag_attributes("input", ["type", "checked", "disabled"]);
    builder.add_tag_attributes("img", ["src", "alt", "title", "width", "height", "loading"]);
    builder.add_tag_attributes("source", ["srcset", "media", "type"]);
    builder.add_tag_attributes("details", ["open"]);
    builder.add_tag_attributes("ol", ["start"]);
    builder.add_tag_attributes("td", ["colspan", "rowspan", "align"]);
    builder.add_tag_attributes("th", ["colspan", "rowspan", "align"]);

    builder.attribute_filter(|element, attribute, value| match attribute {
        "id" => {
            let trimmed = value.trim();
            if trimmed.is_empty() {
                return None;
            }
            if trimmed.starts_with("user-content-")
                || trimmed.starts_with("fn-")
                || trimmed.starts_with("fnref-")
            {
                Some(Cow::Borrowed(trimmed))
            } else {
                Some(Cow::Owned(format!("user-content-{trimmed}")))
            }
        }
        "class" => {
            let allowed: Vec<&str> = value
                .split_whitespace()
                .filter(|token| is_allowed_markdown_class(token))
                .collect();
            if allowed.is_empty() {
                None
            } else {
                Some(Cow::Owned(allowed.join(" ")))
            }
        }
        "data-math-style" => {
            if value == "inline" || value == "display" {
                Some(Cow::Borrowed(value))
            } else {
                None
            }
        }
        "type" if element == "input" => {
            if value.eq_ignore_ascii_case("checkbox") {
                Some(Cow::Borrowed("checkbox"))
            } else {
                None
            }
        }
        "srcset" if element == "source" => {
            if is_safe_srcset_value(value) {
                Some(Cow::Borrowed(value))
            } else {
                None
            }
        }
        _ => Some(Cow::Borrowed(value)),
    });

    builder
}

thread_local! {
    static COMRAK_OPTIONS: Options<'static> = build_comrak_options();
    static AMMONIA_BUILDER: ammonia::Builder<'static> = build_ammonia_sanitizer();
}

fn sanitize_html(raw_html: &str) -> String {
    AMMONIA_BUILDER.with(|builder| builder.clean(raw_html).to_string())
}

/// Renders Markdown into sanitized HTML with GFM extensions, GitHub Alerts, KaTeX math markup,
/// and rewritten local relative image paths scoped by `base_id` when present.
pub fn render_markdown(source: &str, base_id: Option<&str>) -> RenderOutput {
    COMRAK_OPTIONS.with(|options| {
        let arena = Arena::new();
        let root = parse_document(&arena, source, options);

        let mut first_h1: Option<String> = None;

        for node in root.descendants() {
            let mut data = node.data.borrow_mut();
            match &mut data.value {
                NodeValue::Heading(heading) if heading.level == 1 && first_h1.is_none() => {
                    drop(data);
                    let mut text = String::new();
                    for child in node.children() {
                        collect_plain_text(child, &mut text);
                    }
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        first_h1 = Some(trimmed.to_string());
                    }
                }
                NodeValue::Image(link) if base_id.is_some() && is_relative_local_url(&link.url) => {
                    if let Some(id) = base_id {
                        link.url = build_local_image_url(id, &link.url);
                    }
                }
                _ => {}
            }
        }

        let mut raw_html = String::new();
        format_html(root, options, &mut raw_html).expect("formatting HTML to String cannot fail");

        let sanitized_html = sanitize_html(&raw_html);

        let mut plain_text = String::new();
        collect_plain_text(root, &mut plain_text);
        let word_count = plain_text.split_whitespace().count();
        let reading_time_minutes = if word_count == 0 {
            0
        } else {
            word_count.div_ceil(220)
        };

        RenderOutput {
            html: sanitized_html,
            title: first_h1,
            word_count,
            reading_time_minutes,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn renders_gfm_table_tasklist_and_strikethrough() {
        let md = r#"
# Project Spec

| Feature | Status |
| --- | --- |
| Tables | ~~Old~~ Done |

- [x] Finished item
- [ ] Pending item
"#;
        let out = render_markdown(md, None);
        assert_eq!(out.title.as_deref(), Some("Project Spec"));
        assert!(out.html.contains("<table"));
        assert!(out.html.contains("<del>Old</del>"));
        assert!(out.html.contains("type=\"checkbox\""));
        assert!(out.html.contains("checked"));
        assert!(out.word_count >= 10);
        assert_eq!(out.reading_time_minutes, 1);
    }

    #[test]
    fn renders_all_github_alerts() {
        let md = r#"
> [!NOTE]
> Helpful note.

> [!TIP]
> Useful tip.

> [!IMPORTANT]
> Key info.

> [!WARNING]
> Watch out.

> [!CAUTION]
> High risk.
"#;
        let out = render_markdown(md, None);
        assert!(out.html.contains("markdown-alert-note"));
        assert!(out.html.contains("markdown-alert-tip"));
        assert!(out.html.contains("markdown-alert-important"));
        assert!(out.html.contains("markdown-alert-warning"));
        assert!(out.html.contains("markdown-alert-caution"));
    }

    #[test]
    fn preserves_inline_and_display_math_and_mermaid() {
        let md = r#"
Inline equation: $E = mc^2$

$$
\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}
$$

```mermaid
flowchart LR
  A --> B
```
"#;
        let out = render_markdown(md, None);
        assert!(out.html.contains("data-math-style=\"inline\""));
        assert!(out.html.contains("data-math-style=\"display\""));
        assert!(out.html.contains("language-mermaid"));
    }

    #[test]
    fn strips_xss_vectors_while_keeping_safe_readme_html() {
        let md = r#"
<script>alert('xss')</script>

<img src="https://example.com/pic.png" onerror="alert(1)" alt="safe" />

[Click](javascript:alert(1)) and <a href="javascript:alert(2)">Raw</a>

<details open><summary>More info</summary>Safe content <kbd>Ctrl</kbd></details>
"#;
        let out = render_markdown(md, None);
        assert!(!out.html.contains("<script"));
        assert!(!out.html.contains("onerror"));
        assert!(!out.html.contains("javascript:"));
        assert!(out.html.contains("<details"));
        assert!(out.html.contains("<summary>More info</summary>"));
        assert!(out.html.contains("<kbd>Ctrl</kbd>"));
    }

    #[test]
    fn rewrites_relative_images_only_when_local_base_is_present() {
        let md = "![Diagram](<./assets/my diagram.png>)\n![Icon](./assets/icon.png)\n![Remote](https://example.com/a.png)";

        let local = render_markdown(md, Some("b7"));
        assert!(
            local.html.contains("mdimg.localhost/b7/assets/my%20diagram.png")
                || local.html.contains("mdimg://localhost/b7/assets/my%20diagram.png")
        );
        assert!(
            local.html.contains("mdimg.localhost/b7/assets/icon.png")
                || local.html.contains("mdimg://localhost/b7/assets/icon.png")
        );
        assert!(local.html.contains("https://example.com/a.png"));

        let remote_only = render_markdown(md, None);
        assert!(!remote_only.html.contains("mdimg"));
    }

    #[test]
    fn splits_mdimg_request_path_into_base_id_and_relative_path() {
        assert_eq!(
            split_mdimg_request_path("/b1/assets/pic.png"),
            Some(("b1", "assets/pic.png"))
        );
        assert_eq!(split_mdimg_request_path("/b1/"), None);
        assert_eq!(split_mdimg_request_path("/onlybase"), None);
        assert_eq!(split_mdimg_request_path("/"), None);
    }

    #[test]
    fn sandboxed_path_resolver_blocks_traversal() {
        let temp_root = std::env::temp_dir().join("md_reader_sandbox_test");
        let docs_dir = temp_root.join("docs");
        let assets_dir = docs_dir.join("assets");
        let _ = fs::remove_dir_all(&temp_root);
        fs::create_dir_all(&assets_dir).unwrap();

        let allowed_file = assets_dir.join("pic.png");
        let secret_file = temp_root.join("secret.txt");
        fs::write(&allowed_file, b"png").unwrap();
        fs::write(&secret_file, b"secret").unwrap();

        let ok = resolve_sandboxed_path(&docs_dir, "assets/pic.png");
        assert!(ok.is_ok());
        assert_eq!(ok.unwrap(), allowed_file.canonicalize().unwrap());

        let escaped = resolve_sandboxed_path(&docs_dir, "../secret.txt");
        assert!(escaped.is_err());

        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn detects_markdown_extensions_case_insensitively() {
        assert!(is_markdown_path(Path::new("README.MD")));
        assert!(is_markdown_path(Path::new("notes.markdown")));
        assert!(is_markdown_path(Path::new("doc.mkd")));
        assert!(!is_markdown_path(Path::new("image.png")));
        assert!(!is_markdown_path(Path::new("no_extension")));
    }

    #[test]
    fn extracts_cli_file_arg_skipping_flags() {
        let temp_file = std::env::temp_dir().join("md_reader_cli_test.md");
        fs::write(&temp_file, "# Hello").unwrap();

        let args = vec![
            "markdown-reader.exe".to_string(),
            "--flag".to_string(),
            temp_file.to_string_lossy().into_owned(),
        ];

        let resolved = resolve_cli_file_arg(&args);
        assert_eq!(resolved, Some(temp_file.clone()));

        let _ = fs::remove_file(&temp_file);
    }

    #[test]
    fn emits_and_preserves_sourcepos_attributes() {
        let md = "# Heading One\n\nA paragraph of text.\n\n```rs\nlet x = 1;\n```\n\n- Item one\n";
        let out = render_markdown(md, None);
        assert!(
            out.html.contains("<h1 ") && out.html.contains("data-sourcepos=\"1:1-1:13\""),
            "unexpected h1 output: {}",
            out.html
        );
        assert!(out.html.contains("data-sourcepos=\"3:1-3:20\""));
        assert!(out.html.contains("data-sourcepos=\"5:1-7:3\""));
        assert!(out.html.contains("data-sourcepos=\"9:1-9:10\""));
    }

    #[test]
    fn saves_and_reloads_markdown_file_cleanly() {
        let temp_file = std::env::temp_dir().join("md_reader_save_test.md");
        let content = "# Saved Title\n\nEdited **content**.\n";

        let saved_path = write_markdown_file(&temp_file, content).expect("save should succeed");
        let reloaded = fs::read_to_string(&saved_path).expect("reload should succeed");
        assert_eq!(reloaded, content);

        let rendered = render_markdown(&reloaded, Some("b1"));
        assert_eq!(rendered.title.as_deref(), Some("Saved Title"));
        assert!(rendered.html.contains("<strong>content</strong>"));

        let missing_dir = std::env::temp_dir()
            .join("md_reader_nonexistent_dir_xyz")
            .join("file.md");
        assert!(write_markdown_file(&missing_dir, content).is_err());

        let _ = fs::remove_file(&temp_file);
    }

    #[test]
    fn strips_windows_verbatim_path_prefixes_for_display() {
        assert_eq!(
            format_display_path(Path::new(r"\\?\C:\Users\Anthony\Desktop\test file.md")),
            r"C:\Users\Anthony\Desktop\test file.md"
        );
        assert_eq!(
            format_display_path(Path::new(r"\\?\UNC\server\share\docs\readme.md")),
            r"\\server\share\docs\readme.md"
        );
        assert_eq!(
            format_display_path(Path::new(r"C:\Users\Anthony\Desktop\test file.md")),
            r"C:\Users\Anthony\Desktop\test file.md"
        );
    }

    #[test]
    fn prevents_dom_clobbering_ui_class_spoofing_and_unsafe_srcset() {
        let md = r#"
<div id="btn-save" class="confirm-backdrop toast markdown-alert markdown-alert-note" data-math-style="evil">Spoof</div>
<p data-math-style="display">Not math</p>
<input type="text" value="nope" />
<picture><source srcset="javascript:alert(1) 1x" /><source srcset="https://example.com/ok.webp 1x" /></picture>
"#;
        let out = render_markdown(md, None);
        // Raw app ID is isolated under user-content- prefix
        assert!(out.html.contains("id=\"user-content-btn-save\""));
        assert!(!out.html.contains("id=\"btn-save\""));
        // App UI classes are stripped while legitimate markdown-alert classes remain
        assert!(!out.html.contains("confirm-backdrop"));
        assert!(!out.html.contains("toast"));
        assert!(out.html.contains("markdown-alert-note"));
        // Invalid data-math-style values or disallowed tags are stripped
        assert!(!out.html.contains("data-math-style"));
        // Non-checkbox inputs are stripped of type="text"
        assert!(!out.html.contains("type=\"text\""));
        // Unsafe srcset is stripped while https srcset is kept
        assert!(!out.html.contains("javascript:"));
        assert!(out.html.contains("https://example.com/ok.webp"));
    }

    #[test]
    fn validates_allowed_documents_and_safe_image_extensions() {
        assert!(is_allowed_document_path(Path::new("notes.md")));
        assert!(is_allowed_document_path(Path::new("readme.TXT")));
        assert!(!is_allowed_document_path(Path::new("payload.bat")));
        assert!(!is_allowed_document_path(Path::new(".env")));

        assert!(is_safe_image_path(Path::new("diagram.PNG")));
        assert!(is_safe_image_path(Path::new("vector.svg")));
        assert!(!is_safe_image_path(Path::new("secrets.json")));
        assert!(!is_safe_image_path(Path::new(".env")));
    }
}
