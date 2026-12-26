import "katex/dist/katex.min.css";
import "./styles/fluent.css";
import "./styles/markdown.css";

import {
  getInitialFile,
  getPlatformInfo,
  isTauriRuntime,
  onNativeFileDrop,
  onSingleInstanceOpenFile,
  openMarkdownFile,
  pickMarkdownFilePath,
  renderMarkdownPreview,
  wireWindowControls,
  type RenderedDocument,
} from "./ts/bridge";
import { hydrateDocument, renderMermaidDiagrams } from "./ts/hydrator";
import { SAMPLE_FILE_NAME, SAMPLE_MARKDOWN } from "./ts/sample";
import { ThemeController } from "./ts/theme";

const MARKDOWN_EXT_RE = /\.(md|markdown|mdown|mkd|mkdn|mdx|txt)$/i;

const titlebarEl = document.getElementById("titlebar") as HTMLElement;
const docFilenameEl = document.getElementById("doc-filename") as HTMLElement;
const docMetaEl = document.getElementById("doc-meta") as HTMLElement;
const docPathEl = document.getElementById("doc-path") as HTMLElement;
const viewportEl = document.getElementById("viewport") as HTMLElement;
const welcomeScreenEl = document.getElementById("welcome-screen") as HTMLElement;
const documentShellEl = document.getElementById("document-shell") as HTMLElement;
const markdownBodyEl = document.getElementById("markdown-body") as HTMLElement;
const dropOverlayEl = document.getElementById("drop-overlay") as HTMLElement;
const toastEl = document.getElementById("toast") as HTMLElement;

const openBtn = document.getElementById("btn-open") as HTMLButtonElement;
const welcomeOpenBtn = document.getElementById("btn-welcome-open") as HTMLButtonElement;
const welcomeSampleBtn = document.getElementById("btn-welcome-sample") as HTMLButtonElement;
const homeBtn = document.getElementById("btn-home") as HTMLButtonElement;

const winMinBtn = document.getElementById("win-min") as HTMLButtonElement;
const winMaxBtn = document.getElementById("win-max") as HTMLButtonElement;
const winCloseBtn = document.getElementById("win-close") as HTMLButtonElement;
const iconMaximize = document.getElementById("icon-maximize") as unknown as SVGElement;
const iconRestore = document.getElementById("icon-restore") as unknown as SVGElement;

const themeButtons = document.querySelectorAll<HTMLButtonElement>(".theme-btn");

let toastTimer: number | null = null;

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

async function displayDocument(doc: RenderedDocument): Promise<void> {
  docFilenameEl.textContent = doc.fileName;
  document.title = `${doc.title} — Markdown Reader`;

  if (doc.wordCount > 0) {
    const mins = Math.max(1, doc.readingTimeMinutes);
    docMetaEl.textContent = `${doc.wordCount.toLocaleString()} words · ${mins} min read`;
    docMetaEl.classList.remove("hidden");
  } else {
    docMetaEl.classList.add("hidden");
  }

  docPathEl.textContent = doc.filePath ?? "Built-in Sample Document";
  docPathEl.title = doc.filePath ?? "Built-in Sample Document";

  welcomeScreenEl.classList.add("hidden");
  documentShellEl.classList.remove("hidden");

  markdownBodyEl.innerHTML = doc.html;
  viewportEl.scrollTop = 0;

  await hydrateDocument(markdownBodyEl, themeController.effectiveTheme, {
    onOpenLocalMarkdown: (fullPath) => {
      void loadFileFromPath(fullPath);
    },
    onError: (msg) => showToast(msg, true),
  });
}

function showWelcomeScreen(): void {
  documentShellEl.classList.add("hidden");
  welcomeScreenEl.classList.remove("hidden");
  docFilenameEl.textContent = "Markdown Reader";
  docMetaEl.classList.add("hidden");
  document.title = "Markdown Reader";
  viewportEl.scrollTop = 0;
}

async function loadFileFromPath(filePath: string): Promise<void> {
  try {
    const doc = await openMarkdownFile(filePath);
    await displayDocument(doc);
  } catch (err) {
    showToast(String(err), true);
  }
}

async function loadSampleDocument(): Promise<void> {
  try {
    const doc = await renderMarkdownPreview(SAMPLE_MARKDOWN, SAMPLE_FILE_NAME);
    await displayDocument(doc);
  } catch (err) {
    showToast(`Could not load sample document: ${String(err)}`, true);
  }
}

async function triggerOpenFileDialog(): Promise<void> {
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
    await displayDocument(doc);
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
    const text = await file.text();
    const doc = await renderMarkdownPreview(text, file.name);
    await displayDocument(doc);
  });
}

async function bootstrap(): Promise<void> {
  // Subtle titlebar divider when content scrolls underneath
  viewportEl.addEventListener("scroll", () => {
    titlebarEl.classList.toggle("scrolled", viewportEl.scrollTop > 4);
  });

  openBtn.addEventListener("click", () => {
    void triggerOpenFileDialog();
  });

  welcomeOpenBtn.addEventListener("click", () => {
    void triggerOpenFileDialog();
  });

  welcomeSampleBtn.addEventListener("click", () => {
    void loadSampleDocument();
  });

  homeBtn.addEventListener("click", () => {
    showWelcomeScreen();
  });

  // Global keyboard shortcut: Ctrl+O to open file
  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
      event.preventDefault();
      void triggerOpenFileDialog();
    }
  });

  await wireWindowControls(
    winMinBtn,
    winMaxBtn,
    winCloseBtn,
    iconMaximize,
    iconRestore
  );

  const platform = await getPlatformInfo();
  document.documentElement.classList.toggle("mica-active", platform.micaActive);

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
        void loadFileFromPath(mdPath);
      },
    });

    await onSingleInstanceOpenFile((filePath) => {
      void loadFileFromPath(filePath);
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
