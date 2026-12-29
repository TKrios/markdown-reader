import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  SAMPLE_FALLBACK_HTML,
  SAMPLE_FILE_NAME,
  SAMPLE_MARKDOWN,
} from "./sample";
import {
  fallbackAddCustomWord,
  fallbackCheckText,
  fallbackGetCustomWords,
  fallbackGetInfo,
  fallbackIgnoreWord,
  fallbackRemoveCustomWord,
  fallbackSuggest,
  type SpellCheckResult,
  type SpellErrorAction,
  type SpellErrorItem,
  type SpellLanguageInfo,
  type SpellcheckInfo,
} from "./spellcheckFallback";

export type {
  SpellCheckResult,
  SpellErrorAction,
  SpellErrorItem,
  SpellLanguageInfo,
  SpellcheckInfo,
};

export interface RenderedDocument {
  filePath: string | null;
  fileName: string;
  parentDir: string | null;
  baseId: string | null;
  title: string;
  html: string;
  rawMarkdown: string;
  wordCount: number;
  readingTimeMinutes: number;
}

export interface LiveRenderOutput {
  html: string;
  title: string | null;
  wordCount: number;
  readingTimeMinutes: number;
}

export interface SavedFileInfo {
  filePath: string;
  fileName: string;
  parentDir: string | null;
  baseId: string | null;
}

export interface PlatformInfo {
  os: string;
  micaActive: boolean;
  effectiveTheme: "light" | "dark";
  systemAccent: string | null;
  isFocused: boolean;
  appVersion: string;
}

export interface ThemeApplyResult {
  micaActive: boolean;
  effectiveTheme: "light" | "dark";
}

export interface ThemeModeChangedPayload {
  mode: ThemeMode;
  effectiveTheme: "light" | "dark";
  micaActive: boolean;
}

export interface FileAssociationStatus {
  supported: boolean;
  isRegistered: boolean;
  isDefaultForMd: boolean;
  currentMdProgId: string | null;
  extensions: string[];
}

export type ThemeMode = "system" | "light" | "dark";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getPlatformInfo(): Promise<PlatformInfo> {
  if (!isTauriRuntime()) {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    return {
      os: "browser",
      micaActive: false,
      effectiveTheme: prefersDark ? "dark" : "light",
      systemAccent: null,
      isFocused: document.hasFocus(),
      appVersion: __APP_VERSION__,
    };
  }
  return invoke<PlatformInfo>("get_platform_info");
}

export async function getSystemAccentColor(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("get_system_accent_color");
}

export async function getFileAssociationStatus(): Promise<FileAssociationStatus> {
  if (!isTauriRuntime()) {
    return {
      supported: false,
      isRegistered: false,
      isDefaultForMd: false,
      currentMdProgId: null,
      extensions: [".md", ".markdown", ".mdown", ".mkd"],
    };
  }
  return invoke<FileAssociationStatus>("get_file_association_status");
}

export async function registerFileAssociations(): Promise<FileAssociationStatus> {
  return invoke<FileAssociationStatus>("register_file_associations");
}

export async function openDefaultAppsSettings(): Promise<void> {
  await invoke("open_default_apps_settings");
}

export interface OpenWindowInfo {
  label: string;
  title: string;
  tabCount: number;
}

export interface DetachedTabPayload {
  filePath: string | null;
  fileName: string;
  parentDir: string | null;
  baseId: string | null;
  title: string;
  rawMarkdown: string;
  savedMarkdown: string;
  viewMode: "read" | "split" | "edit";
  previewScrollTop: number;
  editorScrollTop: number;
  isSample: boolean;
}

export function getCurrentWindowLabel(): string {
  if (!isTauriRuntime()) {
    return "main";
  }
  return getCurrentWindow().label;
}

export async function closeCurrentWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.close();
    return;
  }
  await getCurrentWindow().close();
}

export async function createNewWindow(initialFile?: string): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(window.location.href, "_blank");
    return;
  }
  await invoke("create_new_window", { initialFile: initialFile ?? null });
}

export async function detachTabToWindow(
  tab: DetachedTabPayload,
  clientX: number,
  clientY: number,
  tabOffsetX: number
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string>("detach_tab_to_window", {
    tab,
    clientX,
    clientY,
    tabOffsetX,
  });
}

export async function takeDetachedTab(): Promise<DetachedTabPayload | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<DetachedTabPayload | null>("take_detached_tab");
}

export async function moveTabToWindow(
  targetLabel: string,
  tab: DetachedTabPayload
): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("move_tab_to_window", { targetLabel, tab });
}

export interface MovedTabPayload extends DetachedTabPayload {
  dropClientX?: number | null;
  dropClientY?: number | null;
}

export interface TabDragTargetInfo {
  label: string;
  title: string;
}

export interface TabDragHoverPayload {
  sourceLabel: string;
  fileName: string;
  isDirty: boolean;
  clientX: number;
  clientY: number;
}

export interface TabDropOutcome {
  action: "moved" | "detached" | "none";
  targetLabel: string | null;
}

export async function updateTabDragHover(
  fileName: string,
  isDirty: boolean
): Promise<TabDragTargetInfo | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<TabDragTargetInfo | null>("update_tab_drag_hover", {
    fileName,
    isDirty,
  });
}

export async function cancelTabDrag(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("cancel_tab_drag");
}

export async function dropTabAtCursor(
  tab: DetachedTabPayload,
  canDetachToNewWindow: boolean,
  tabOffsetX: number
): Promise<TabDropOutcome> {
  if (!isTauriRuntime()) {
    return { action: "none", targetLabel: null };
  }
  return invoke<TabDropOutcome>("drop_tab_at_cursor", {
    tab,
    canDetachToNewWindow,
    tabOffsetX,
  });
}

export async function onTabDragHover(
  handler: (payload: TabDragHoverPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const appWindow = getCurrentWindow();
  return appWindow.listen<TabDragHoverPayload>("tab-drag-hover", (event) => {
    if (event.payload && typeof event.payload.fileName === "string") {
      handler(event.payload);
    }
  });
}

export async function onTabDragLeave(
  handler: () => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const appWindow = getCurrentWindow();
  return appWindow.listen("tab-drag-leave", () => {
    handler();
  });
}

export async function onReceiveMovedTab(
  handler: (tab: MovedTabPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const appWindow = getCurrentWindow();
  return appWindow.listen<MovedTabPayload>("receive-moved-tab", (event) => {
    if (event.payload && typeof event.payload.rawMarkdown === "string") {
      handler(event.payload);
    }
  });
}

export async function listOpenWindows(): Promise<OpenWindowInfo[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<OpenWindowInfo[]>("list_open_windows");
}

export async function updateWindowSummary(
  title: string,
  tabCount: number
): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("update_window_summary", { title, tabCount });
}

export async function focusWindow(label: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("focus_window", { label });
}

export async function closeWindow(label: string): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("close_window", { label });
}

export async function onWindowsChanged(
  handler: (windows: OpenWindowInfo[]) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return listen<OpenWindowInfo[]>("windows-changed", (event) => {
    if (Array.isArray(event.payload)) {
      handler(event.payload);
    }
  });
}

export async function getInitialFile(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("get_initial_file");
}

export async function openMarkdownFile(path: string): Promise<RenderedDocument> {
  return invoke<RenderedDocument>("open_markdown_file", { path });
}

export async function renderMarkdownPreview(
  source: string,
  fileName: string
): Promise<RenderedDocument> {
  if (!isTauriRuntime()) {
    const live = renderBrowserFallback(source, fileName === SAMPLE_FILE_NAME);
    return {
      filePath: null,
      fileName,
      parentDir: null,
      baseId: null,
      title: live.title ?? fileName,
      html: live.html,
      rawMarkdown: source,
      wordCount: live.wordCount,
      readingTimeMinutes: live.readingTimeMinutes,
    };
  }

  return invoke<RenderedDocument>("render_markdown_preview", {
    source,
    fileName,
  });
}

export async function renderMarkdownSource(
  source: string,
  baseId: string | null
): Promise<LiveRenderOutput> {
  if (!isTauriRuntime()) {
    return renderBrowserFallback(source, source === SAMPLE_MARKDOWN);
  }
  return invoke<LiveRenderOutput>("render_markdown_source", { source, baseId });
}

export async function saveMarkdownFile(
  path: string,
  content: string
): Promise<SavedFileInfo> {
  return invoke<SavedFileInfo>("save_markdown_file", { path, content });
}

export async function resolveRelativeMarkdown(
  relativeHref: string,
  baseId: string | null
): Promise<string> {
  return invoke<string>("resolve_relative_markdown", { relativeHref, baseId });
}

export async function setNativeThemeMode(
  mode: ThemeMode,
  broadcast = true
): Promise<ThemeApplyResult | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<ThemeApplyResult>("set_theme_mode", { mode, broadcast });
}

export async function onThemeModeChanged(
  handler: (payload: ThemeModeChangedPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return listen<ThemeModeChangedPayload>("theme-mode-changed", (event) => {
    const p = event.payload;
    if (
      p &&
      (p.mode === "system" || p.mode === "light" || p.mode === "dark") &&
      (p.effectiveTheme === "light" || p.effectiveTheme === "dark")
    ) {
      handler(p);
    }
  });
}

export async function setWindowZoom(scaleFactor: number): Promise<void> {
  const clamped = Math.max(0.5, Math.min(2.0, scaleFactor));
  if (!isTauriRuntime()) {
    (document.documentElement.style as unknown as { zoom?: string }).zoom =
      clamped === 1 ? "" : `${Math.round(clamped * 100)}%`;
    return;
  }
  await invoke("set_window_zoom", { scaleFactor: clamped });
}

export async function broadcastSettingsChanged(
  settingsJson: string
): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await invoke("broadcast_settings_changed", { settingsJson });
}

export async function onSettingsChanged(
  handler: (settingsJson: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return listen<string>("settings-changed", (event) => {
    if (typeof event.payload === "string" && event.payload.length > 0) {
      handler(event.payload);
    }
  });
}

export async function onWindowFocusChanged(
  handler: (focused: boolean) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    const onFocus = () => handler(true);
    const onBlur = () => handler(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }
  const appWindow = getCurrentWindow();
  return appWindow.listen<boolean>("window-focus-changed", (event) => {
    if (typeof event.payload === "boolean") {
      handler(event.payload);
    }
  });
}

export async function onNativeThemeChanged(
  handler: (theme: "light" | "dark") => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const appWindow = getCurrentWindow();
  return appWindow.onThemeChanged(({ payload }) => {
    handler(payload === "dark" ? "dark" : "light");
  });
}

export async function pickMarkdownFilePaths(): Promise<string[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const selected = await openDialog({
    multiple: true,
    title: "Open Markdown Files",
    filters: [
      {
        name: "Markdown",
        extensions: ["md", "markdown", "mdown", "mkd", "mkdn", "mdx", "txt"],
      },
    ],
  });
  if (Array.isArray(selected)) {
    return selected.filter((item): item is string => typeof item === "string");
  }
  return typeof selected === "string" ? [selected] : [];
}

export async function pickSaveMarkdownPath(
  defaultFileName = "Untitled.md"
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await saveDialog({
    title: "Save Markdown File",
    defaultPath: defaultFileName,
    filters: [
      {
        name: "Markdown",
        extensions: ["md", "markdown", "mdown", "mkd"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await openUrl(url);
}

export async function onSingleInstanceOpenFile(
  handler: (filePath: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const appWindow = getCurrentWindow();
  return appWindow.listen<string>("open-file", (event) => {
    if (typeof event.payload === "string" && event.payload.length > 0) {
      handler(event.payload);
    }
  });
}

export async function onNativeFileDrop(callbacks: {
  onEnter: () => void;
  onLeave: () => void;
  onDrop: (paths: string[]) => void;
}): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const webview = getCurrentWebview();
  return webview.onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === "enter" || payload.type === "over") {
      callbacks.onEnter();
    } else if (payload.type === "leave") {
      callbacks.onLeave();
    } else if (payload.type === "drop") {
      callbacks.onLeave();
      callbacks.onDrop(payload.paths);
    }
  });
}

export async function wireWindowControls(
  minBtn: HTMLButtonElement,
  maxBtn: HTMLButtonElement,
  closeBtn: HTMLButtonElement,
  iconMax: SVGElement,
  iconRestore: SVGElement
): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }

  const appWindow = getCurrentWindow();

  const syncMaxIcon = async () => {
    try {
      const maximized = await appWindow.isMaximized();
      iconMax.classList.toggle("hidden", maximized);
      iconRestore.classList.toggle("hidden", !maximized);
      maxBtn.title = maximized ? "Restore" : "Maximize";
      maxBtn.setAttribute("aria-label", maximized ? "Restore" : "Maximize");
    } catch {
      // Ignore if window state cannot be queried
    }
  };

  minBtn.addEventListener("click", () => {
    void appWindow.minimize();
  });

  maxBtn.addEventListener("click", async () => {
    await appWindow.toggleMaximize();
    await syncMaxIcon();
  });

  closeBtn.addEventListener("click", () => {
    void appWindow.close();
  });

  await syncMaxIcon();
  await appWindow.onResized(() => {
    void syncMaxIcon();
  });
}

/**
 * Intercepts all OS window-close attempts (titlebar close button, Alt+F4, taskbar close).
 * When `hasUnsaved()` is true, cancels the default close synchronously and invokes `onConfirmClose()`.
 * If `onConfirmClose()` resolves to `true`, closes the window cleanly bypassing the guard.
 */
export async function wireWindowCloseGuard(options: {
  hasUnsaved: () => boolean;
  onConfirmClose: () => Promise<boolean>;
}): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    window.addEventListener("beforeunload", (event) => {
      if (options.hasUnsaved()) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
    return null;
  }

  const appWindow = getCurrentWindow();
  let confirming = false;

  return appWindow.onCloseRequested(async (event) => {
    if (!options.hasUnsaved()) {
      return;
    }

    if (confirming) {
      event.preventDefault();
      return;
    }

    confirming = true;
    try {
      const shouldClose = await options.onConfirmClose();
      if (!shouldClose) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    } finally {
      confirming = false;
    }
  });
}

export async function getSpellcheckInfo(): Promise<SpellcheckInfo> {
  if (!isTauriRuntime()) {
    return fallbackGetInfo();
  }
  return invoke<SpellcheckInfo>("spellcheck_get_info");
}

export async function checkSpelling(
  text: string,
  language: string,
  ignoreMarkdown: boolean
): Promise<SpellCheckResult> {
  if (!isTauriRuntime()) {
    return fallbackCheckText(text, language, ignoreMarkdown);
  }
  return invoke<SpellCheckResult>("spellcheck_check_text", {
    text,
    language,
    ignoreMarkdown,
  });
}

export async function getSpellingSuggestions(
  word: string,
  language: string
): Promise<string[]> {
  if (!isTauriRuntime()) {
    return fallbackSuggest(word, language);
  }
  return invoke<string[]>("spellcheck_suggest", { word, language });
}

export async function getCustomDictionaryWords(): Promise<string[]> {
  if (!isTauriRuntime()) {
    return fallbackGetCustomWords();
  }
  return invoke<string[]>("spellcheck_get_custom_words");
}

export async function addCustomDictionaryWord(word: string): Promise<string[]> {
  if (!isTauriRuntime()) {
    return fallbackAddCustomWord(word);
  }
  return invoke<string[]>("spellcheck_add_custom_word", { word });
}

export async function removeCustomDictionaryWord(word: string): Promise<string[]> {
  if (!isTauriRuntime()) {
    return fallbackRemoveCustomWord(word);
  }
  return invoke<string[]>("spellcheck_remove_custom_word", { word });
}

export async function ignoreSpellingWord(word: string): Promise<string[]> {
  if (!isTauriRuntime()) {
    return fallbackIgnoreWord(word);
  }
  return invoke<string[]>("spellcheck_ignore_word", { word });
}

export async function readClipboardText(): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      const nativeText = await invoke<string | null>("read_clipboard_text");
      if (typeof nativeText === "string") {
        return nativeText;
      }
    } catch {
      // Fall back to WebView clipboard API if native read fails.
    }
  }
  if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return null;
    }
  }
  return null;
}

export async function onSpellcheckDictionaryChanged(
  handler: (words: string[]) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return listen<string[]>("spellcheck-dictionary-changed", (event) => {
    if (Array.isArray(event.payload)) {
      handler(event.payload);
    }
  });
}

export async function onSpellcheckIgnoredChanged(
  handler: (words: string[]) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return listen<string[]>("spellcheck-ignored-changed", (event) => {
    if (Array.isArray(event.payload)) {
      handler(event.payload);
    }
  });
}

/**
 * Lightweight browser-only Markdown renderer used ONLY when previewing the UI
 * outside Tauri. Inside the desktop app, Rust's `comrak` + `ammonia` handles all rendering.
 */
function renderBrowserFallback(
  source: string,
  useSampleHtml: boolean
): LiveRenderOutput {
  const words = source.trim().split(/\s+/).filter(Boolean).length;
  const readingTimeMinutes = words === 0 ? 0 : Math.ceil(words / 220);

  if (useSampleHtml) {
    return {
      html: SAMPLE_FALLBACK_HTML,
      title: "Welcome to Markdown Reader",
      wordCount: words,
      readingTimeMinutes,
    };
  }

  let title: string | null = null;
  const lines = source.split(/\r?\n/);
  const parts: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeStartLine = 1;
  let codeLines: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNum = i + 1;
    if (line.startsWith("```")) {
      if (!inCode) {
        inCode = true;
        codeLang = line.slice(3).trim();
        codeStartLine = lineNum;
        codeLines = [];
      } else {
        const cls = codeLang ? ` class="language-${escapeHtml(codeLang)}"` : "";
        parts.push(
          `<pre data-sourcepos="${codeStartLine}:1-${lineNum}:3"><code${cls}>${escapeHtml(codeLines.join("\n"))}</code></pre>`
        );
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (level === 1 && !title) title = text;
      parts.push(
        `<h${level} data-sourcepos="${lineNum}:1-${lineNum}:${line.length}">${formatInline(text)}</h${level}>`
      );
    } else if (/^---+$/.test(line.trim())) {
      parts.push(`<hr data-sourcepos="${lineNum}:1-${lineNum}:${line.length}" />`);
    } else if (line.trim().length > 0) {
      parts.push(
        `<p data-sourcepos="${lineNum}:1-${lineNum}:${line.length}">${formatInline(line)}</p>`
      );
    }
  }

  return {
    html: parts.join("\n"),
    title,
    wordCount: words,
    readingTimeMinutes,
  };
}

function formatInline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
