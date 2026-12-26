import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { SAMPLE_FALLBACK_HTML, SAMPLE_FILE_NAME } from "./sample";

export interface RenderedDocument {
  filePath: string | null;
  fileName: string;
  parentDir: string | null;
  title: string;
  html: string;
  wordCount: number;
  readingTimeMinutes: number;
}

export interface PlatformInfo {
  os: string;
  micaActive: boolean;
}

export type ThemeMode = "system" | "light" | "dark";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getPlatformInfo(): Promise<PlatformInfo> {
  if (!isTauriRuntime()) {
    return { os: "browser", micaActive: false };
  }
  return invoke<PlatformInfo>("get_platform_info");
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
    const isSample = fileName === SAMPLE_FILE_NAME;
    const html = isSample
      ? SAMPLE_FALLBACK_HTML
      : `<pre><code>${escapeHtml(source)}</code></pre>`;
    const words = source.trim().split(/\s+/).filter(Boolean).length;
    return {
      filePath: null,
      fileName,
      parentDir: null,
      title: isSample ? "Welcome to Markdown Reader" : fileName,
      html,
      wordCount: words,
      readingTimeMinutes: Math.max(1, Math.ceil(words / 220)),
    };
  }

  return invoke<RenderedDocument>("render_markdown_preview", {
    source,
    fileName,
  });
}

export async function resolveRelativeMarkdown(
  relativeHref: string
): Promise<string> {
  return invoke<string>("resolve_relative_markdown", { relativeHref });
}

export async function setNativeThemeMode(mode: ThemeMode): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>("set_theme_mode", { mode });
}

export async function pickMarkdownFilePath(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await openDialog({
    multiple: false,
    title: "Open Markdown File",
    filters: [
      {
        name: "Markdown",
        extensions: ["md", "markdown", "mdown", "mkd", "mkdn", "mdx", "txt"],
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
  return listen<string>("open-file", (event) => {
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
