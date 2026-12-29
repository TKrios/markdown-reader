import "./styles/fluent.css";
import "./styles/markdown.css";

import {
  addCustomDictionaryWord,
  cancelTabDrag,
  closeCurrentWindow,
  closeWindow,
  createNewWindow,
  detachTabToWindow,
  dropTabAtCursor,
  focusWindow,
  getCurrentWindowLabel,
  getCustomDictionaryWords,
  getInitialFile,
  getPlatformInfo,
  getSpellcheckInfo,
  getSpellingSuggestions,
  ignoreSpellingWord,
  isTauriRuntime,
  listOpenWindows,
  moveTabToWindow,
  onNativeFileDrop,
  onReceiveMovedTab,
  onSettingsChanged,
  onSingleInstanceOpenFile,
  onSpellcheckDictionaryChanged,
  onSpellcheckIgnoredChanged,
  onTabDragHover,
  onTabDragLeave,
  onWindowFocusChanged,
  onWindowsChanged,
  openMarkdownFile,
  pickMarkdownFilePaths,
  pickSaveMarkdownPath,
  readClipboardText,
  renderMarkdownPreview,
  renderMarkdownSource,
  saveMarkdownFile,
  takeDetachedTab,
  updateTabDragHover,
  updateWindowSummary,
  wireWindowCloseGuard,
  wireWindowControls,
  type DetachedTabPayload,
  type MovedTabPayload,
  type OpenWindowInfo,
  type RenderedDocument,
} from "./ts/bridge";
import { UnsavedChangesDialog } from "./ts/confirmDialog";
import { copyTextToClipboard, wireMiddleClickClose } from "./ts/domUtils";
import { EditorController, type ViewMode } from "./ts/editor";
import { hydrateDocument, renderMermaidDiagrams } from "./ts/hydrator";
import {
  clearRecentFiles,
  extractParentDir,
  getRecentFiles,
  recordRecentFile,
  removeRecentFile,
} from "./ts/recentFiles";
import { SAMPLE_FILE_NAME, SAMPLE_MARKDOWN } from "./ts/sample";
import {
  SplitScrollSyncController,
  type DocumentScrollPosition,
} from "./ts/scrollSync";
import { SettingsController } from "./ts/settings";
import { SmoothScrollController } from "./ts/smoothScroll";
import { SpellcheckController } from "./ts/spellcheck";
import {
  TabBarController,
  type DocumentTab,
  type TabContextMenuCoords,
  type TabDetachCoords,
} from "./ts/tabs";
import { ThemeController } from "./ts/theme";

const MARKDOWN_EXT_RE = /\.(md|markdown|mdown|mkd|mkdn|mdx|txt)$/i;

const appShellEl = document.getElementById("app") as HTMLElement;
const titlebarEl = document.getElementById("titlebar") as HTMLElement;
const titlebarLeftEl = document.getElementById("titlebar-left") as HTMLElement;
const docHeaderBarEl = document.getElementById("doc-header-bar") as HTMLElement;
const docFilenameEl = document.getElementById("doc-filename") as HTMLElement;
const dirtyDotEl = document.getElementById("dirty-dot") as HTMLElement;
const docMetaEl = document.getElementById("doc-meta") as HTMLElement;
const docPathEl = document.getElementById("doc-path") as HTMLElement;
const copyPathBtn = document.getElementById("btn-copy-path") as HTMLButtonElement;
const copyPathIconEl = copyPathBtn.querySelector(".icon-copy") as SVGElement;
const copiedPathIconEl = copyPathBtn.querySelector(".icon-copied") as SVGElement;
const viewportEl = document.getElementById("viewport") as HTMLElement;
const welcomeScreenEl = document.getElementById("welcome-screen") as HTMLElement;
const documentShellEl = document.getElementById("document-shell") as HTMLElement;
const workspaceGridEl = document.getElementById("workspace-grid") as HTMLElement;
const editorPaneEl = document.getElementById("editor-pane") as HTMLElement;
const splitResizerEl = document.getElementById("split-resizer") as HTMLElement;
const previewPaneEl = document.getElementById("preview-pane") as HTMLElement;
const editorTextareaEl = document.getElementById("markdown-editor") as HTMLTextAreaElement;
const editorCursorStatusEl = document.getElementById("editor-cursor-status") as HTMLElement;
const markdownBodyEl = document.getElementById("markdown-body") as HTMLElement;
const settingsBodyEl = document.getElementById("settings-body") as HTMLElement;
const tabContextMenuEl = document.getElementById("tab-context-menu") as HTMLElement;
const tabDropIndicatorEl = document.getElementById("tab-drop-indicator") as HTMLElement;
const dropOverlayEl = document.getElementById("drop-overlay") as HTMLElement;
const tabDropOverlayEl = document.getElementById("tab-drop-overlay") as HTMLElement;
const tabDropTitleEl = document.getElementById("tab-drop-title") as HTMLElement;
const toastEl = document.getElementById("toast") as HTMLElement;

const modeSwitcherEl = document.getElementById("mode-switcher") as HTMLElement;
const modeButtons = document.querySelectorAll<HTMLButtonElement>(".seg-text-btn[data-view-mode]");

const openSplitBtnEl = document.getElementById("open-split-btn") as HTMLElement;
const openBtn = document.getElementById("btn-open") as HTMLButtonElement;
const openMenuBtn = document.getElementById("btn-open-menu") as HTMLButtonElement;
const recentFilesMenuEl = document.getElementById("recent-files-menu") as HTMLElement;
const titlebarTabActionsEl = document.getElementById("titlebar-tab-actions") as HTMLElement;
const titlebarNewTabBtn = document.getElementById("btn-titlebar-new-tab") as HTMLButtonElement;
const titlebarWindowSlotEl = document.getElementById("titlebar-window-slot") as HTMLElement;
const tabbarRightControlsEl = document.getElementById("tabbar-right-controls") as HTMLElement;
const titlebarNewWinBtn = document.getElementById("btn-titlebar-new-window") as HTMLButtonElement;
const windowSwitcherWrapEl = document.getElementById("window-switcher-wrap") as HTMLElement;
const windowSplitBtnEl = document.getElementById("window-split-btn") as HTMLElement;
const windowSwitcherBtn = document.getElementById("btn-window-switcher") as HTMLButtonElement;
const windowSwitcherCountEl = document.getElementById("window-switcher-count") as HTMLElement;
const windowSwitcherMenuEl = document.getElementById("window-switcher-menu") as HTMLElement;
const welcomeOpenBtn = document.getElementById("btn-welcome-open") as HTMLButtonElement;
const welcomeNewBtn = document.getElementById("btn-welcome-new") as HTMLButtonElement;
const welcomeSampleBtn = document.getElementById("btn-welcome-sample") as HTMLButtonElement;
const splitWidthBtn = document.getElementById("btn-split-width") as HTMLButtonElement;
const splitWidthBtnLabelEl = document.getElementById("split-width-btn-label") as HTMLElement;
const splitWidthPopoverEl = document.getElementById("split-width-popover") as HTMLElement;
const syncScrollBtn = document.getElementById("btn-sync-scroll") as HTMLButtonElement;
const saveSplitBtnEl = document.getElementById("save-split-btn") as HTMLElement;
const saveBtn = document.getElementById("btn-save") as HTMLButtonElement;
const saveMenuBtn = document.getElementById("btn-save-menu") as HTMLButtonElement;
const saveSplitMenuEl = document.getElementById("save-split-menu") as HTMLElement;
const saveMenuSaveBtn = document.getElementById("btn-save-menu-save") as HTMLButtonElement;
const saveAsBtn = document.getElementById("btn-save-as") as HTMLButtonElement;
const docCloseBtn = document.getElementById("btn-doc-close") as HTMLButtonElement;

const winMinBtn = document.getElementById("win-min") as HTMLButtonElement;
const winMaxBtn = document.getElementById("win-max") as HTMLButtonElement;
const winCloseBtn = document.getElementById("win-close") as HTMLButtonElement;
const iconMaximize = document.getElementById("icon-maximize") as unknown as SVGElement;
const iconRestore = document.getElementById("icon-restore") as unknown as SVGElement;

const themeButtons = document.querySelectorAll<HTMLButtonElement>(".theme-btn");

let toastTimer: number | null = null;
let copyPathResetTimer: number | null = null;
let liveRenderSeq = 0;
let editorContextMenuSeq = 0;
let untitledCounter = 1;
let openWindowsList: OpenWindowInfo[] = [];
let pendingModeScrollPos: DocumentScrollPosition | null = null;
let pendingPreviewScrollRestore: {
  tabId: string;
  container: HTMLElement;
  pos: DocumentScrollPosition;
} | null = null;

const smoothScroll = new SmoothScrollController([
  viewportEl,
  previewPaneEl,
  editorTextareaEl,
  settingsBodyEl,
]);

const scrollSync = new SplitScrollSyncController({
  editor: editorTextareaEl,
  preview: previewPaneEl,
  markdownBody: markdownBodyEl,
  smoothScroll,
});

const spellcheck = new SpellcheckController(
  {
    textarea: editorTextareaEl,
    backdrop: document.getElementById("editor-spell-backdrop") as HTMLElement,
    highlights: document.getElementById("editor-spell-highlights") as HTMLElement,
    statusBtn: document.getElementById("btn-spellcheck-status") as HTMLButtonElement,
  },
  {
    onCursorChanged: () => editorController.refreshCursorStatus(),
    onNotify: (msg, isError) => showToast(msg, Boolean(isError)),
    onCancelSmoothScroll: () => smoothScroll.cancel(editorTextareaEl),
  }
);

function syncTabBarChrome(visible: boolean): void {
  titlebarTabActionsEl.classList.toggle("hidden", visible);
  appShellEl.classList.toggle("has-tabbar", visible);

  const targetSlot = visible ? tabbarRightControlsEl : titlebarWindowSlotEl;
  if (windowSwitcherWrapEl.parentElement !== targetSlot) {
    closeWindowSwitcherMenu();
    targetSlot.appendChild(windowSwitcherWrapEl);
  }
}

function updateSyncScrollButtonUi(enabled: boolean): void {
  syncScrollBtn.setAttribute("aria-pressed", String(enabled));
  syncScrollBtn.title = enabled
    ? "Synchronized scrolling is ON (click to disable)"
    : "Synchronized scrolling is OFF (click to enable)";
}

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

let lastMermaidSettingsSig = "";

function getMermaidSettingsSig(): string {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const accent = computed.getPropertyValue("--accent").trim();
  const font = computed.getPropertyValue("--font-reading").trim();
  const isOled = root.classList.contains("oled-dark") ? "1" : "0";
  return `${isOled}|${accent}|${font}`;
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
    uiScalePresetButtons: document.querySelectorAll<HTMLButtonElement>("[data-ui-scale-preset]"),
    uiScaleRange: document.getElementById("setting-ui-scale") as HTMLInputElement,
    uiScaleValue: document.getElementById("setting-ui-scale-value") as HTMLElement,
    widthPresetButtons: document.querySelectorAll<HTMLButtonElement>("[data-width-preset]"),
    widthRange: document.getElementById("setting-reader-width") as HTMLInputElement,
    widthValue: document.getElementById("setting-reader-width-value") as HTMLElement,
    splitWidthPresetButtons: document.querySelectorAll<HTMLButtonElement>("[data-split-width-preset]"),
    splitWidthRanges: [
      document.getElementById("setting-split-width") as HTMLInputElement,
      document.getElementById("split-width-popover-range") as HTMLInputElement,
    ],
    splitWidthValues: [
      document.getElementById("setting-split-width-value") as HTMLElement,
      document.getElementById("split-width-popover-value") as HTMLElement,
      splitWidthBtnLabelEl,
    ],
    smoothScrollToggle: document.getElementById("setting-smooth-scroll") as HTMLInputElement,
    splitSyncScrollToggle: document.getElementById("setting-split-sync-scroll") as HTMLInputElement,
    alwaysShowTabBarToggle: document.getElementById("setting-always-show-tabbar") as HTMLInputElement,
    welcomeSampleToggle: document.getElementById("setting-welcome-sample") as HTMLInputElement,
    openNewDocumentOnStartupToggles: [
      document.getElementById("setting-open-new-doc-startup") as HTMLInputElement,
      document.getElementById("welcome-open-new-doc-startup") as HTMLInputElement,
    ],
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
    spellcheckEnabledToggle: document.getElementById("setting-spellcheck-enabled") as HTMLInputElement,
    spellcheckOptionsPanel: document.getElementById("spellcheck-options-panel") as HTMLElement,
    spellcheckLanguageSelect: document.getElementById("setting-spellcheck-language") as HTMLSelectElement,
    spellcheckLanguageNote: document.getElementById("spellcheck-language-note") as HTMLElement,
    spellcheckIgnoreMarkdownToggle: document.getElementById("setting-spellcheck-ignore-markdown") as HTMLInputElement,
    spellcheckDictInput: document.getElementById("setting-spellcheck-dict-input") as HTMLInputElement,
    spellcheckDictAddBtn: document.getElementById("btn-spellcheck-dict-add") as HTMLButtonElement,
    spellcheckDictCount: document.getElementById("spellcheck-dict-count") as HTMLElement,
    spellcheckDictList: document.getElementById("spellcheck-dict-list") as HTMLElement,
    assocStatusBadge: document.getElementById("assoc-status-badge") as HTMLElement,
    assocDetailText: document.getElementById("assoc-detail-text") as HTMLElement,
    assocRegisterBtn: document.getElementById("btn-assoc-register") as HTMLButtonElement,
    assocOpenDefaultsBtn: document.getElementById("btn-assoc-defaults") as HTMLButtonElement,
    appVersionLabel: document.getElementById("settings-app-version") as HTMLElement,
    githubLink: document.getElementById("settings-github-link") as HTMLAnchorElement,
    resetSettingButtons: document.querySelectorAll<HTMLButtonElement>("[data-reset-setting]"),
  },
  (settings) => {
    smoothScroll.setEnabled(settings.smoothScrolling);
    scrollSync.setEnabled(settings.splitSyncScroll);
    scrollSync.invalidateAll();
    updateSyncScrollButtonUi(settings.splitSyncScroll);
    welcomeSampleBtn.classList.toggle("hidden", !settings.showWelcomeSampleButton);
    tabBar.setAlwaysShowBar(settings.alwaysShowTabBar);
    tabBar.updateScrollOverflow();
    spellcheck.setConfig({
      enabled: settings.spellcheckEnabled,
      language: settings.spellcheckLanguage,
      ignoreMarkdown: settings.spellcheckIgnoreMarkdown,
    });
    spellcheck.syncGeometry();

    const nextMermaidSig = getMermaidSettingsSig();
    if (nextMermaidSig !== lastMermaidSettingsSig) {
      lastMermaidSettingsSig = nextMermaidSig;
      void renderMermaidDiagrams(markdownBodyEl, themeController.effectiveTheme);
    }
  },
  (msg, isError) => showToast(msg, Boolean(isError)),
  () =>
    unsavedDialog.confirm({
      title: "Reset settings to defaults?",
      message:
        "All appearance, layout, typography, spellcheck, and startup settings will be restored to their default values. Your custom dictionary words will be kept.",
      confirmLabel: "Reset",
      cancelLabel: "Cancel",
    }),
  () => {
    spellcheck.recheckNow();
  }
);

smoothScroll.setEnabled(settingsController.current.smoothScrolling);
scrollSync.setEnabled(settingsController.current.splitSyncScroll);
spellcheck.setConfig({
  enabled: settingsController.current.spellcheckEnabled,
  language: settingsController.current.spellcheckLanguage,
  ignoreMarkdown: settingsController.current.spellcheckIgnoreMarkdown,
});
lastMermaidSettingsSig = getMermaidSettingsSig();
updateSyncScrollButtonUi(settingsController.current.splitSyncScroll);
welcomeSampleBtn.classList.toggle(
  "hidden",
  !settingsController.current.showWelcomeSampleButton
);
if (settingsController.current.openNewDocumentOnStartup) {
  welcomeScreenEl.classList.add("hidden");
}

const themeController = new ThemeController(themeButtons, (effectiveTheme) => {
  settingsController.setEffectiveTheme(effectiveTheme);
  void renderMermaidDiagrams(markdownBodyEl, effectiveTheme);
});

function clearExternalTabDropUi(): void {
  tabDropOverlayEl.classList.add("hidden");
  tabBar.clearExternalDropPreview();
}

const tabBar = new TabBarController(
  {
    bar: document.getElementById("tabbar") as HTMLElement,
    list: document.getElementById("tab-list") as HTMLElement,
    newTabBtn: document.getElementById("btn-new-tab") as HTMLButtonElement,
    scrollLeftBtn: document.getElementById("btn-tab-scroll-left") as HTMLButtonElement,
    scrollRightBtn: document.getElementById("btn-tab-scroll-right") as HTMLButtonElement,
    dropIndicator: tabDropIndicatorEl,
  },
  {
    onSelectTab: (tab) => {
      void switchToTab(tab);
    },
    onRequestCloseTab: (tab) => {
      void closeTab(tab);
    },
    onRequestCloseWelcomeTab: () => {
      void createNewDocumentTab();
    },
    onNewTab: () => {
      void createNewDocumentTab();
    },
    onDetachTab: (tab, coords) => {
      void detachTabIntoNewWindow(tab, coords);
    },
    onDragHoverMove: (tab) => updateTabDragHover(tab.fileName, tabBar.isTabDirty(tab)),
    onDragHoverEnd: () => {
      void cancelTabDrag();
    },
    onDropDetachedTab: (tab, coords) => {
      void handleDropDraggedTab(tab, coords);
    },
    onTabContextMenu: (tab, coords) => {
      void openTabContextMenu(tab, coords);
    },
    onTabBarVisibilityChange: (visible) => {
      if (!visible) {
        closeTabContextMenu();
      }
      syncTabBarChrome(visible);
    },
  },
  {
    canDetach: isTauriRuntime(),
    alwaysShowBar: settingsController.current.alwaysShowTabBar,
    welcomeVisible: !settingsController.current.openNewDocumentOnStartup,
    canTransferSingleTab: false,
  }
);

const editorController = new EditorController(
  {
    modeSwitcher: modeSwitcherEl,
    modeButtons,
    documentShell: documentShellEl,
    workspaceGrid: workspaceGridEl,
    editorPane: editorPaneEl,
    splitResizer: splitResizerEl,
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
      }
      scrollSync.invalidateEditor();
      void updateLivePreview(content);
    },
    onBeforeModeChange: (currentMode, nextMode) => {
      smoothScroll.cancelAll();
      pendingPreviewScrollRestore = null;
      if (currentMode === "read") {
        pendingModeScrollPos = scrollSync.getLineAtPreviewScroll(viewportEl);
      } else if (currentMode === "split") {
        pendingModeScrollPos =
          nextMode === "edit"
            ? scrollSync.getLineAtEditorScroll()
            : scrollSync.getLineAtPreviewScroll(previewPaneEl);
      } else {
        pendingModeScrollPos = scrollSync.getLineAtEditorScroll();
      }
    },
    onModeChanged: (mode, previousMode, isUserSwitch) => {
      const active = tabBar.activeTab;
      if (active) {
        active.viewMode = mode;
      }

      const isSplit = mode === "split";
      splitWidthBtn.classList.toggle("hidden", !isSplit);
      if (!isSplit) {
        closeSplitWidthPopover();
      }
      syncScrollBtn.classList.toggle("hidden", !isSplit);
      scrollSync.setActive(isSplit);
      spellcheck.setActive(
        editorController.isOpen && (mode === "split" || mode === "edit")
      );

      const capturedPos = pendingModeScrollPos;
      pendingModeScrollPos = null;

      if (isUserSwitch && previousMode !== mode && capturedPos) {
        scrollSync.suppressFor(160);
        if (mode === "read") {
          scrollSync.scrollPreviewToLine(viewportEl, capturedPos);
          if (previousMode === "edit" && active) {
            pendingPreviewScrollRestore = {
              tabId: active.id,
              container: viewportEl,
              pos: capturedPos,
            };
          }
        } else if (mode === "split") {
          viewportEl.scrollTop = 0;
          scrollSync.scrollEditorToLine(capturedPos);
          scrollSync.scrollPreviewToLine(previewPaneEl, capturedPos);
          if (previousMode === "edit" && active) {
            pendingPreviewScrollRestore = {
              tabId: active.id,
              container: previewPaneEl,
              pos: capturedPos,
            };
          }
        } else if (mode === "edit") {
          viewportEl.scrollTop = 0;
          scrollSync.scrollEditorToLine(capturedPos);
        }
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
  scrollSync.invalidatePreview();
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

    if (
      pendingPreviewScrollRestore &&
      pendingPreviewScrollRestore.tabId === targetTabId
    ) {
      const restore = pendingPreviewScrollRestore;
      pendingPreviewScrollRestore = null;
      scrollSync.suppressFor(140);
      scrollSync.scrollPreviewToLine(restore.container, restore.pos);
      titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
    }
  } catch (err) {
    showToast(`Preview render failed: ${String(err)}`, true);
  }
}

let isPrinting = false;

async function printCurrentDocument(): Promise<void> {
  if (isPrinting) return;

  const active = tabBar.activeTab;
  if (!active) {
    showToast("Open a document to print.");
    return;
  }

  isPrinting = true;
  let rerenderedMermaidForPrint = false;
  const previousTitle = document.title;
  const restoreTheme = themeController.effectiveTheme;
  let restored = false;

  const restoreAfterPrint = (): void => {
    if (restored) return;
    restored = true;
    window.removeEventListener("afterprint", restoreAfterPrint);
    document.title = previousTitle;
    if (rerenderedMermaidForPrint) {
      void renderMermaidDiagrams(markdownBodyEl, restoreTheme);
    }
    isPrinting = false;
  };

  try {
    closeSaveSplitMenu();
    closeRecentFilesMenu();
    closeWindowSwitcherMenu();
    closeTabContextMenu();
    closeSplitWidthPopover();

    if (
      editorController.isOpen &&
      (editorController.mode === "edit" || editorController.mode === "split")
    ) {
      const currentSource = editorController.content;
      active.rawMarkdown = currentSource;
      await updateLivePreview(currentSource);
    }

    if (
      restoreTheme === "dark" &&
      markdownBodyEl.querySelector(".mermaid-container[data-mermaid-source]")
    ) {
      rerenderedMermaidForPrint = true;
      await renderMermaidDiagrams(markdownBodyEl, "light");
    }

    const cleanPrintTitle =
      active.fileName.replace(/\.(md|markdown|mdown|mkd)$/i, "").trim() ||
      active.title ||
      "Untitled";
    document.title = cleanPrintTitle;

    window.addEventListener("afterprint", restoreAfterPrint, { once: true });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    window.print();
  } catch (err) {
    showToast(`Print failed: ${String(err)}`, true);
  } finally {
    restoreAfterPrint();
  }
}

function closeWindowSwitcherMenu(): void {
  windowSwitcherMenuEl.classList.add("hidden");
  windowSwitcherBtn.setAttribute("aria-expanded", "false");
  windowSplitBtnEl.classList.remove("is-open");
}

function closeSplitWidthPopover(): void {
  splitWidthPopoverEl.classList.add("hidden");
  splitWidthBtn.setAttribute("aria-expanded", "false");
}

function closeRecentFilesMenu(): void {
  recentFilesMenuEl.classList.add("hidden");
  openMenuBtn.setAttribute("aria-expanded", "false");
  openSplitBtnEl.classList.remove("is-open");
}

function renderRecentFilesMenu(): void {
  const entries = getRecentFiles();
  recentFilesMenuEl.innerHTML = "";

  const header = document.createElement("div");
  header.className = "tab-context-header";
  header.textContent = "Recent Files";
  recentFilesMenuEl.appendChild(header);

  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "recent-files-empty";
    empty.textContent = "No recent files yet";
    recentFilesMenuEl.appendChild(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = "recent-files-list";

  for (const entry of entries) {
    const row = document.createElement("div");
    row.className = "recent-file-row";
    row.setAttribute("role", "none");

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "recent-file-select";
    selectBtn.setAttribute("role", "menuitem");
    selectBtn.title = entry.filePath;

    const nameEl = document.createElement("span");
    nameEl.className = "recent-file-name";
    nameEl.textContent = entry.fileName;
    selectBtn.appendChild(nameEl);

    const parentDir = extractParentDir(entry.filePath);
    if (parentDir) {
      const dirEl = document.createElement("span");
      dirEl.className = "recent-file-dir";
      dirEl.textContent = parentDir;
      selectBtn.appendChild(dirEl);
    }

    selectBtn.addEventListener("click", () => {
      closeRecentFilesMenu();
      void loadFilesFromPaths([entry.filePath]);
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-file-remove";
    removeBtn.title = `Remove ${entry.fileName} from recent files`;
    removeBtn.setAttribute("aria-label", `Remove ${entry.fileName} from recent files`);
    removeBtn.innerHTML =
      '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M1.25 1.25 8.75 8.75M8.75 1.25 1.25 8.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>';
    removeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      removeRecentFile(entry.filePath);
      renderRecentFilesMenu();
    });

    row.appendChild(selectBtn);
    row.appendChild(removeBtn);
    list.appendChild(row);
  }

  recentFilesMenuEl.appendChild(list);

  const sep = document.createElement("div");
  sep.className = "tab-context-separator";
  sep.setAttribute("role", "separator");
  recentFilesMenuEl.appendChild(sep);

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "tab-context-item recent-files-clear";
  clearBtn.setAttribute("role", "menuitem");
  clearBtn.innerHTML =
    '<span class="tab-context-item-main"><span class="tab-context-item-label">Clear Recent Files</span></span>';
  clearBtn.addEventListener("click", () => {
    clearRecentFiles();
    renderRecentFilesMenu();
  });
  recentFilesMenuEl.appendChild(clearBtn);
}

function openRecentFilesMenu(): void {
  closeWindowSwitcherMenu();
  closeTabContextMenu();
  closeSplitWidthPopover();
  closeSaveSplitMenu();
  renderRecentFilesMenu();

  recentFilesMenuEl.classList.remove("hidden");
  openMenuBtn.setAttribute("aria-expanded", "true");
  openSplitBtnEl.classList.add("is-open");

  const anchorRect = openSplitBtnEl.getBoundingClientRect();
  const menuRect = recentFilesMenuEl.getBoundingClientRect();
  const margin = 8;
  const x = Math.max(
    margin,
    Math.min(anchorRect.left, window.innerWidth - menuRect.width - margin)
  );
  const y = Math.max(
    margin,
    Math.min(anchorRect.bottom + 6, window.innerHeight - menuRect.height - margin)
  );
  recentFilesMenuEl.style.left = `${x}px`;
  recentFilesMenuEl.style.top = `${y}px`;
}

function closeSaveSplitMenu(): void {
  saveSplitMenuEl.classList.add("hidden");
  saveMenuBtn.setAttribute("aria-expanded", "false");
  saveSplitBtnEl.classList.remove("is-open");
}

function openSaveSplitMenu(): void {
  closeWindowSwitcherMenu();
  closeTabContextMenu();
  closeSplitWidthPopover();
  closeRecentFilesMenu();
  saveMenuSaveBtn.disabled = saveBtn.disabled;
  saveSplitMenuEl.classList.remove("hidden");
  saveMenuBtn.setAttribute("aria-expanded", "true");
  saveSplitBtnEl.classList.add("is-open");

  const anchorRect = saveSplitBtnEl.getBoundingClientRect();
  const menuRect = saveSplitMenuEl.getBoundingClientRect();
  const margin = 8;
  const x = Math.max(
    margin,
    Math.min(anchorRect.right - menuRect.width, window.innerWidth - menuRect.width - margin)
  );
  const y = Math.max(
    margin,
    Math.min(anchorRect.bottom + 6, window.innerHeight - menuRect.height - margin)
  );
  saveSplitMenuEl.style.left = `${x}px`;
  saveSplitMenuEl.style.top = `${y}px`;
}

function openSplitWidthPopover(): void {
  closeWindowSwitcherMenu();
  closeTabContextMenu();
  closeSaveSplitMenu();
  closeRecentFilesMenu();
  splitWidthPopoverEl.classList.remove("hidden");
  splitWidthBtn.setAttribute("aria-expanded", "true");

  const btnRect = splitWidthBtn.getBoundingClientRect();
  const popRect = splitWidthPopoverEl.getBoundingClientRect();
  const margin = 8;
  const x = Math.max(
    margin,
    Math.min(btnRect.right - popRect.width, window.innerWidth - popRect.width - margin)
  );
  const y = Math.max(
    margin,
    Math.min(btnRect.bottom + 6, window.innerHeight - popRect.height - margin)
  );
  splitWidthPopoverEl.style.left = `${x}px`;
  splitWidthPopoverEl.style.top = `${y}px`;
}

function closeTabContextMenu(): void {
  editorContextMenuSeq += 1;
  tabContextMenuEl.classList.add("hidden");
  tabContextMenuEl.innerHTML = "";
  tabContextMenuEl.setAttribute("aria-label", "Tab actions");
}

function buildDetachedTabPayload(tab: DocumentTab): DetachedTabPayload {
  if (tab.id === tabBar.activeTab?.id) {
    snapshotActiveTab();
  }
  return {
    filePath: tab.filePath,
    fileName: tab.fileName,
    parentDir: tab.parentDir,
    baseId: tab.baseId,
    title: tab.title,
    rawMarkdown: tab.rawMarkdown,
    savedMarkdown: tab.savedMarkdown,
    viewMode: tab.viewMode,
    previewScrollTop: tab.previewScrollTop,
    editorScrollTop: tab.editorScrollTop,
    isSample: tab.isSample,
  };
}

function appendContextMenuSeparator(): void {
  const sep = document.createElement("div");
  sep.className = "tab-context-separator";
  sep.setAttribute("role", "separator");
  tabContextMenuEl.appendChild(sep);
}

function createContextMenuItem(options: {
  label: string;
  meta?: string;
  disabled?: boolean;
  checked?: boolean;
  isSuggestion?: boolean;
  onClick: () => void;
}): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = options.isSuggestion
    ? "tab-context-item tab-context-item-suggestion"
    : "tab-context-item";
  if (options.checked !== undefined) {
    btn.setAttribute("role", "menuitemcheckbox");
    btn.setAttribute("aria-checked", String(options.checked));
  } else {
    btn.setAttribute("role", "menuitem");
  }
  if (options.disabled) {
    btn.disabled = true;
  }

  const main = document.createElement("span");
  main.className = "tab-context-item-main";

  if (options.checked !== undefined) {
    const check = document.createElement("span");
    check.className = "tab-context-item-check";
    check.setAttribute("aria-hidden", "true");
    if (options.checked) {
      check.innerHTML =
        '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6.5l2.6 2.5L10 3"/></svg>';
    }
    main.appendChild(check);
  }

  const labelEl = document.createElement("span");
  labelEl.className = "tab-context-item-label";
  labelEl.textContent = options.label;
  main.appendChild(labelEl);
  btn.appendChild(main);

  if (options.meta) {
    const metaEl = document.createElement("span");
    metaEl.className = "tab-context-shortcut";
    metaEl.textContent = options.meta;
    btn.appendChild(metaEl);
  }

  // Keep text selection highlighted while clicking Copy/Cut/Suggestions
  btn.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });

  btn.addEventListener("click", () => {
    if (btn.disabled) return;
    closeTabContextMenu();
    options.onClick();
  });

  return btn;
}

function positionContextMenu(clientX: number, clientY: number): void {
  tabContextMenuEl.classList.remove("hidden");
  const rect = tabContextMenuEl.getBoundingClientRect();
  const margin = 8;
  const x = Math.max(
    margin,
    Math.min(clientX, window.innerWidth - rect.width - margin)
  );
  const y = Math.max(
    margin,
    Math.min(clientY, window.innerHeight - rect.height - margin)
  );
  tabContextMenuEl.style.left = `${x}px`;
  tabContextMenuEl.style.top = `${y}px`;
}

async function openEditorContextMenu(event: MouseEvent): Promise<void> {
  closeWindowSwitcherMenu();
  closeSaveSplitMenu();
  closeRecentFilesMenu();
  closeSplitWidthPopover();

  const seq = ++editorContextMenuSeq;
  const spellEnabled = settingsController.current.spellcheckEnabled;
  const language = settingsController.current.spellcheckLanguage;

  const isKeyboardTrigger = event.clientX === 0 && event.clientY === 0;
  const hit =
    spellEnabled && spellcheck.isSupported
      ? isKeyboardTrigger
        ? spellcheck.findErrorAtCaret()
        : spellcheck.findErrorAtPoint(event.clientX, event.clientY)
      : null;

  let suggestions: string[] = [];
  if (hit) {
    const err = hit.error;
    const errEnd = err.start + err.length;
    const selStart = editorTextareaEl.selectionStart ?? 0;
    const selEnd = editorTextareaEl.selectionEnd ?? selStart;
    if (selStart === selEnd || (selStart >= err.start && selEnd <= errEnd)) {
      editorTextareaEl.focus({ preventScroll: true });
      editorTextareaEl.setSelectionRange(err.start, errEnd);
      editorController.refreshCursorStatus();
    }

    if (err.action !== "delete") {
      try {
        suggestions = await getSpellingSuggestions(err.word, language);
      } catch {
        suggestions = [];
      }
      if (seq !== editorContextMenuSeq) {
        return;
      }
      if (err.action === "replace" && err.replacement) {
        const preferred = err.replacement;
        suggestions = [
          preferred,
          ...suggestions.filter((s) => s !== preferred),
        ].slice(0, 6);
      } else {
        suggestions = suggestions.slice(0, 6);
      }
    }
  }

  if (seq !== editorContextMenuSeq) {
    return;
  }

  const selStart = editorTextareaEl.selectionStart ?? 0;
  const selEnd = editorTextareaEl.selectionEnd ?? selStart;
  const hasSelection = selEnd > selStart;
  const selectedText = hasSelection
    ? editorTextareaEl.value.slice(selStart, selEnd)
    : "";

  tabContextMenuEl.innerHTML = "";
  tabContextMenuEl.setAttribute("aria-label", "Editor actions");

  if (hit) {
    const err = hit.error;
    const errEnd = err.start + err.length;

    if (err.action === "delete") {
      tabContextMenuEl.appendChild(
        createContextMenuItem({
          label: "Delete repeated word",
          isSuggestion: true,
          onClick: () => {
            spellcheck.deleteRepeatedWord(err);
          },
        })
      );
    } else if (suggestions.length > 0) {
      for (const suggestion of suggestions) {
        tabContextMenuEl.appendChild(
          createContextMenuItem({
            label: suggestion,
            isSuggestion: true,
            onClick: () => {
              spellcheck.replaceRange(err.start, errEnd, suggestion);
            },
          })
        );
      }
    } else {
      const empty = document.createElement("div");
      empty.className = "tab-context-empty";
      empty.textContent = "No spelling suggestions";
      tabContextMenuEl.appendChild(empty);
    }

    appendContextMenuSeparator();

    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Ignore",
        meta: "Session",
        onClick: () => {
          void ignoreSpellingWord(err.word)
            .then(() => {
              spellcheck.recheckNow();
              showToast(`Ignored "${err.word}" for this session`);
            })
            .catch((errObj) => showToast(String(errObj), true));
        },
      })
    );

    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Add to Dictionary",
        onClick: () => {
          void addCustomDictionaryWord(err.word)
            .then((words) => {
              settingsController.setCustomDictionaryWords(words);
              spellcheck.recheckNow();
              showToast(`Added "${err.word}" to custom dictionary`);
            })
            .catch((errObj) => showToast(String(errObj), true));
        },
      })
    );

    appendContextMenuSeparator();
  }

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Cut",
      meta: "Ctrl+X",
      disabled: !hasSelection,
      onClick: () => {
        void copyTextToClipboard(selectedText).then((ok) => {
          if (!ok) {
            showToast("Could not cut selection to clipboard.", true);
            return;
          }
          spellcheck.replaceRange(selStart, selEnd, "");
        });
      },
    })
  );

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Copy",
      meta: "Ctrl+C",
      disabled: !hasSelection,
      onClick: () => {
        void copyTextToClipboard(selectedText).then((ok) => {
          if (!ok) {
            showToast("Could not copy selection to clipboard.", true);
          }
        });
      },
    })
  );

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Paste",
      meta: "Ctrl+V",
      onClick: () => {
        void readClipboardText().then((clipText) => {
          if (clipText === null) {
            showToast("Could not read text from clipboard.", true);
            return;
          }
          if (clipText.length === 0) {
            return;
          }
          const normalized = clipText.replace(/\r\n/g, "\n");
          const curStart = editorTextareaEl.selectionStart ?? selStart;
          const curEnd = editorTextareaEl.selectionEnd ?? selEnd;
          spellcheck.replaceRange(curStart, curEnd, normalized);
        });
      },
    })
  );

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Select All",
      meta: "Ctrl+A",
      disabled: editorTextareaEl.value.length === 0,
      onClick: () => {
        editorTextareaEl.focus({ preventScroll: true });
        editorTextareaEl.select();
        editorController.refreshCursorStatus();
      },
    })
  );

  appendContextMenuSeparator();

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Spellcheck",
      checked: spellEnabled,
      onClick: () => {
        settingsController.setSpellcheckEnabled(!spellEnabled);
      },
    })
  );

  if (spellEnabled && spellcheck.isSupported && spellcheck.issueCount > 0) {
    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Next Spelling Issue",
        meta: "F7",
        onClick: () => {
          if (!spellcheck.jumpToNextError(false)) {
            showToast("No spelling issues found");
          }
        },
      })
    );
  }

  if (isKeyboardTrigger) {
    if (hit?.rect) {
      positionContextMenu(hit.rect.left, hit.rect.bottom + 4);
    } else {
      const box = editorTextareaEl.getBoundingClientRect();
      positionContextMenu(box.left + 48, box.top + 48);
    }
  } else {
    positionContextMenu(event.clientX, event.clientY);
  }
}

function openReaderContextMenu(event: MouseEvent): void {
  closeWindowSwitcherMenu();
  closeSaveSplitMenu();
  closeRecentFilesMenu();

  const target = event.target as HTMLElement | null;
  const selection = window.getSelection();
  let selectedText = "";
  if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
    const anchorInReader =
      selection.anchorNode !== null && markdownBodyEl.contains(selection.anchorNode);
    const focusInReader =
      selection.focusNode !== null && markdownBodyEl.contains(selection.focusNode);
    if (anchorInReader || focusInReader) {
      selectedText = selection.toString();
    }
  }

  const linkEl = target?.closest<HTMLAnchorElement>("a[href]") ?? null;
  const linkHref = linkEl?.getAttribute("href")?.trim() ?? "";
  const codeBlockEl = target?.closest<HTMLElement>("pre") ?? null;
  const codeText = codeBlockEl?.querySelector("code")?.textContent ?? codeBlockEl?.textContent ?? "";

  tabContextMenuEl.innerHTML = "";
  tabContextMenuEl.setAttribute("aria-label", "Reader actions");

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Copy",
      meta: "Ctrl+C",
      disabled: selectedText.length === 0,
      onClick: () => {
        void copyTextToClipboard(selectedText).then((ok) => {
          if (!ok) {
            showToast("Could not copy selection to clipboard.", true);
          }
        });
      },
    })
  );

  if (linkHref.length > 0) {
    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Copy Link",
        onClick: () => {
          void copyTextToClipboard(linkHref).then((ok) => {
            showToast(
              ok ? "Copied link to clipboard" : "Could not copy link.",
              !ok
            );
          });
        },
      })
    );
  }

  if (codeText.length > 0) {
    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Copy Code Block",
        onClick: () => {
          void copyTextToClipboard(codeText).then((ok) => {
            showToast(
              ok ? "Copied code block to clipboard" : "Could not copy code block.",
              !ok
            );
          });
        },
      })
    );
  }

  const sep = document.createElement("div");
  sep.className = "tab-context-separator";
  sep.setAttribute("role", "separator");
  tabContextMenuEl.appendChild(sep);

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Select All",
      meta: "Ctrl+A",
      onClick: () => {
        const range = document.createRange();
        range.selectNodeContents(markdownBodyEl);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      },
    })
  );

  const printSep = document.createElement("div");
  printSep.className = "tab-context-separator";
  printSep.setAttribute("role", "separator");
  tabContextMenuEl.appendChild(printSep);

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Print",
      meta: "Ctrl+P",
      onClick: () => {
        void printCurrentDocument();
      },
    })
  );

  positionContextMenu(event.clientX, event.clientY);
}

async function openTabContextMenu(
  tab: DocumentTab,
  coords: TabContextMenuCoords
): Promise<void> {
  closeWindowSwitcherMenu();
  closeSaveSplitMenu();
  closeRecentFilesMenu();

  if (isTauriRuntime()) {
    try {
      const latest = await listOpenWindows();
      if (latest.length > 0) {
        renderWindowSwitcher(latest);
      }
    } catch {
      // Fall back to cached openWindowsList
    }
  }

  // Ensure the target tab still exists after awaiting the window list
  if (!tabBar.allTabs.some((t) => t.id === tab.id)) {
    return;
  }

  if (tab.id === tabBar.activeTab?.id && editorController.isOpen) {
    tab.rawMarkdown = editorController.content;
  }
  const canSave = tabBar.isTabDirty(tab);

  tabContextMenuEl.innerHTML = "";
  tabContextMenuEl.setAttribute("aria-label", "Tab actions");

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Save",
      meta: "Ctrl+S",
      disabled: !canSave,
      onClick: () => {
        void saveTab(tab, false);
      },
    })
  );

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Save As",
      meta: "Ctrl+Shift+S",
      onClick: () => {
        void saveTab(tab, true);
      },
    })
  );

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Print",
      meta: "Ctrl+P",
      onClick: () => {
        void (async () => {
          if (tabBar.activeTab?.id !== tab.id) {
            await switchToTab(tab);
          }
          await printCurrentDocument();
        })();
      },
    })
  );

  const saveSep = document.createElement("div");
  saveSep.className = "tab-context-separator";
  saveSep.setAttribute("role", "separator");
  tabContextMenuEl.appendChild(saveSep);

  tabContextMenuEl.appendChild(
    createContextMenuItem({
      label: "Close Tab",
      meta: "Ctrl+W",
      onClick: () => {
        void closeTab(tab);
      },
    })
  );

  if (tabBar.count > 1) {
    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Close Other Tabs",
        onClick: () => {
          void closeOtherTabs(tab);
        },
      })
    );
  }

  if (isTauriRuntime() && tabBar.count > 1) {
    const sep = document.createElement("div");
    sep.className = "tab-context-separator";
    sep.setAttribute("role", "separator");
    tabContextMenuEl.appendChild(sep);

    tabContextMenuEl.appendChild(
      createContextMenuItem({
        label: "Move to New Window",
        onClick: () => {
          void detachTabIntoNewWindow(tab, {
            clientX: coords.clientX + 40,
            clientY: coords.clientY + 40,
            offsetX: 120,
          });
        },
      })
    );
  }

  const myLabel = getCurrentWindowLabel();
  const otherWindows = openWindowsList.filter((w) => w.label !== myLabel);

  if (isTauriRuntime() && otherWindows.length > 0) {
    const sep = document.createElement("div");
    sep.className = "tab-context-separator";
    sep.setAttribute("role", "separator");
    tabContextMenuEl.appendChild(sep);

    const header = document.createElement("div");
    header.className = "tab-context-header";
    header.textContent = "Move to Window";
    tabContextMenuEl.appendChild(header);

    for (const win of otherWindows) {
      const meta =
        win.tabCount > 0
          ? win.tabCount === 1
            ? "1 tab"
            : `${win.tabCount} tabs`
          : "Welcome";
      tabContextMenuEl.appendChild(
        createContextMenuItem({
          label: win.title || "Markdown Reader",
          meta,
          onClick: () => {
            void moveTabToExistingWindow(tab, win.label);
          },
        })
      );
    }
  }

  positionContextMenu(coords.clientX, coords.clientY);
}

function renderWindowSwitcher(windows: OpenWindowInfo[]): void {
  const myLabel = getCurrentWindowLabel();
  const effectiveWindows: OpenWindowInfo[] =
    windows.length > 0
      ? windows
      : [
          {
            label: myLabel,
            title: tabBar.activeTab?.fileName || "Markdown Reader",
            tabCount: tabBar.count,
          },
        ];

  openWindowsList = effectiveWindows;
  const count = effectiveWindows.length;
  const hasMultiple = count > 1;
  tabBar.setCanTransferSingleTab(hasMultiple);

  windowSwitcherCountEl.textContent = String(count);
  windowSwitcherCountEl.classList.toggle("hidden", !hasMultiple);
  windowSplitBtnEl.classList.toggle("has-multiple", hasMultiple);
  windowSwitcherBtn.title = hasMultiple
    ? `Open windows (${count} open)`
    : "Open windows (1 open)";
  windowSwitcherBtn.setAttribute(
    "aria-label",
    hasMultiple ? `Open windows (${count} open)` : "Open windows (1 open)"
  );

  windowSwitcherMenuEl.innerHTML = "";

  const header = document.createElement("div");
  header.className = "window-switcher-header";
  header.textContent = `Open Windows (${count})`;
  windowSwitcherMenuEl.appendChild(header);

  for (const win of effectiveWindows) {
    const isCurrent = win.label === myLabel;
    const displayTitle = win.title || "Markdown Reader";

    const row = document.createElement("div");
    row.className = `window-switcher-item${isCurrent ? " is-current" : ""}`;
    row.setAttribute("role", "none");

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "window-switcher-select";
    selectBtn.setAttribute("role", "menuitem");

    const main = document.createElement("span");
    main.className = "window-switcher-item-main";

    const dot = document.createElement("span");
    dot.className = `window-switcher-dot${isCurrent ? "" : " inactive"}`;
    dot.setAttribute("aria-hidden", "true");

    const title = document.createElement("span");
    title.className = "window-switcher-title";
    title.textContent = displayTitle;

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

    selectBtn.appendChild(main);
    selectBtn.appendChild(meta);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "window-switcher-close";
    closeBtn.title = `Close ${displayTitle}`;
    closeBtn.setAttribute("aria-label", `Close ${displayTitle}`);
    closeBtn.innerHTML =
      '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M1.25 1.25 8.75 8.75M8.75 1.25 1.25 8.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>';

    const requestCloseWindow = async () => {
      if (isCurrent) {
        closeWindowSwitcherMenu();
      }
      try {
        await closeWindow(win.label);
      } catch (err) {
        showToast(String(err), true);
      }
    };

    selectBtn.addEventListener("click", async () => {
      closeWindowSwitcherMenu();
      if (!isCurrent) {
        try {
          await focusWindow(win.label);
        } catch (err) {
          showToast(String(err), true);
        }
      }
    });

    closeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      void requestCloseWindow();
    });

    // Block WebView2 middle-click autoscroll and support middle-clicking a row to close it
    wireMiddleClickClose(row, () => {
      void requestCloseWindow();
    });

    row.appendChild(selectBtn);
    row.appendChild(closeBtn);
    windowSwitcherMenuEl.appendChild(row);
  }
}

function resetCopyPathFeedback(): void {
  if (copyPathResetTimer !== null) {
    window.clearTimeout(copyPathResetTimer);
    copyPathResetTimer = null;
  }
  copyPathBtn.classList.remove("is-copied");
  copyPathIconEl.classList.remove("hidden");
  copiedPathIconEl.classList.add("hidden");
  copyPathBtn.title = "Copy file path";
  copyPathBtn.setAttribute("aria-label", "Copy file path");
}

function syncWindowSummary(): void {
  const active = tabBar.activeTab;
  const title = active ? active.fileName : "Markdown Reader";
  void updateWindowSummary(title, tabBar.count);
}

async function renderActiveTab(tab: DocumentTab): Promise<void> {
  pendingModeScrollPos = null;
  pendingPreviewScrollRestore = null;
  tabBar.setWelcomeVisible(false);
  tabBar.setActiveId(tab.id);
  docFilenameEl.textContent = tab.fileName;
  updateWordMeta(tab.wordCount, tab.readingTimeMinutes);

  const pathLabel =
    tab.filePath ??
    (tab.isSample ? "Built-in Sample Document" : "Unsaved Document");
  docPathEl.textContent = pathLabel;
  docPathEl.title = pathLabel;
  resetCopyPathFeedback();
  copyPathBtn.classList.toggle("hidden", !tab.filePath);

  welcomeScreenEl.classList.add("hidden");
  documentShellEl.classList.remove("hidden");

  scrollSync.suppressFor(150);
  editorController.loadDocument({
    filePath: tab.filePath,
    fileName: tab.fileName,
    rawMarkdown: tab.rawMarkdown,
    savedMarkdown: tab.savedMarkdown,
    initialMode: tab.viewMode,
  });
  spellcheck.resetForDocument(tab.rawMarkdown);

  await hydrateRenderedHtml(tab.html, tab.baseId);

  // Cancel any in-flight wheel animation before restoring per-tab scroll positions
  smoothScroll.cancelAll();
  scrollSync.suppressFor(150);
  scrollSync.invalidateAll();
  editorTextareaEl.scrollTop = tab.editorScrollTop;
  spellcheck.syncScroll();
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
  pendingModeScrollPos = null;
  pendingPreviewScrollRestore = null;
  smoothScroll.cancelAll();
  scrollSync.setActive(false);
  spellcheck.setActive(false);
  spellcheck.resetForDocument("");
  closeSplitWidthPopover();
  closeSaveSplitMenu();
  splitWidthBtn.classList.add("hidden");
  syncScrollBtn.classList.add("hidden");
  editorController.closeDocument();
  documentShellEl.classList.add("hidden");
  welcomeScreenEl.classList.remove("hidden");
  tabBar.setWelcomeVisible(true);
  docFilenameEl.textContent = "Markdown Reader";
  docMetaEl.classList.add("hidden");
  resetCopyPathFeedback();
  copyPathBtn.classList.add("hidden");
  document.title = "Markdown Reader";
  viewportEl.scrollTop = 0;
  syncWindowSummary();
}

async function closeOtherTabs(keepTab: DocumentTab): Promise<void> {
  const others = tabBar.allTabs.filter((t) => t.id !== keepTab.id);
  for (const other of others) {
    const beforeCount = tabBar.count;
    await closeTab(other);
    // Stop if the user cancelled an unsaved-changes prompt
    if (tabBar.count === beforeCount) {
      break;
    }
  }
}

async function moveTabToExistingWindow(
  tab: DocumentTab,
  targetLabel: string
): Promise<void> {
  const wasOnlyTab = tabBar.count === 1;
  const payload = buildDetachedTabPayload(tab);

  try {
    await moveTabToWindow(targetLabel, payload);
  } catch (err) {
    showToast(`Could not move tab: ${String(err)}`, true);
    return;
  }

  const nextActive = tabBar.removeTab(tab.id);
  if (nextActive) {
    await renderActiveTab(nextActive);
  } else if (wasOnlyTab && isTauriRuntime()) {
    await closeCurrentWindow();
  } else {
    showWelcomeScreen();
  }
}

async function detachTabIntoNewWindow(
  tab: DocumentTab,
  coords: TabDetachCoords
): Promise<void> {
  if (tabBar.count <= 1) return;

  const payload = buildDetachedTabPayload(tab);

  const scaleFactor = settingsController.current.uiScale / 100;
  try {
    await detachTabToWindow(
      payload,
      coords.clientX * scaleFactor,
      coords.clientY * scaleFactor,
      coords.offsetX * scaleFactor
    );
  } catch (err) {
    showToast(`Could not detach tab: ${String(err)}`, true);
    return;
  }

  const nextActive = tabBar.removeTab(tab.id);
  if (nextActive) {
    await renderActiveTab(nextActive);
  } else {
    showWelcomeScreen();
  }
}

async function handleDropDraggedTab(
  tab: DocumentTab,
  coords: TabDetachCoords
): Promise<void> {
  const wasOnlyTab = tabBar.count === 1;
  const payload = buildDetachedTabPayload(tab);
  const scaleFactor = settingsController.current.uiScale / 100;

  try {
    const outcome = await dropTabAtCursor(
      payload,
      !wasOnlyTab,
      coords.offsetX * scaleFactor
    );
    if (outcome.action !== "moved" && outcome.action !== "detached") {
      return;
    }
  } catch (err) {
    showToast(`Could not move tab: ${String(err)}`, true);
    return;
  }

  const nextActive = tabBar.removeTab(tab.id);
  if (nextActive) {
    await renderActiveTab(nextActive);
  } else if (wasOnlyTab && isTauriRuntime()) {
    try {
      await closeCurrentWindow();
    } catch {
      showWelcomeScreen();
    }
  } else {
    showWelcomeScreen();
  }
}

function getReplaceableStartupTab(): DocumentTab | null {
  if (tabBar.count !== 1) return null;
  const onlyTab = tabBar.allTabs[0];
  if (
    !onlyTab ||
    !onlyTab.isStartupUntitled ||
    onlyTab.filePath !== null ||
    onlyTab.isSample ||
    tabBar.isTabDirty(onlyTab)
  ) {
    return null;
  }
  return onlyTab;
}

function replaceStartupTab(
  replaceable: DocumentTab,
  input: Omit<DocumentTab, "id">
): DocumentTab {
  if (replaceable.fileName === "Untitled.md" && untitledCounter === 2) {
    untitledCounter = 1;
  }
  return tabBar.replaceTab(replaceable.id, input);
}

async function openDetachedTabPayload(payload: MovedTabPayload): Promise<void> {
  clearExternalTabDropUi();
  try {
    snapshotActiveTab();

    // If the moved tab is an unmodified saved file already open here, just focus it
    if (payload.filePath && payload.rawMarkdown === payload.savedMarkdown) {
      const existing = tabBar.findByFilePath(payload.filePath);
      if (existing && !tabBar.isTabDirty(existing)) {
        await renderActiveTab(existing);
        return;
      }
    }

    const rendered = await renderMarkdownSource(payload.rawMarkdown, payload.baseId);
    const validMode: ViewMode =
      payload.viewMode === "split" || payload.viewMode === "edit"
        ? payload.viewMode
        : "read";

    const tabInput: Omit<DocumentTab, "id"> = {
      filePath: payload.filePath,
      fileName: payload.fileName,
      parentDir: payload.parentDir,
      baseId: payload.baseId,
      title: rendered.title ?? payload.title,
      rawMarkdown: payload.rawMarkdown,
      savedMarkdown: payload.savedMarkdown,
      html: rendered.html,
      wordCount: rendered.wordCount,
      readingTimeMinutes: rendered.readingTimeMinutes,
      viewMode: validMode,
      previewScrollTop: payload.previewScrollTop,
      editorScrollTop: payload.editorScrollTop,
      isSample: payload.isSample,
      isStartupUntitled: false,
    };

    const insertIndex =
      typeof payload.dropClientX === "number" &&
      typeof payload.dropClientY === "number"
        ? tabBar.getDropInsertIndex(payload.dropClientX, payload.dropClientY)
        : null;

    const replaceable = getReplaceableStartupTab();
    const tab = replaceable
      ? replaceStartupTab(replaceable, tabInput)
      : tabBar.createTab(tabInput, insertIndex ?? undefined);

    await renderActiveTab(tab);
  } catch (err) {
    showToast(`Could not restore moved tab: ${String(err)}`, true);
  }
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
  } else if (
    settingsController.current.openNewDocumentOnStartup &&
    isTauriRuntime()
  ) {
    try {
      await closeCurrentWindow();
    } catch {
      showWelcomeScreen();
    }
  } else {
    showWelcomeScreen();
  }
}

async function openRenderedDocumentInTab(
  doc: RenderedDocument,
  options: {
    initialMode?: ViewMode;
    isSample?: boolean;
    isStartupUntitled?: boolean;
    replaceStartupUntitled?: boolean;
  } = {}
): Promise<void> {
  snapshotActiveTab();

  if (doc.filePath) {
    recordRecentFile(doc.filePath, doc.fileName);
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

  const tabInput: Omit<DocumentTab, "id"> = {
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
    isStartupUntitled: Boolean(options.isStartupUntitled),
  };

  const shouldReplace = options.replaceStartupUntitled ?? true;
  const replaceable = shouldReplace ? getReplaceableStartupTab() : null;
  const tab = replaceable
    ? replaceStartupTab(replaceable, tabInput)
    : tabBar.createTab(tabInput);

  await renderActiveTab(tab);
}

async function createNewDocumentTab(
  options: { isStartupUntitled?: boolean } = {}
): Promise<void> {
  const name =
    untitledCounter === 1 ? "Untitled.md" : `Untitled-${untitledCounter}.md`;
  untitledCounter += 1;

  const starter = "";
  const doc = await renderMarkdownPreview(starter, name);
  await openRenderedDocumentInTab(doc, {
    initialMode: "split",
    isSample: false,
    isStartupUntitled: Boolean(options.isStartupUntitled),
    replaceStartupUntitled: false,
  });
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
    tab.isStartupUntitled = false;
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
    recordRecentFile(saved.filePath, saved.fileName);
    tab.filePath = saved.filePath;
    tab.fileName = saved.fileName;
    tab.parentDir = saved.parentDir;
    tab.baseId = saved.baseId;
    tab.isSample = false;
    tab.isStartupUntitled = false;
    tab.rawMarkdown = content;
    tab.savedMarkdown = content;

    if (isActive && editorController.isOpen) {
      editorController.markSaved(saved.filePath, saved.fileName);
      docFilenameEl.textContent = saved.fileName;
      docPathEl.textContent = saved.filePath;
      docPathEl.title = saved.filePath;
      resetCopyPathFeedback();
      copyPathBtn.classList.remove("hidden");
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

function wireSplitPaneResizer(): void {
  const STORAGE_KEY = "markdown-reader.split-ratio";
  const MIN_PERCENT = 20;
  const MAX_PERCENT = 80;
  const DEFAULT_PERCENT = 50;

  let currentPercent = DEFAULT_PERCENT;

  const applySplitPercent = (percent: number, persist: boolean) => {
    const clamped = Math.max(
      MIN_PERCENT,
      Math.min(MAX_PERCENT, Math.round(percent * 10) / 10)
    );
    currentPercent = clamped;
    const right = Math.round((100 - clamped) * 10) / 10;
    workspaceGridEl.style.setProperty("--split-left-fr", `${clamped}fr`);
    workspaceGridEl.style.setProperty("--split-right-fr", `${right}fr`);
    splitResizerEl.setAttribute("aria-valuenow", String(Math.round(clamped)));
    if (persist) {
      window.localStorage.setItem(STORAGE_KEY, String(clamped));
    }
  };

  try {
    const saved = Number.parseFloat(window.localStorage.getItem(STORAGE_KEY) ?? "");
    if (Number.isFinite(saved) && saved >= MIN_PERCENT && saved <= MAX_PERCENT) {
      applySplitPercent(saved, false);
    } else {
      applySplitPercent(DEFAULT_PERCENT, false);
    }
  } catch {
    applySplitPercent(DEFAULT_PERCENT, false);
  }

  let activePointerId: number | null = null;

  const finishResize = (persist: boolean) => {
    if (activePointerId === null) return;
    const pid = activePointerId;
    activePointerId = null;
    splitResizerEl.classList.remove("is-resizing");
    document.body.classList.remove("is-split-resizing");
    try {
      if (splitResizerEl.hasPointerCapture(pid)) {
        splitResizerEl.releasePointerCapture(pid);
      }
    } catch {
      // Ignore release errors
    }
    if (persist) {
      applySplitPercent(currentPercent, true);
    }
    scrollSync.invalidateAll();
  };

  splitResizerEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || editorController.mode !== "split") return;
    event.preventDefault();
    activePointerId = event.pointerId;
    splitResizerEl.classList.add("is-resizing");
    document.body.classList.add("is-split-resizing");
    try {
      splitResizerEl.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  });

  splitResizerEl.addEventListener("pointermove", (event) => {
    if (activePointerId !== event.pointerId) return;
    const gridRect = workspaceGridEl.getBoundingClientRect();
    if (gridRect.width <= 0) return;
    const rawPercent = ((event.clientX - gridRect.left) / gridRect.width) * 100;
    applySplitPercent(rawPercent, false);
  });

  splitResizerEl.addEventListener("pointerup", (event) => {
    if (activePointerId !== event.pointerId) return;
    finishResize(true);
  });

  splitResizerEl.addEventListener("pointercancel", (event) => {
    if (activePointerId !== event.pointerId) return;
    finishResize(true);
  });

  splitResizerEl.addEventListener("dblclick", () => {
    applySplitPercent(DEFAULT_PERCENT, true);
    scrollSync.invalidateAll();
  });

  splitResizerEl.addEventListener("keydown", (event) => {
    if (editorController.mode !== "split") return;
    const step = event.shiftKey ? 5 : 2;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      applySplitPercent(currentPercent - step, true);
      scrollSync.invalidateAll();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      applySplitPercent(currentPercent + step, true);
      scrollSync.invalidateAll();
    } else if (event.key === "Home" || event.key === "0") {
      event.preventDefault();
      applySplitPercent(DEFAULT_PERCENT, true);
      scrollSync.invalidateAll();
    }
  });
}

async function bootstrap(): Promise<void> {
  wireSplitPaneResizer();

  viewportEl.addEventListener("scroll", () => {
    titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
  });

  openBtn.addEventListener("click", () => {
    closeRecentFilesMenu();
    void triggerOpenFileDialog();
  });

  openMenuBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (recentFilesMenuEl.classList.contains("hidden")) {
      openRecentFilesMenu();
    } else {
      closeRecentFilesMenu();
    }
  });

  recentFilesMenuEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  titlebarNewTabBtn.addEventListener("click", () => {
    void createNewDocumentTab();
  });

  titlebarNewWinBtn.addEventListener("click", () => {
    closeWindowSwitcherMenu();
    closeRecentFilesMenu();
    void openFreshWindow();
  });

  windowSwitcherBtn.addEventListener("click", async (event) => {
    event.stopPropagation();
    closeRecentFilesMenu();
    closeSaveSplitMenu();
    closeTabContextMenu();
    closeSplitWidthPopover();
    const isHidden = windowSwitcherMenuEl.classList.contains("hidden");
    if (isHidden) {
      const latest = await listOpenWindows();
      renderWindowSwitcher(latest);
      windowSwitcherMenuEl.classList.remove("hidden");
      windowSwitcherBtn.setAttribute("aria-expanded", "true");
      windowSplitBtnEl.classList.add("is-open");
    } else {
      closeWindowSwitcherMenu();
    }
  });

  windowSwitcherMenuEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  // Cancel any deferred post-render scroll restore if the user scrolls manually
  const cancelPendingRestore = () => {
    pendingPreviewScrollRestore = null;
  };
  viewportEl.addEventListener("wheel", cancelPendingRestore, { passive: true });
  viewportEl.addEventListener("pointerdown", cancelPendingRestore, { passive: true });
  previewPaneEl.addEventListener("wheel", cancelPendingRestore, { passive: true });
  previewPaneEl.addEventListener("pointerdown", cancelPendingRestore, { passive: true });

  // Suppress native WebView browser context menu app-wide and show Fluent menus
  // in the Markdown source editor and reader pane
  document.addEventListener("contextmenu", (event) => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target === editorTextareaEl || target.closest("#markdown-editor"))
    ) {
      event.preventDefault();
      void openEditorContextMenu(event);
      return;
    }
    event.preventDefault();
    if (target && (target === previewPaneEl || previewPaneEl.contains(target))) {
      openReaderContextMenu(event);
    }
  });

  tabContextMenuEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  document.addEventListener("pointerdown", (event) => {
    const target = event.target as Node;
    if (
      !tabContextMenuEl.classList.contains("hidden") &&
      !tabContextMenuEl.contains(target)
    ) {
      closeTabContextMenu();
    }
    if (
      !splitWidthPopoverEl.classList.contains("hidden") &&
      !splitWidthPopoverEl.contains(target) &&
      !splitWidthBtn.contains(target)
    ) {
      closeSplitWidthPopover();
    }
    if (
      !saveSplitMenuEl.classList.contains("hidden") &&
      !saveSplitMenuEl.contains(target) &&
      !saveMenuBtn.contains(target)
    ) {
      closeSaveSplitMenu();
    }
    if (
      !recentFilesMenuEl.classList.contains("hidden") &&
      !recentFilesMenuEl.contains(target) &&
      !openMenuBtn.contains(target)
    ) {
      closeRecentFilesMenu();
    }
  });

  window.addEventListener("blur", () => {
    closeTabContextMenu();
    closeSplitWidthPopover();
    closeSaveSplitMenu();
    closeRecentFilesMenu();
    closeWindowSwitcherMenu();
  });

  window.addEventListener("resize", () => {
    closeTabContextMenu();
    closeSplitWidthPopover();
    closeSaveSplitMenu();
    closeRecentFilesMenu();
    closeWindowSwitcherMenu();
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
    closeSaveSplitMenu();
    void saveCurrentDocument(false);
  });

  saveMenuBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (saveSplitMenuEl.classList.contains("hidden")) {
      openSaveSplitMenu();
    } else {
      closeSaveSplitMenu();
    }
  });

  saveSplitMenuEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  splitWidthBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (splitWidthPopoverEl.classList.contains("hidden")) {
      openSplitWidthPopover();
    } else {
      closeSplitWidthPopover();
    }
  });

  syncScrollBtn.addEventListener("click", () => {
    const next = !settingsController.current.splitSyncScroll;
    settingsController.setSplitSyncScroll(next);
    if (next && editorController.mode === "split") {
      scrollSync.syncFrom("editor");
    }
  });

  saveMenuSaveBtn.addEventListener("click", () => {
    closeSaveSplitMenu();
    void saveCurrentDocument(false);
  });

  saveAsBtn.addEventListener("click", () => {
    closeSaveSplitMenu();
    void saveCurrentDocument(true);
  });

  docCloseBtn.addEventListener("click", () => {
    closeSaveSplitMenu();
    closeSplitWidthPopover();
    const active = tabBar.activeTab;
    if (active) {
      void closeTab(active);
    }
  });

  copyPathBtn.addEventListener("click", () => {
    const filePath = tabBar.activeTab?.filePath;
    if (!filePath) return;
    void copyTextToClipboard(filePath).then((ok) => {
      if (!ok) {
        showToast("Could not copy file path.", true);
        return;
      }
      resetCopyPathFeedback();
      copyPathBtn.classList.add("is-copied");
      copyPathIconEl.classList.add("hidden");
      copiedPathIconEl.classList.remove("hidden");
      copyPathBtn.title = "Copied file path";
      copyPathBtn.setAttribute("aria-label", "Copied file path");
      showToast("Copied file path to clipboard");
      copyPathResetTimer = window.setTimeout(() => {
        resetCopyPathFeedback();
      }, 1600);
    });
  });

  // Right-clicking the document title (top bar or document header bar) shows the
  // same Fluent tab context menu for the active tab, with irrelevant options hidden
  const handleDocumentTitleContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    const active = tabBar.activeTab;
    if (!active) return;
    void openTabContextMenu(active, {
      clientX: event.clientX,
      clientY: event.clientY,
    });
  };

  titlebarLeftEl.addEventListener("contextmenu", handleDocumentTitleContextMenu);
  docHeaderBarEl.addEventListener("contextmenu", handleDocumentTitleContextMenu);

  // Global keyboard shortcuts
  window.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;

    if (event.key === "Escape") {
      if (unsavedDialog.cancelIfOpen()) {
        event.preventDefault();
        return;
      }
      if (!tabContextMenuEl.classList.contains("hidden")) {
        event.preventDefault();
        closeTabContextMenu();
        return;
      }
      if (!splitWidthPopoverEl.classList.contains("hidden")) {
        event.preventDefault();
        closeSplitWidthPopover();
        return;
      }
      if (!saveSplitMenuEl.classList.contains("hidden")) {
        event.preventDefault();
        closeSaveSplitMenu();
        return;
      }
      if (!recentFilesMenuEl.classList.contains("hidden")) {
        event.preventDefault();
        closeRecentFilesMenu();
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

    if (
      event.key === "F7" &&
      !mod &&
      !event.altKey &&
      !settingsController.isOpen &&
      editorController.isOpen &&
      (editorController.mode === "split" || editorController.mode === "edit")
    ) {
      event.preventDefault();
      if (!settingsController.current.spellcheckEnabled) {
        showToast("Spellcheck is disabled — enable it in Settings or the right-click menu.");
      } else if (!spellcheck.isSupported) {
        showToast("Spellcheck is unavailable on this platform.", true);
      } else if (!spellcheck.jumpToNextError(event.shiftKey)) {
        showToast("No spelling issues found");
      }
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
    } else if (key === "w" && tabBar.isWelcomeTabVisible) {
      event.preventDefault();
      void createNewDocumentTab();
    } else if (key === "s") {
      event.preventDefault();
      void saveCurrentDocument(event.shiftKey);
    } else if (key === "p" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void printCurrentDocument();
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
    } else if (
      !event.altKey &&
      (event.key === "+" ||
        event.key === "=" ||
        event.code === "Equal" ||
        event.code === "NumpadAdd")
    ) {
      event.preventDefault();
      const nextScale = settingsController.adjustUiScale(10);
      showToast(`Scale: ${nextScale}%`);
    } else if (
      !event.altKey &&
      (event.key === "-" ||
        event.key === "_" ||
        event.code === "Minus" ||
        event.code === "NumpadSubtract")
    ) {
      event.preventDefault();
      const nextScale = settingsController.adjustUiScale(-10);
      showToast(`Scale: ${nextScale}%`);
    } else if (
      !event.altKey &&
      (event.key === "0" ||
        event.code === "Digit0" ||
        event.code === "Numpad0")
    ) {
      event.preventDefault();
      settingsController.setUiScale(100);
      showToast("Scale: 100% (Default)");
    }
  });

  // Route Ctrl+MouseWheel zoom through SettingsController so scale stays synced with Settings
  window.addEventListener(
    "wheel",
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.deltaY === 0) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? 10 : -10;
      const nextScale = settingsController.adjustUiScale(delta);
      showToast(`Scale: ${nextScale}%`);
    },
    { passive: false }
  );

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
      if (isTauriRuntime()) {
        void focusWindow(getCurrentWindowLabel()).catch(() => {});
      }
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
  settingsController.setAppVersion(platform.appVersion);
  document.documentElement.classList.toggle("window-inactive", !platform.isFocused);
  await onWindowFocusChanged((focused) => {
    document.documentElement.classList.toggle("window-inactive", !focused);
  });

  await themeController.init();
  settingsController.setEffectiveTheme(themeController.effectiveTheme);
  settingsController.setSystemAccent(platform.systemAccent);

  try {
    const [spellInfo, customWords] = await Promise.all([
      getSpellcheckInfo(),
      getCustomDictionaryWords(),
    ]);
    settingsController.setSpellcheckInfo(spellInfo);
    settingsController.setCustomDictionaryWords(customWords);
    spellcheck.setSupported(spellInfo.supported, spellInfo.defaultLanguage);
  } catch {
    spellcheck.setSupported(false, null);
  }

  if (isTauriRuntime()) {
    await onSettingsChanged((settingsJson) => {
      settingsController.applyExternalSettingsJson(settingsJson);
    });

    await onSpellcheckDictionaryChanged((words) => {
      settingsController.setCustomDictionaryWords(words);
      spellcheck.recheckNow();
    });

    await onSpellcheckIgnoredChanged(() => {
      spellcheck.recheckNow();
    });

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

    await onReceiveMovedTab((payload) => {
      void openDetachedTabPayload(payload);
    });

    await onTabDragHover((hover) => {
      const inBar = tabBar.showExternalDropPreview(hover.clientX, hover.clientY);
      if (inBar) {
        tabDropOverlayEl.classList.add("hidden");
      } else {
        tabDropTitleEl.textContent = `Move "${hover.fileName}" to this window`;
        tabDropOverlayEl.classList.remove("hidden");
      }
    });

    await onTabDragLeave(() => {
      clearExternalTabDropUi();
    });

    const detachedTab = await takeDetachedTab();
    if (detachedTab) {
      await openDetachedTabPayload(detachedTab);
    } else {
      const initialFile = await getInitialFile();
      if (initialFile) {
        await loadFilesFromPaths([initialFile]);
      } else if (
        tabBar.count === 0 &&
        settingsController.current.openNewDocumentOnStartup
      ) {
        try {
          await createNewDocumentTab({ isStartupUntitled: true });
        } catch (err) {
          showToast(`Could not create new document: ${String(err)}`, true);
        }
      }
    }
  } else {
    wireBrowserFallbackDragDrop();
    if (
      tabBar.count === 0 &&
      settingsController.current.openNewDocumentOnStartup
    ) {
      try {
        await createNewDocumentTab({ isStartupUntitled: true });
      } catch (err) {
        showToast(`Could not create new document: ${String(err)}`, true);
      }
    }
  }

  if (tabBar.count === 0) {
    showWelcomeScreen();
  }
}

void bootstrap();
