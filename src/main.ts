import "katex/dist/katex.min.css";
import "./styles/fluent.css";
import "./styles/markdown.css";

import {
  getInitialFile,
  isTauriRuntime,
  onNativeFileDrop,
  onSingleInstanceOpenFile,
  openMarkdownFile,
  pickMarkdownFilePath,
  pickSaveMarkdownPath,
  renderMarkdownPreview,
  renderMarkdownSource,
  saveMarkdownFile,
  wireWindowControls,
  type RenderedDocument,
} from "./ts/bridge";
import { EditorController, type ViewMode } from "./ts/editor";
import { hydrateDocument, renderMermaidDiagrams } from "./ts/hydrator";
import { SAMPLE_FILE_NAME, SAMPLE_MARKDOWN } from "./ts/sample";
import { SettingsController } from "./ts/settings";
import { ThemeController } from "./ts/theme";

const MARKDOWN_EXT_RE = /\.(md|markdown|mdown|mkd|mkdn|mdx|txt)$/i;

const titlebarEl = document.getElementById("titlebar") as HTMLElement;
const docFilenameEl = document.getElementById("doc-filename") as HTMLElement;
const dirtyDotEl = document.getElementById("dirty-dot") as HTMLElement;
const docMetaEl = document.getElementById("doc-meta") as HTMLElement;
const docPathEl = document.getElementById("doc-path") as HTMLElement;
const viewportEl = document.getElementById("viewport") as HTMLElement;
const welcomeScreenEl = document.getElementById("welcome-screen") as HTMLElement;
const documentShellEl = document.getElementById("document-shell") as HTMLElement;
const workspaceGridEl = document.getElementById("workspace-grid") as HTMLElement;
const editorPaneEl = document.getElementById("editor-pane") as HTMLElement;
const previewPaneEl = document.getElementById("preview-pane") as HTMLElement;
const editorTextareaEl = document.getElementById("markdown-editor") as HTMLTextAreaElement;
const editorCursorStatusEl = document.getElementById("editor-cursor-status") as HTMLElement;
const markdownBodyEl = document.getElementById("markdown-body") as HTMLElement;
const dropOverlayEl = document.getElementById("drop-overlay") as HTMLElement;
const toastEl = document.getElementById("toast") as HTMLElement;

const modeSwitcherEl = document.getElementById("mode-switcher") as HTMLElement;
const modeButtons = document.querySelectorAll<HTMLButtonElement>(".seg-text-btn[data-view-mode]");

const openBtn = document.getElementById("btn-open") as HTMLButtonElement;
const welcomeOpenBtn = document.getElementById("btn-welcome-open") as HTMLButtonElement;
const welcomeNewBtn = document.getElementById("btn-welcome-new") as HTMLButtonElement;
const welcomeSampleBtn = document.getElementById("btn-welcome-sample") as HTMLButtonElement;
const saveBtn = document.getElementById("btn-save") as HTMLButtonElement;
const saveAsBtn = document.getElementById("btn-save-as") as HTMLButtonElement;
const homeBtn = document.getElementById("btn-home") as HTMLButtonElement;

const winMinBtn = document.getElementById("win-min") as HTMLButtonElement;
const winMaxBtn = document.getElementById("win-max") as HTMLButtonElement;
const winCloseBtn = document.getElementById("win-close") as HTMLButtonElement;
const iconMaximize = document.getElementById("icon-maximize") as unknown as SVGElement;
const iconRestore = document.getElementById("icon-restore") as unknown as SVGElement;

const themeButtons = document.querySelectorAll<HTMLButtonElement>(".theme-btn");

let toastTimer: number | null = null;
let liveRenderSeq = 0;

function showToast(message: string, isError = false): void {
  toastEl.textContent = message;
  toastEl.classList.toggle("toast-error", isError);
  toastEl.classList.remove("hidden");

  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    toastEl.classList.add("hidden");
    toastTimer = null;
  }, 4200);
}

const themeController = new ThemeController(themeButtons, (effectiveTheme) => {
  void renderMermaidDiagrams(markdownBodyEl, effectiveTheme);
});

const settingsController = new SettingsController(
  {
    openBtn: document.getElementById("btn-settings") as HTMLButtonElement,
    backdrop: document.getElementById("settings-backdrop") as HTMLElement,
    drawer: document.getElementById("settings-drawer") as HTMLElement,
    closeBtn: document.getElementById("btn-settings-close") as HTMLButtonElement,
    doneBtn: document.getElementById("btn-settings-done") as HTMLButtonElement,
    resetBtn: document.getElementById("btn-settings-reset") as HTMLButtonElement,
    oledToggle: document.getElementById("setting-oled-dark") as HTMLInputElement,
    readingSelect: document.getElementById("setting-reading-font") as HTMLSelectElement,
    readingCustomRow: document.getElementById("reading-font-custom-row") as HTMLElement,
    readingCustomInput: document.getElementById("setting-reading-font-custom") as HTMLInputElement,
    readingPreview: document.getElementById("reading-font-preview") as HTMLElement,
    fontSizeRange: document.getElementById("setting-font-size") as HTMLInputElement,
    fontSizeValue: document.getElementById("setting-font-size-value") as HTMLElement,
    monoSelect: document.getElementById("setting-mono-font") as HTMLSelectElement,
    monoCustomRow: document.getElementById("mono-font-custom-row") as HTMLElement,
    monoCustomInput: document.getElementById("setting-mono-font-custom") as HTMLInputElement,
    monoPreview: document.getElementById("mono-font-preview") as HTMLElement,
  },
  () => {
    void renderMermaidDiagrams(markdownBodyEl, themeController.effectiveTheme);
  }
);

const editorController = new EditorController(
  {
    modeSwitcher: modeSwitcherEl,
    modeButtons,
    documentShell: documentShellEl,
    workspaceGrid: workspaceGridEl,
    editorPane: editorPaneEl,
    previewPane: previewPaneEl,
    textarea: editorTextareaEl,
    cursorStatus: editorCursorStatusEl,
    dirtyDot: dirtyDotEl,
    saveBtn,
  },
  {
    onLiveContentChange: (content) => {
      void updateLivePreview(content);
    },
    onModeChanged: () => {
      // Keep titlebar scrolled divider state synced
      titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
    },
    onDirtyStateChanged: (isDirty) => {
      const baseName = editorController.isOpen
        ? editorController.activeFileName
        : "Markdown Reader";
      document.title = editorController.isOpen
        ? `${isDirty ? "• " : ""}${baseName} — Markdown Reader`
        : "Markdown Reader";
    },
  }
);

function updateWordMeta(wordCount: number, readingTimeMinutes: number): void {
  if (wordCount > 0) {
    const mins = Math.max(1, readingTimeMinutes);
    docMetaEl.textContent = `${wordCount.toLocaleString()} words · ${mins} min read`;
    docMetaEl.classList.remove("hidden");
  } else {
    docMetaEl.classList.add("hidden");
  }
}

async function hydrateRenderedHtml(html: string): Promise<void> {
  markdownBodyEl.innerHTML = html;
  await hydrateDocument(markdownBodyEl, themeController.effectiveTheme, {
    onOpenLocalMarkdown: (fullPath) => {
      if (confirmDiscardUnsaved()) {
        void loadFileFromPath(fullPath);
      }
    },
    onError: (msg) => showToast(msg, true),
  });
}

async function updateLivePreview(source: string): Promise<void> {
  liveRenderSeq += 1;
  const seq = liveRenderSeq;

  try {
    const rendered = await renderMarkdownSource(source);
    if (seq !== liveRenderSeq) return;
    updateWordMeta(rendered.wordCount, rendered.readingTimeMinutes);
    await hydrateRenderedHtml(rendered.html);
  } catch (err) {
    showToast(`Preview render failed: ${String(err)}`, true);
  }
}

async function displayDocument(
  doc: RenderedDocument,
  initialMode: ViewMode = "read"
): Promise<void> {
  docFilenameEl.textContent = doc.fileName;
  updateWordMeta(doc.wordCount, doc.readingTimeMinutes);

  const pathLabel =
    doc.filePath ??
    (doc.fileName === SAMPLE_FILE_NAME
      ? "Built-in Sample Document"
      : "Unsaved Document");
  docPathEl.textContent = pathLabel;
  docPathEl.title = pathLabel;

  welcomeScreenEl.classList.add("hidden");
  documentShellEl.classList.remove("hidden");

  editorController.loadDocument({
    filePath: doc.filePath,
    fileName: doc.fileName,
    rawMarkdown: doc.rawMarkdown,
    initialMode,
  });

  viewportEl.scrollTop = 0;
  await hydrateRenderedHtml(doc.html);
}

function confirmDiscardUnsaved(): boolean {
  if (!editorController.isDirty) {
    return true;
  }
  return window.confirm(
    `You have unsaved changes in "${editorController.activeFileName}". Discard changes and continue?`
  );
}

function showWelcomeScreen(): void {
  if (!confirmDiscardUnsaved()) {
    return;
  }
  editorController.closeDocument();
  documentShellEl.classList.add("hidden");
  welcomeScreenEl.classList.remove("hidden");
  docFilenameEl.textContent = "Markdown Reader";
  docMetaEl.classList.add("hidden");
  document.title = "Markdown Reader";
  viewportEl.scrollTop = 0;
}

async function createNewDocument(): Promise<void> {
  if (!confirmDiscardUnsaved()) {
    return;
  }
  const starter = "# Untitled\n\n";
  const doc = await renderMarkdownPreview(starter, "Untitled.md");
  await displayDocument(doc, "split");
}

async function loadFileFromPath(filePath: string): Promise<void> {
  try {
    const doc = await openMarkdownFile(filePath);
    await displayDocument(doc, "read");
  } catch (err) {
    showToast(String(err), true);
  }
}

async function loadSampleDocument(): Promise<void> {
  try {
    const doc = await renderMarkdownPreview(SAMPLE_MARKDOWN, SAMPLE_FILE_NAME);
    await displayDocument(doc, "read");
  } catch (err) {
    showToast(`Could not load sample document: ${String(err)}`, true);
  }
}

async function saveCurrentDocument(forceSaveAs = false): Promise<void> {
  if (!editorController.isOpen) {
    return;
  }

  const content = editorController.content;

  if (!isTauriRuntime()) {
    // Browser preview fallback: download the edited Markdown file
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = editorController.activeFileName || "Untitled.md";
    a.click();
    URL.revokeObjectURL(url);
    editorController.markSaved(
      editorController.activeFilePath ?? editorController.activeFileName,
      editorController.activeFileName
    );
    showToast(`Downloaded ${editorController.activeFileName}`);
    return;
  }

  let targetPath = forceSaveAs ? null : editorController.activeFilePath;
  if (!targetPath) {
    try {
      targetPath = await pickSaveMarkdownPath(editorController.activeFileName);
      if (!targetPath) {
        return;
      }
    } catch (err) {
      showToast(`Could not open Save dialog: ${String(err)}`, true);
      return;
    }
  }

  try {
    const saved = await saveMarkdownFile(targetPath, content);
    editorController.markSaved(saved.filePath, saved.fileName);
    docFilenameEl.textContent = saved.fileName;
    docPathEl.textContent = saved.filePath;
    docPathEl.title = saved.filePath;
    showToast(`Saved ${saved.fileName}`);
  } catch (err) {
    showToast(String(err), true);
  }
}

async function triggerOpenFileDialog(): Promise<void> {
  if (!confirmDiscardUnsaved()) {
    return;
  }

  if (isTauriRuntime()) {
    try {
      const selectedPath = await pickMarkdownFilePath();
      if (selectedPath) {
        await loadFileFromPath(selectedPath);
      }
    } catch (err) {
      showToast(`Could not open file dialog: ${String(err)}`, true);
    }
    return;
  }

  // Browser preview fallback using a hidden file input
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".md,.markdown,.mdown,.mkd,.mkdn,.mdx,.txt";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    const doc = await renderMarkdownPreview(text, file.name);
    await displayDocument(doc, "read");
  };
  input.click();
}

function wireBrowserFallbackDragDrop(): void {
  let dragDepth = 0;

  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth += 1;
    dropOverlayEl.classList.remove("hidden");
  });

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });

  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropOverlayEl.classList.add("hidden");
    }
  });

  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlayEl.classList.add("hidden");

    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (!MARKDOWN_EXT_RE.test(file.name)) {
      showToast(`Unsupported file type: ${file.name}`, true);
      return;
    }
    if (!confirmDiscardUnsaved()) return;
    const text = await file.text();
    const doc = await renderMarkdownPreview(text, file.name);
    await displayDocument(doc, "read");
  });
}

async function bootstrap(): Promise<void> {
  viewportEl.addEventListener("scroll", () => {
    titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
  });

  openBtn.addEventListener("click", () => {
    void triggerOpenFileDialog();
  });

  welcomeOpenBtn.addEventListener("click", () => {
    void triggerOpenFileDialog();
  });

  welcomeNewBtn.addEventListener("click", () => {
    void createNewDocument();
  });

  welcomeSampleBtn.addEventListener("click", () => {
    void loadSampleDocument();
  });

  saveBtn.addEventListener("click", () => {
    void saveCurrentDocument(false);
  });

  saveAsBtn.addEventListener("click", () => {
    void saveCurrentDocument(true);
  });

  homeBtn.addEventListener("click", () => {
    showWelcomeScreen();
  });

  // Global keyboard shortcuts
  window.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;

    if (event.key === "Escape" && settingsController.isOpen) {
      event.preventDefault();
      settingsController.close();
      return;
    }

    if (!mod) return;

    const key = event.key.toLowerCase();
    if (key === "o") {
      event.preventDefault();
      void triggerOpenFileDialog();
    } else if (key === "n") {
      event.preventDefault();
      void createNewDocument();
    } else if (key === "s") {
      event.preventDefault();
      void saveCurrentDocument(event.shiftKey);
    } else if (key === "e" && editorController.isOpen) {
      event.preventDefault();
      editorController.toggleReadEdit();
    } else if (key === "1" && editorController.isOpen) {
      event.preventDefault();
      editorController.setMode("read");
    } else if (key === "2" && editorController.isOpen) {
      event.preventDefault();
      editorController.setMode("split");
    } else if (key === "3" && editorController.isOpen) {
      event.preventDefault();
      editorController.setMode("edit");
    } else if (key === ",") {
      event.preventDefault();
      settingsController.toggle();
    }
  });

  await wireWindowControls(
    winMinBtn,
    winMaxBtn,
    winCloseBtn,
    iconMaximize,
    iconRestore
  );

  await themeController.init();

  if (isTauriRuntime()) {
    await onNativeFileDrop({
      onEnter: () => dropOverlayEl.classList.remove("hidden"),
      onLeave: () => dropOverlayEl.classList.add("hidden"),
      onDrop: (paths) => {
        const mdPath = paths.find((p) => MARKDOWN_EXT_RE.test(p)) ?? paths[0];
        if (!mdPath) return;
        if (!MARKDOWN_EXT_RE.test(mdPath)) {
          showToast("Please drop a Markdown file (.md, .markdown, .mdown, .mkd).", true);
          return;
        }
        if (!confirmDiscardUnsaved()) return;
        void loadFileFromPath(mdPath);
      },
    });

    await onSingleInstanceOpenFile((filePath) => {
      if (confirmDiscardUnsaved()) {
        void loadFileFromPath(filePath);
      }
    });

    const initialFile = await getInitialFile();
    if (initialFile) {
      await loadFileFromPath(initialFile);
    }
  } else {
    wireBrowserFallbackDragDrop();
  }
}

void bootstrap();
