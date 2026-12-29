export type ViewMode = "read" | "split" | "edit";

export interface EditorCallbacks {
  onLiveContentChange: (content: string) => void;
  onBeforeModeChange?: (currentMode: ViewMode, nextMode: ViewMode) => void;
  onModeChanged: (mode: ViewMode, previousMode: ViewMode, isUserSwitch: boolean) => void;
  onDirtyStateChanged: (isDirty: boolean) => void;
}

export interface EditorDomElements {
  modeSwitcher: HTMLElement;
  modeButtons: NodeListOf<HTMLButtonElement>;
  documentShell: HTMLElement;
  workspaceGrid: HTMLElement;
  editorPane: HTMLElement;
  splitResizer: HTMLElement;
  previewPane: HTMLElement;
  textarea: HTMLTextAreaElement;
  cursorStatus: HTMLElement;
  dirtyDot: HTMLElement;
  saveBtn: HTMLButtonElement;
}

export class EditorController {
  private els: EditorDomElements;
  private callbacks: EditorCallbacks;
  private viewMode: ViewMode = "read";
  private savedContent = "";
  private currentContent = "";
  private filePath: string | null = null;
  private fileName = "Untitled.md";
  private debounceTimer: number | null = null;
  private hasDocument = false;
  private lastReportedDirty: boolean | null = null;
  private lastReportedDocKey = "";

  constructor(els: EditorDomElements, callbacks: EditorCallbacks) {
    this.els = els;
    this.callbacks = callbacks;
    this.wireEvents();
  }

  get mode(): ViewMode {
    return this.viewMode;
  }

  get isDirty(): boolean {
    return this.hasDocument && this.currentContent !== this.savedContent;
  }

  get content(): string {
    return this.currentContent;
  }

  get activeFilePath(): string | null {
    return this.filePath;
  }

  get activeFileName(): string {
    return this.fileName;
  }

  get isOpen(): boolean {
    return this.hasDocument;
  }

  loadDocument(options: {
    filePath: string | null;
    fileName: string;
    rawMarkdown: string;
    savedMarkdown?: string;
    initialMode?: ViewMode;
  }): void {
    this.clearDebounce();
    this.hasDocument = true;
    this.filePath = options.filePath;
    this.fileName = options.fileName;
    this.savedContent = options.savedMarkdown ?? options.rawMarkdown;
    this.currentContent = options.rawMarkdown;
    this.els.textarea.value = options.rawMarkdown;

    this.els.modeSwitcher.classList.remove("hidden");
    this.setMode(options.initialMode ?? "read", false);
    this.syncDirtyUi(true);
    this.updateCursorStatus();
  }

  markSaved(filePath: string, fileName: string): void {
    this.filePath = filePath;
    this.fileName = fileName;
    this.savedContent = this.currentContent;
    this.syncDirtyUi(true);
  }

  closeDocument(): void {
    this.clearDebounce();
    this.hasDocument = false;
    this.filePath = null;
    this.fileName = "Untitled.md";
    this.savedContent = "";
    this.currentContent = "";
    this.els.textarea.value = "";
    this.els.modeSwitcher.classList.add("hidden");
    this.setMode("read", false);
    this.syncDirtyUi(true);
  }

  setMode(next: ViewMode, triggerRenderIfLeavingEdit = true): void {
    const previous = this.viewMode;
    if (triggerRenderIfLeavingEdit && next === previous) {
      return;
    }

    if (triggerRenderIfLeavingEdit && previous !== next) {
      this.callbacks.onBeforeModeChange?.(previous, next);
    }

    this.viewMode = next;

    this.els.modeButtons.forEach((btn) => {
      const active = btn.dataset.viewMode === next;
      btn.setAttribute("aria-pressed", String(active));
    });

    this.els.documentShell.classList.toggle("is-split", next === "split");
    this.els.workspaceGrid.classList.remove("mode-read", "mode-split", "mode-edit");
    this.els.workspaceGrid.classList.add(`mode-${next}`);

    this.els.editorPane.classList.toggle("hidden", next === "read");
    this.els.splitResizer.classList.toggle("hidden", next !== "split");
    this.els.previewPane.classList.toggle("hidden", next === "edit");

    if (next === "split" || next === "edit") {
      this.updateCursorStatus();
      this.els.textarea.focus({ preventScroll: true });
    }

    if (
      triggerRenderIfLeavingEdit &&
      previous === "edit" &&
      (next === "read" || next === "split")
    ) {
      this.clearDebounce();
      this.callbacks.onLiveContentChange(this.currentContent);
    }

    this.callbacks.onModeChanged(next, previous, triggerRenderIfLeavingEdit);
  }

  toggleReadEdit(): void {
    if (!this.hasDocument) return;
    this.setMode(this.viewMode === "read" ? "edit" : "read");
  }

  refreshCursorStatus(): void {
    this.updateCursorStatus();
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private syncDirtyUi(forceNotify = false): void {
    const dirty = this.isDirty;
    this.els.dirtyDot.classList.toggle("hidden", !dirty);
    this.els.saveBtn.disabled = !dirty;

    const docKey = `${this.hasDocument ? 1 : 0}|${this.filePath ?? ""}|${this.fileName}`;
    if (
      forceNotify ||
      dirty !== this.lastReportedDirty ||
      docKey !== this.lastReportedDocKey
    ) {
      this.lastReportedDirty = dirty;
      this.lastReportedDocKey = docKey;
      this.callbacks.onDirtyStateChanged(dirty);
    }
  }

  private updateCursorStatus(): void {
    const text = this.els.textarea.value;
    const pos = Math.min(text.length, this.els.textarea.selectionStart ?? 0);
    let line = 1;
    let lastNewlineIdx = -1;
    for (let i = 0; i < pos; i += 1) {
      if (text.charCodeAt(i) === 10) {
        line += 1;
        lastNewlineIdx = i;
      }
    }
    const col = pos - lastNewlineIdx;
    const chars = text.length;
    this.els.cursorStatus.textContent = `Ln ${line}, Col ${col} · ${chars.toLocaleString()} chars`;
  }

  private wireEvents(): void {
    this.els.modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.viewMode as ViewMode | undefined;
        if (next && this.hasDocument) {
          this.setMode(next);
        }
      });
    });

    this.els.textarea.addEventListener("input", () => {
      this.currentContent = this.els.textarea.value;
      this.syncDirtyUi();
      this.updateCursorStatus();

      if (this.viewMode === "split") {
        this.clearDebounce();
        this.debounceTimer = window.setTimeout(() => {
          this.debounceTimer = null;
          this.callbacks.onLiveContentChange(this.currentContent);
        }, 160);
      }
    });

    this.els.textarea.addEventListener("keyup", () => this.updateCursorStatus());
    this.els.textarea.addEventListener("click", () => this.updateCursorStatus());

    // Soft 2-space Tab indentation inside the Markdown editor
    this.els.textarea.addEventListener("keydown", (event) => {
      if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const el = this.els.textarea;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const value = el.value;
        el.value = `${value.slice(0, start)}  ${value.slice(end)}`;
        el.selectionStart = el.selectionEnd = start + 2;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
  }
}
