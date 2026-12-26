import "katex/dist/katex.min.css";
import "./styles/fluent.css";
import "./styles/markdown.css";

import {
  createNewWindow,
  focusWindow,
  getCurrentWindowLabel,
  getInitialFile,
  getPlatformInfo,
  isTauriRuntime,
  listOpenWindows,
  onNativeFileDrop,
  onSingleInstanceOpenFile,
  onWindowsChanged,
  openMarkdownFile,
  pickMarkdownFilePaths,
  pickSaveMarkdownPath,
  renderMarkdownPreview,
  renderMarkdownSource,
  saveMarkdownFile,
  updateWindowSummary,
  wireWindowCloseGuard,
  wireWindowControls,
  type OpenWindowInfo,
  type RenderedDocument,
} from "./ts/bridge";
import { UnsavedChangesDialog } from "./ts/confirmDialog";
import { EditorController, type ViewMode } from "./ts/editor";
import { hydrateDocument, renderMermaidDiagrams } from "./ts/hydrator";
import { SAMPLE_FILE_NAME, SAMPLE_MARKDOWN } from "./ts/sample";
import { SettingsController } from "./ts/settings";
import { SmoothScrollController } from "./ts/smoothScroll";
import { TabBarController, type DocumentTab } from "./ts/tabs";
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
const titlebarWelcomeActionsEl = document.getElementById("titlebar-welcome-actions") as HTMLElement;
const titlebarNewTabBtn = document.getElementById("btn-titlebar-new-tab") as HTMLButtonElement;
const titlebarNewWinBtn = document.getElementById("btn-titlebar-new-window") as HTMLButtonElement;
const windowSwitcherWrapEl = document.getElementById("window-switcher-wrap") as HTMLElement;
const windowSwitcherBtn = document.getElementById("btn-window-switcher") as HTMLButtonElement;
const windowSwitcherCountEl = document.getElementById("window-switcher-count") as HTMLElement;
const windowSwitcherMenuEl = document.getElementById("window-switcher-menu") as HTMLElement;
const welcomeOpenBtn = document.getElementById("btn-welcome-open") as HTMLButtonElement;
const welcomeNewBtn = document.getElementById("btn-welcome-new") as HTMLButtonElement;
const welcomeSampleBtn = document.getElementById("btn-welcome-sample") as HTMLButtonElement;
const saveBtn = document.getElementById("btn-save") as HTMLButtonElement;
const saveAsBtn = document.getElementById("btn-save-as") as HTMLButtonElement;
const popOutBtn = document.getElementById("btn-open-new-window") as HTMLButtonElement;
const closeTabBtn = document.getElementById("btn-home") as HTMLButtonElement;

const winMinBtn = document.getElementById("win-min") as HTMLButtonElement;
const winMaxBtn = document.getElementById("win-max") as HTMLButtonElement;
const winCloseBtn = document.getElementById("win-close") as HTMLButtonElement;
const iconMaximize = document.getElementById("icon-maximize") as unknown as SVGElement;
const iconRestore = document.getElementById("icon-restore") as unknown as SVGElement;

const themeButtons = document.querySelectorAll<HTMLButtonElement>(".theme-btn");

let toastTimer: number | null = null;
let liveRenderSeq = 0;
let untitledCounter = 1;
let openWindowsList: OpenWindowInfo[] = [];

const smoothScroll = new SmoothScrollController([
  viewportEl,
  previewPaneEl,
  editorTextareaEl,
]);

const unsavedDialog = new UnsavedChangesDialog({
  backdrop: document.getElementById("confirm-backdrop") as HTMLElement,
  titleEl: document.getElementById("confirm-title") as HTMLElement,
  messageEl: document.getElementById("confirm-message") as HTMLElement,
  saveBtn: document.getElementById("btn-confirm-save") as HTMLButtonElement,
  discardBtn: document.getElementById("btn-confirm-discard") as HTMLButtonElement,
  cancelBtn: document.getElementById("btn-confirm-cancel") as HTMLButtonElement,
});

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

const settingsController = new SettingsController(
  {
    openBtn: document.getElementById("btn-settings") as HTMLButtonElement,
    backdrop: document.getElementById("settings-backdrop") as HTMLElement,
    drawer: document.getElementById("settings-drawer") as HTMLElement,
    closeBtn: document.getElementById("btn-settings-close") as HTMLButtonElement,
    doneBtn: document.getElementById("btn-settings-done") as HTMLButtonElement,
    resetBtn: document.getElementById("btn-settings-reset") as HTMLButtonElement,
    oledToggle: document.getElementById("setting-oled-dark") as HTMLInputElement,
    accentModeButtons: document.querySelectorAll<HTMLButtonElement>("[data-accent-mode]"),
    systemAccentChip: document.getElementById("system-accent-chip") as HTMLElement,
    systemAccentLabel: document.getElementById("system-accent-label") as HTMLElement,
    accentCustomPanel: document.getElementById("accent-custom-panel") as HTMLElement,
    accentSwatchesContainer: document.getElementById("accent-swatches") as HTMLElement,
    accentColorPicker: document.getElementById("setting-accent-picker") as HTMLInputElement,
    accentHexInput: document.getElementById("setting-accent-hex") as HTMLInputElement,
    widthPresetButtons: document.querySelectorAll<HTMLButtonElement>("[data-width-preset]"),
    widthRange: document.getElementById("setting-reader-width") as HTMLInputElement,
    widthValue: document.getElementById("setting-reader-width-value") as HTMLElement,
    smoothScrollToggle: document.getElementById("setting-smooth-scroll") as HTMLInputElement,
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
    assocStatusBadge: document.getElementById("assoc-status-badge") as HTMLElement,
    assocDetailText: document.getElementById("assoc-detail-text") as HTMLElement,
    assocRegisterBtn: document.getElementById("btn-assoc-register") as HTMLButtonElement,
    assocOpenDefaultsBtn: document.getElementById("btn-assoc-defaults") as HTMLButtonElement,
  },
  (settings) => {
    smoothScroll.setEnabled(settings.smoothScrolling);
    void renderMermaidDiagrams(markdownBodyEl, themeController.effectiveTheme);
  },
  (msg, isError) => showToast(msg, Boolean(isError))
);

smoothScroll.setEnabled(settingsController.current.smoothScrolling);

const themeController = new ThemeController(themeButtons, (effectiveTheme) => {
  settingsController.setEffectiveTheme(effectiveTheme);
  void renderMermaidDiagrams(markdownBodyEl, effectiveTheme);
});

const tabBar = new TabBarController(
  {
    bar: document.getElementById("tabbar") as HTMLElement,
    list: document.getElementById("tab-list") as HTMLElement,
    newTabBtn: document.getElementById("btn-new-tab") as HTMLButtonElement,
    newWindowBtn: document.getElementById("btn-tabbar-new-window") as HTMLButtonElement,
  },
  {
    onSelectTab: (tab) => {
      void switchToTab(tab);
    },
    onRequestCloseTab: (tab) => {
      void closeTab(tab);
    },
    onNewTab: () => {
      void createNewDocumentTab();
    },
    onNewWindow: () => {
      void openFreshWindow();
    },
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
      const active = tabBar.activeTab;
      if (active) {
        active.rawMarkdown = content;
        tabBar.render();
      }
      void updateLivePreview(content);
    },
    onModeChanged: (mode) => {
      const active = tabBar.activeTab;
      if (active) {
        active.viewMode = mode;
      }
      titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
    },
    onDirtyStateChanged: (isDirty) => {
      const active = tabBar.activeTab;
      if (active) {
        active.rawMarkdown = editorController.content;
        tabBar.render();
      }
      const baseName = active ? active.fileName : "Markdown Reader";
      document.title = active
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

function snapshotActiveTab(): void {
  const active = tabBar.activeTab;
  if (!active) return;

  active.rawMarkdown = editorController.content;
  active.viewMode = editorController.mode;
  active.editorScrollTop = editorTextareaEl.scrollTop;
  active.previewScrollTop =
    active.viewMode === "split" ? previewPaneEl.scrollTop : viewportEl.scrollTop;
}

async function hydrateRenderedHtml(
  html: string,
  baseId: string | null
): Promise<void> {
  markdownBodyEl.innerHTML = html;
  await hydrateDocument(markdownBodyEl, themeController.effectiveTheme, {
    baseId,
    onOpenLocalMarkdown: (fullPath) => {
      void loadFilesFromPaths([fullPath]);
    },
    onError: (msg) => showToast(msg, true),
  });
}

async function updateLivePreview(source: string): Promise<void> {
  const active = tabBar.activeTab;
  const targetTabId = active?.id ?? null;
  const baseId = active?.baseId ?? null;

  liveRenderSeq += 1;
  const seq = liveRenderSeq;

  try {
    const rendered = await renderMarkdownSource(source, baseId);
    if (seq !== liveRenderSeq) return;
    if (tabBar.activeTab?.id !== targetTabId) return;

    if (active) {
      active.html = rendered.html;
      active.wordCount = rendered.wordCount;
      active.readingTimeMinutes = rendered.readingTimeMinutes;
      if (rendered.title) {
        active.title = rendered.title;
      }
    }

    updateWordMeta(rendered.wordCount, rendered.readingTimeMinutes);
    await hydrateRenderedHtml(rendered.html, baseId);
  } catch (err) {
    showToast(`Preview render failed: ${String(err)}`, true);
  }
}

function closeWindowSwitcherMenu(): void {
  windowSwitcherMenuEl.classList.add("hidden");
  windowSwitcherBtn.setAttribute("aria-expanded", "false");
}

function renderWindowSwitcher(windows: OpenWindowInfo[]): void {
  openWindowsList = windows;
  const count = windows.length;
  const showSwitcher = count > 1;

  windowSwitcherWrapEl.classList.toggle("hidden", !showSwitcher);
  windowSwitcherCountEl.textContent = String(count);
  windowSwitcherBtn.title = `Switch open windows (${count} open)`;
  windowSwitcherBtn.setAttribute(
    "aria-label",
    `Switch open windows (${count} open)`
  );

  if (!showSwitcher) {
    closeWindowSwitcherMenu();
    windowSwitcherMenuEl.innerHTML = "";
    return;
  }

  const myLabel = getCurrentWindowLabel();
  windowSwitcherMenuEl.innerHTML = "";

  const header = document.createElement("div");
  header.className = "window-switcher-header";
  header.textContent = `Open Windows (${count})`;
  windowSwitcherMenuEl.appendChild(header);

  for (const win of windows) {
    const isCurrent = win.label === myLabel;
    const item = document.createElement("button");
    item.type = "button";
    item.className = `window-switcher-item${isCurrent ? " is-current" : ""}`;
    item.setAttribute("role", "menuitem");

    const main = document.createElement("span");
    main.className = "window-switcher-item-main";

    const dot = document.createElement("span");
    dot.className = `window-switcher-dot${isCurrent ? "" : " inactive"}`;
    dot.setAttribute("aria-hidden", "true");

    const title = document.createElement("span");
    title.className = "window-switcher-title";
    title.textContent = win.title || "Markdown Reader";

    main.appendChild(dot);
    main.appendChild(title);

    const meta = document.createElement("span");
    meta.className = "window-switcher-meta";
    if (isCurrent) {
      meta.textContent = "Current";
    } else if (win.tabCount > 0) {
      meta.textContent = win.tabCount === 1 ? "1 tab" : `${win.tabCount} tabs`;
    } else {
      meta.textContent = "Welcome";
    }

    item.appendChild(main);
    item.appendChild(meta);

    item.addEventListener("click", async () => {
      closeWindowSwitcherMenu();
      if (!isCurrent) {
        try {
          await focusWindow(win.label);
        } catch (err) {
          showToast(String(err), true);
        }
      }
    });

    windowSwitcherMenuEl.appendChild(item);
  }
}

function syncWindowSummary(): void {
  const active = tabBar.activeTab;
  const title = active ? active.fileName : "Markdown Reader";
  void updateWindowSummary(title, tabBar.count);
}

async function renderActiveTab(tab: DocumentTab): Promise<void> {
  tabBar.setActiveId(tab.id);
  titlebarWelcomeActionsEl.classList.add("hidden");
  docFilenameEl.textContent = tab.fileName;
  updateWordMeta(tab.wordCount, tab.readingTimeMinutes);

  const pathLabel =
    tab.filePath ??
    (tab.isSample ? "Built-in Sample Document" : "Unsaved Document");
  docPathEl.textContent = pathLabel;
  docPathEl.title = pathLabel;

  popOutBtn.title = tab.filePath
    ? `Open ${tab.fileName} in a new window`
    : "Open a new window";

  welcomeScreenEl.classList.add("hidden");
  documentShellEl.classList.remove("hidden");

  editorController.loadDocument({
    filePath: tab.filePath,
    fileName: tab.fileName,
    rawMarkdown: tab.rawMarkdown,
    savedMarkdown: tab.savedMarkdown,
    initialMode: tab.viewMode,
  });

  await hydrateRenderedHtml(tab.html, tab.baseId);

  // Cancel any in-flight wheel animation before restoring per-tab scroll positions
  smoothScroll.cancelAll();
  editorTextareaEl.scrollTop = tab.editorScrollTop;
  if (tab.viewMode === "split") {
    previewPaneEl.scrollTop = tab.previewScrollTop;
    viewportEl.scrollTop = 0;
  } else {
    viewportEl.scrollTop = tab.previewScrollTop;
  }

  syncWindowSummary();
}

async function switchToTab(target: DocumentTab): Promise<void> {
  snapshotActiveTab();
  await renderActiveTab(target);
}

function showWelcomeScreen(): void {
  smoothScroll.cancelAll();
  editorController.closeDocument();
  titlebarWelcomeActionsEl.classList.remove("hidden");
  documentShellEl.classList.add("hidden");
  welcomeScreenEl.classList.remove("hidden");
  docFilenameEl.textContent = "Markdown Reader";
  docMetaEl.classList.add("hidden");
  document.title = "Markdown Reader";
  viewportEl.scrollTop = 0;
  syncWindowSummary();
}

async function closeTab(tab: DocumentTab): Promise<void> {
  if (tab.id === tabBar.activeTab?.id) {
    snapshotActiveTab();
  }

  if (tabBar.isTabDirty(tab)) {
    const choice = await unsavedDialog.ask({
      title: "Save changes?",
      message: `Do you want to save changes to "${tab.fileName}" before closing?`,
      saveLabel: "Save",
      discardLabel: "Don't Save",
    });

    if (choice === "cancel") {
      return;
    }

    if (choice === "save") {
      const saved = await saveTab(tab, false);
      if (!saved) {
        return;
      }
    }
  }

  const nextActive = tabBar.removeTab(tab.id);
  if (nextActive) {
    await renderActiveTab(nextActive);
  } else {
    showWelcomeScreen();
  }
}

async function openRenderedDocumentInTab(
  doc: RenderedDocument,
  options: { initialMode?: ViewMode; isSample?: boolean } = {}
): Promise<void> {
  snapshotActiveTab();

  if (doc.filePath) {
    const existing = tabBar.findByFilePath(doc.filePath);
    if (existing) {
      await renderActiveTab(existing);
      return;
    }
  } else if (options.isSample) {
    const existingSample = tabBar.findSampleTab();
    if (existingSample) {
      await renderActiveTab(existingSample);
      return;
    }
  }

  const tab = tabBar.createTab({
    filePath: doc.filePath,
    fileName: doc.fileName,
    parentDir: doc.parentDir,
    baseId: doc.baseId,
    title: doc.title,
    rawMarkdown: doc.rawMarkdown,
    savedMarkdown: doc.rawMarkdown,
    html: doc.html,
    wordCount: doc.wordCount,
    readingTimeMinutes: doc.readingTimeMinutes,
    viewMode: options.initialMode ?? "read",
    previewScrollTop: 0,
    editorScrollTop: 0,
    isSample: Boolean(options.isSample),
  });

  await renderActiveTab(tab);
}

async function createNewDocumentTab(): Promise<void> {
  const name =
    untitledCounter === 1 ? "Untitled.md" : `Untitled-${untitledCounter}.md`;
  untitledCounter += 1;

  const starter = "# Untitled\n\n";
  const doc = await renderMarkdownPreview(starter, name);
  await openRenderedDocumentInTab(doc, { initialMode: "split", isSample: false });
}

async function loadFilesFromPaths(paths: string[]): Promise<void> {
  let openedAny = false;
  for (const filePath of paths) {
    const existing = tabBar.findByFilePath(filePath);
    if (existing) {
      await switchToTab(existing);
      openedAny = true;
      continue;
    }
    try {
      const doc = await openMarkdownFile(filePath);
      await openRenderedDocumentInTab(doc, { initialMode: "read" });
      openedAny = true;
    } catch (err) {
      showToast(String(err), true);
    }
  }
  if (!openedAny && paths.length > 0) {
    showToast("No readable Markdown files were opened.", true);
  }
}

async function loadSampleDocument(): Promise<void> {
  try {
    const doc = await renderMarkdownPreview(SAMPLE_MARKDOWN, SAMPLE_FILE_NAME);
    await openRenderedDocumentInTab(doc, { initialMode: "read", isSample: true });
  } catch (err) {
    showToast(`Could not load sample document: ${String(err)}`, true);
  }
}

async function openFreshWindow(filePath?: string): Promise<void> {
  try {
    await createNewWindow(filePath);
  } catch (err) {
    showToast(`Could not open new window: ${String(err)}`, true);
  }
}

async function saveTab(
  tab: DocumentTab,
  forceSaveAs = false
): Promise<boolean> {
  const isActive = tabBar.activeTab?.id === tab.id;
  if (isActive && editorController.isOpen) {
    tab.rawMarkdown = editorController.content;
  }

  const content = tab.rawMarkdown;

  if (!isTauriRuntime()) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = tab.fileName || "Untitled.md";
    a.click();
    URL.revokeObjectURL(url);

    tab.savedMarkdown = content;
    if (isActive && editorController.isOpen) {
      editorController.markSaved(tab.filePath ?? tab.fileName, tab.fileName);
    }
    tabBar.render();
    showToast(`Downloaded ${tab.fileName}`);
    return true;
  }

  let targetPath = forceSaveAs ? null : tab.filePath;
  if (!targetPath) {
    try {
      targetPath = await pickSaveMarkdownPath(tab.fileName);
      if (!targetPath) {
        return false;
      }
    } catch (err) {
      showToast(`Could not open Save dialog: ${String(err)}`, true);
      return false;
    }
  }

  try {
    const saved = await saveMarkdownFile(targetPath, content);
    tab.filePath = saved.filePath;
    tab.fileName = saved.fileName;
    tab.parentDir = saved.parentDir;
    tab.baseId = saved.baseId;
    tab.isSample = false;
    tab.rawMarkdown = content;
    tab.savedMarkdown = content;

    if (isActive && editorController.isOpen) {
      editorController.markSaved(saved.filePath, saved.fileName);
      docFilenameEl.textContent = saved.fileName;
      docPathEl.textContent = saved.filePath;
      docPathEl.title = saved.filePath;
    }
    tabBar.render();
    syncWindowSummary();
    showToast(`Saved ${saved.fileName}`);
    return true;
  } catch (err) {
    showToast(String(err), true);
    return false;
  }
}

async function saveCurrentDocument(forceSaveAs = false): Promise<boolean> {
  const active = tabBar.activeTab;
  if (!active || !editorController.isOpen) {
    return false;
  }
  return saveTab(active, forceSaveAs);
}

async function triggerOpenFileDialog(): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const selectedPaths = await pickMarkdownFilePaths();
      if (selectedPaths.length > 0) {
        await loadFilesFromPaths(selectedPaths);
      }
    } catch (err) {
      showToast(`Could not open file dialog: ${String(err)}`, true);
    }
    return;
  }

  // Browser preview fallback supporting multi-select
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = ".md,.markdown,.mdown,.mkd,.mkdn,.mdx,.txt";
  input.onchange = async () => {
    const files = Array.from(input.files ?? []);
    for (const file of files) {
      const text = await file.text();
      const doc = await renderMarkdownPreview(text, file.name);
      await openRenderedDocumentInTab(doc, { initialMode: "read" });
    }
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

    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;

    const mdFiles = files.filter((f) => MARKDOWN_EXT_RE.test(f.name));
    if (mdFiles.length === 0) {
      showToast(`Unsupported file type: ${files[0].name}`, true);
      return;
    }

    for (const file of mdFiles) {
      const text = await file.text();
      const doc = await renderMarkdownPreview(text, file.name);
      await openRenderedDocumentInTab(doc, { initialMode: "read" });
    }
  });
}

async function bootstrap(): Promise<void> {
  viewportEl.addEventListener("scroll", () => {
    titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
  });

  openBtn.addEventListener("click", () => {
    void triggerOpenFileDialog();
  });

  titlebarNewTabBtn.addEventListener("click", () => {
    void createNewDocumentTab();
  });

  titlebarNewWinBtn.addEventListener("click", () => {
    void openFreshWindow();
  });

  windowSwitcherBtn.addEventListener("click", async (event) => {
    event.stopPropagation();
    const isHidden = windowSwitcherMenuEl.classList.contains("hidden");
    if (isHidden) {
      const latest = await listOpenWindows();
      if (latest.length > 0) {
        renderWindowSwitcher(latest);
      }
      if (openWindowsList.length > 1) {
        windowSwitcherMenuEl.classList.remove("hidden");
        windowSwitcherBtn.setAttribute("aria-expanded", "true");
      }
    } else {
      closeWindowSwitcherMenu();
    }
  });

  document.addEventListener("click", (event) => {
    if (
      !windowSwitcherMenuEl.classList.contains("hidden") &&
      !windowSwitcherWrapEl.contains(event.target as Node)
    ) {
      closeWindowSwitcherMenu();
    }
  });

  welcomeOpenBtn.addEventListener("click", () => {
    void triggerOpenFileDialog();
  });

  welcomeNewBtn.addEventListener("click", () => {
    void createNewDocumentTab();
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

  popOutBtn.addEventListener("click", () => {
    const active = tabBar.activeTab;
    void openFreshWindow(active?.filePath ?? undefined);
  });

  closeTabBtn.addEventListener("click", () => {
    const active = tabBar.activeTab;
    if (active) {
      void closeTab(active);
    }
  });

  // Global keyboard shortcuts
  window.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;

    if (event.key === "Escape") {
      if (unsavedDialog.cancelIfOpen()) {
        event.preventDefault();
        return;
      }
      if (!windowSwitcherMenuEl.classList.contains("hidden")) {
        event.preventDefault();
        closeWindowSwitcherMenu();
        return;
      }
      if (settingsController.isOpen) {
        event.preventDefault();
        settingsController.close();
        return;
      }
    }

    if (unsavedDialog.isOpen) {
      return;
    }

    if (!mod) return;

    if (event.key === "Tab" && tabBar.count > 1) {
      event.preventDefault();
      snapshotActiveTab();
      const next = tabBar.cycleTab(event.shiftKey ? -1 : 1);
      if (next) {
        void renderActiveTab(next);
      }
      return;
    }

    const key = event.key.toLowerCase();
    if (key === "o") {
      event.preventDefault();
      void triggerOpenFileDialog();
    } else if (key === "n" && event.shiftKey) {
      event.preventDefault();
      void openFreshWindow();
    } else if (key === "n" || key === "t") {
      event.preventDefault();
      void createNewDocumentTab();
    } else if (key === "w" && tabBar.activeTab) {
      event.preventDefault();
      void closeTab(tabBar.activeTab);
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

  // Refresh live Windows system accent colour and window list whenever the window regains focus
  window.addEventListener("focus", () => {
    if (settingsController.current.accentMode === "system") {
      void settingsController.refreshSystemAccent();
    }
    if (isTauriRuntime()) {
      void listOpenWindows().then(renderWindowSwitcher);
    }
  });

  await wireWindowControls(
    winMinBtn,
    winMaxBtn,
    winCloseBtn,
    iconMaximize,
    iconRestore
  );

  await wireWindowCloseGuard({
    hasUnsaved: () => {
      snapshotActiveTab();
      return tabBar.hasAnyDirtyTabs();
    },
    onConfirmClose: async () => {
      snapshotActiveTab();
      const dirtyTabs = tabBar.allTabs.filter((t) => tabBar.isTabDirty(t));
      if (dirtyTabs.length === 0) {
        return true;
      }

      const isSingle = dirtyTabs.length === 1;
      const namesList = dirtyTabs.map((t) => `"${t.fileName}"`).join(", ");
      const choice = await unsavedDialog.ask({
        title: "Save changes?",
        message: isSingle
          ? `Do you want to save changes to "${dirtyTabs[0].fileName}" before closing this window?`
          : `You have ${dirtyTabs.length} unsaved documents (${namesList}). Save all changes before closing this window?`,
        saveLabel: isSingle ? "Save" : "Save All",
        discardLabel: "Don't Save",
      });

      if (choice === "cancel") {
        return false;
      }

      if (choice === "discard") {
        return true;
      }

      for (const tab of dirtyTabs) {
        if (!tab.filePath && tabBar.activeTab?.id !== tab.id) {
          await switchToTab(tab);
        }
        const saved = await saveTab(tab, false);
        if (!saved) {
          return false;
        }
      }
      return true;
    },
  });

  const platform = await getPlatformInfo();
  await themeController.init();
  settingsController.setEffectiveTheme(themeController.effectiveTheme);
  settingsController.setSystemAccent(platform.systemAccent);

  if (isTauriRuntime()) {
    await onWindowsChanged((windows) => {
      renderWindowSwitcher(windows);
    });
    renderWindowSwitcher(await listOpenWindows());

    await onNativeFileDrop({
      onEnter: () => dropOverlayEl.classList.remove("hidden"),
      onLeave: () => dropOverlayEl.classList.add("hidden"),
      onDrop: (paths) => {
        const mdPaths = paths.filter((p) => MARKDOWN_EXT_RE.test(p));
        if (mdPaths.length === 0) {
          showToast(
            "Please drop Markdown files (.md, .markdown, .mdown, .mkd).",
            true
          );
          return;
        }
        void loadFilesFromPaths(mdPaths);
      },
    });

    await onSingleInstanceOpenFile((filePath) => {
      void loadFilesFromPaths([filePath]);
    });

    const initialFile = await getInitialFile();
    if (initialFile) {
      await loadFilesFromPaths([initialFile]);
    }
  } else {
    wireBrowserFallbackDragDrop();
  }
}

void bootstrap();
