import {
  checkSpelling,
  type SpellErrorItem,
} from "./bridge";

export interface SpellcheckDomElements {
  textarea: HTMLTextAreaElement;
  backdrop: HTMLElement;
  highlights: HTMLElement;
  statusBtn: HTMLButtonElement;
}

export interface SpellcheckCallbacks {
  onCursorChanged: () => void;
  onNotify: (message: string, isError?: boolean) => void;
  onCancelSmoothScroll?: () => void;
}

export interface SpellErrorHit {
  error: SpellErrorItem;
  rect: DOMRect | null;
}

const CHECK_DEBOUNCE_MS = 280;

export class SpellcheckController {
  private els: SpellcheckDomElements;
  private callbacks: SpellcheckCallbacks;

  private enabled = true;
  private language = "system";
  private ignoreMarkdown = true;
  private active = false;
  private supported = true;
  private activeLanguageTag: string | null = null;

  private lastText = "";
  private errors: SpellErrorItem[] = [];
  private truncated = false;
  private debounceTimer: number | null = null;
  private checkSeq = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(els: SpellcheckDomElements, callbacks: SpellcheckCallbacks) {
    this.els = els;
    this.callbacks = callbacks;
    this.lastText = els.textarea.value;
    this.wireEvents();
    this.syncGeometry();
    this.updateStatusBadge();
  }

  get issueCount(): number {
    return this.errors.length;
  }

  get isSupported(): boolean {
    return this.supported;
  }

  get activeLanguage(): string | null {
    return this.activeLanguageTag;
  }

  setSupported(supported: boolean, defaultLanguage?: string | null): void {
    this.supported = supported;
    if (defaultLanguage !== undefined && !this.activeLanguageTag) {
      this.activeLanguageTag = defaultLanguage;
    }
    if (!supported) {
      this.clearHighlights();
    }
    this.updateStatusBadge();
  }

  setConfig(options: {
    enabled: boolean;
    language: string;
    ignoreMarkdown: boolean;
  }): void {
    const changed =
      this.enabled !== options.enabled ||
      this.language !== options.language ||
      this.ignoreMarkdown !== options.ignoreMarkdown;

    this.enabled = options.enabled;
    this.language = options.language;
    this.ignoreMarkdown = options.ignoreMarkdown;

    if (!this.enabled) {
      this.cancelPendingCheck();
      this.errors = [];
      this.truncated = false;
      this.clearHighlights();
      this.updateStatusBadge();
      return;
    }

    if (changed) {
      if (this.active) {
        this.recheckNow();
      } else {
        this.updateStatusBadge();
      }
    }
  }

  setActive(active: boolean): void {
    if (this.active === active) {
      if (active) {
        this.syncGeometry();
      }
      return;
    }
    this.active = active;
    if (!active) {
      this.cancelPendingCheck();
      this.clearHighlights();
      this.updateStatusBadge();
      return;
    }
    this.lastText = this.els.textarea.value;
    this.syncGeometry();
    this.updateStatusBadge();
    if (this.enabled) {
      this.recheckNow();
    }
  }

  resetForDocument(text: string): void {
    this.cancelPendingCheck();
    this.lastText = text;
    this.errors = [];
    this.truncated = false;
    this.clearHighlights();
    this.syncGeometry();
    this.updateStatusBadge();
    if (this.active && this.enabled) {
      this.recheckNow();
    }
  }

  recheckNow(): void {
    this.cancelPendingCheck();
    if (!this.enabled || !this.active || !this.supported) {
      return;
    }
    void this.runCheck();
  }

  syncGeometry(): void {
    const width = this.els.textarea.clientWidth;
    if (width > 0) {
      this.els.highlights.style.width = `${width}px`;
    } else {
      this.els.highlights.style.width = "100%";
    }
    this.syncScroll();
  }

  syncScroll(): void {
    const { textarea, highlights } = this.els;
    highlights.style.transform = `translate3d(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px, 0)`;
  }

  findErrorAtPoint(clientX: number, clientY: number): SpellErrorHit | null {
    if (!this.enabled || !this.active || !this.supported || this.errors.length === 0) {
      return null;
    }
    const marks = this.els.highlights.querySelectorAll<HTMLElement>("mark.spell-error");
    for (const mark of marks) {
      const idx = Number.parseInt(mark.dataset.spellIndex ?? "", 10);
      if (!Number.isFinite(idx) || idx < 0 || idx >= this.errors.length) {
        continue;
      }
      const rects = mark.getClientRects();
      for (const rect of Array.from(rects)) {
        if (
          clientX >= rect.left - 1 &&
          clientX <= rect.right + 1 &&
          clientY >= rect.top - 2 &&
          clientY <= rect.bottom + 3
        ) {
          return { error: this.errors[idx], rect };
        }
      }
    }
    return null;
  }

  findErrorAtCaret(): SpellErrorHit | null {
    if (!this.enabled || !this.active || !this.supported || this.errors.length === 0) {
      return null;
    }
    const selStart = this.els.textarea.selectionStart ?? 0;
    const selEnd = this.els.textarea.selectionEnd ?? selStart;
    for (let i = 0; i < this.errors.length; i += 1) {
      const err = this.errors[i];
      const end = err.start + err.length;
      if (err.start <= selEnd && end >= selStart) {
        const mark = this.els.highlights.querySelector<HTMLElement>(
          `mark.spell-error[data-spell-index="${i}"]`
        );
        const rect = mark ? mark.getBoundingClientRect() : null;
        return { error: err, rect };
      }
    }
    return null;
  }

  /**
   * Replaces `[start, end)` using `execCommand("insertText")` so Chromium/WebView2's
   * native Undo (`Ctrl+Z`) stack stays intact, falling back to `setRangeText`.
   */
  replaceRange(start: number, end: number, replacement: string): void {
    const el = this.els.textarea;
    const savedScrollTop = el.scrollTop;
    const savedScrollLeft = el.scrollLeft;
    const before = el.value;
    const safeStart = Math.max(0, Math.min(start, before.length));
    const safeEnd = Math.max(safeStart, Math.min(end, before.length));

    el.focus({ preventScroll: true });
    el.setSelectionRange(safeStart, safeEnd);

    let applied = false;
    try {
      applied = document.execCommand("insertText", false, replacement);
    } catch {
      applied = false;
    }

    if (!applied && el.value === before) {
      el.setRangeText(replacement, safeStart, safeEnd, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }

    // Preserve scroll position when replacing an already visible word.
    el.scrollTop = savedScrollTop;
    el.scrollLeft = savedScrollLeft;
    this.syncScroll();
    this.callbacks.onCursorChanged();
  }

  deleteRepeatedWord(err: SpellErrorItem): void {
    const text = this.els.textarea.value;
    let start = err.start;
    let end = err.start + err.length;

    const prevChar = start > 0 ? text[start - 1] : "";
    const nextChar = end < text.length ? text[end] : "";
    if (prevChar === " " && (nextChar === "" || /[\s.,;:!?)]/.test(nextChar))) {
      start -= 1;
    } else if (nextChar === " ") {
      end += 1;
    }
    this.replaceRange(start, end, "");
  }

  jumpToNextError(backwards = false): boolean {
    if (!this.enabled || !this.active || !this.supported || this.errors.length === 0) {
      return false;
    }
    const el = this.els.textarea;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? selStart;

    let targetIdx = -1;
    if (backwards) {
      for (let i = this.errors.length - 1; i >= 0; i -= 1) {
        if (this.errors[i].start + this.errors[i].length < selStart) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) {
        targetIdx = this.errors.length - 1;
      }
    } else {
      for (let i = 0; i < this.errors.length; i += 1) {
        if (this.errors[i].start > selEnd) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) {
        targetIdx = 0;
      }
    }

    const err = this.errors[targetIdx];
    el.focus({ preventScroll: true });
    el.setSelectionRange(err.start, err.start + err.length);

    const mark = this.els.highlights.querySelector<HTMLElement>(
      `mark.spell-error[data-spell-index="${targetIdx}"]`
    );
    if (mark) {
      const targetTop = Math.max(0, mark.offsetTop - el.clientHeight * 0.38);
      this.callbacks.onCancelSmoothScroll?.();
      el.scrollTo({ top: targetTop, behavior: "instant" });
      this.syncScroll();
    }

    this.callbacks.onCursorChanged();
    return true;
  }

  private wireEvents(): void {
    const { textarea, statusBtn } = this.els;

    textarea.addEventListener("scroll", () => {
      this.syncScroll();
    });

    textarea.addEventListener("input", () => {
      const nextText = textarea.value;
      if (this.enabled && this.active && this.supported) {
        this.shiftErrorsForEdit(this.lastText, nextText);
        this.lastText = nextText;
        this.renderHighlights();
        this.updateStatusBadge();
        this.scheduleCheck();
      } else {
        this.lastText = nextText;
        this.syncGeometry();
      }
    });

    statusBtn.addEventListener("click", () => {
      if (!this.enabled || !this.active || !this.supported) return;
      if (!this.jumpToNextError(false)) {
        this.callbacks.onNotify("No spelling issues found");
      }
    });

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.active) {
          this.syncGeometry();
        }
      });
      this.resizeObserver.observe(textarea);
    }
  }

  private shiftErrorsForEdit(prev: string, next: string): void {
    if (prev === next || this.errors.length === 0) {
      return;
    }

    let prefix = 0;
    const minLen = Math.min(prev.length, next.length);
    while (prefix < minLen && prev.charCodeAt(prefix) === next.charCodeAt(prefix)) {
      prefix += 1;
    }

    let prevSuffix = prev.length;
    let nextSuffix = next.length;
    while (
      prevSuffix > prefix &&
      nextSuffix > prefix &&
      prev.charCodeAt(prevSuffix - 1) === next.charCodeAt(nextSuffix - 1)
    ) {
      prevSuffix -= 1;
      nextSuffix -= 1;
    }

    const delta = next.length - prev.length;
    const shifted: SpellErrorItem[] = [];

    for (const err of this.errors) {
      const errEnd = err.start + err.length;
      if (errEnd < prefix) {
        shifted.push(err);
      } else if (err.start > prevSuffix) {
        const nextStart = err.start + delta;
        if (nextStart >= 0 && nextStart + err.length <= next.length) {
          shifted.push({ ...err, start: nextStart });
        }
      }
      // Errors overlapping or touching the active edit region are dropped until re-checked.
    }

    this.errors = shifted;
  }

  private scheduleCheck(): void {
    this.cancelPendingCheck();
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      void this.runCheck();
    }, CHECK_DEBOUNCE_MS);
  }

  private cancelPendingCheck(): void {
    this.checkSeq += 1;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private async runCheck(): Promise<void> {
    if (!this.enabled || !this.active) {
      return;
    }
    const text = this.els.textarea.value;
    const seq = ++this.checkSeq;
    try {
      const result = await checkSpelling(text, this.language, this.ignoreMarkdown);
      if (seq !== this.checkSeq || !this.enabled || !this.active) {
        return;
      }
      this.supported = result.supported;
      this.activeLanguageTag = result.activeLanguage;
      if (!result.supported) {
        this.errors = [];
        this.truncated = false;
        this.clearHighlights();
        this.updateStatusBadge();
        return;
      }
      if (this.els.textarea.value !== text) {
        // User typed while check was in flight; schedule a fresh pass.
        this.scheduleCheck();
        return;
      }
      this.lastText = text;
      this.errors = result.errors;
      this.truncated = result.truncated;
      this.renderHighlights();
      this.updateStatusBadge();
    } catch {
      if (seq === this.checkSeq) {
        this.clearHighlights();
        this.updateStatusBadge();
      }
    }
  }

  private clearHighlights(): void {
    this.els.highlights.textContent = "";
  }

  private renderHighlights(): void {
    const { highlights } = this.els;
    if (!this.enabled || !this.active || !this.supported || this.errors.length === 0) {
      highlights.textContent = "";
      this.syncGeometry();
      return;
    }

    const text = this.lastText;
    const fragment = document.createDocumentFragment();
    let cursor = 0;

    for (let i = 0; i < this.errors.length; i += 1) {
      const err = this.errors[i];
      const start = Math.max(cursor, err.start);
      const end = Math.min(text.length, err.start + err.length);
      if (end <= start || start !== err.start) {
        continue;
      }
      if (start > cursor) {
        fragment.appendChild(document.createTextNode(text.slice(cursor, start)));
      }
      const mark = document.createElement("mark");
      mark.className =
        err.action === "delete"
          ? "spell-error spell-error-delete"
          : "spell-error";
      mark.dataset.spellIndex = String(i);
      mark.textContent = text.slice(start, end);
      fragment.appendChild(mark);
      cursor = end;
    }

    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }
    if (text.endsWith("\n")) {
      fragment.appendChild(document.createTextNode("\u200b"));
    }

    highlights.replaceChildren(fragment);
    this.syncGeometry();
  }

  private updateStatusBadge(): void {
    const { statusBtn } = this.els;
    const show = this.enabled && this.active && this.supported;
    statusBtn.classList.toggle("hidden", !show);
    if (!show) {
      return;
    }

    const count = this.errors.length;
    const langSuffix = this.activeLanguageTag ? ` · ${this.activeLanguageTag}` : "";
    statusBtn.classList.toggle("has-issues", count > 0);
    statusBtn.classList.toggle("is-clean", count === 0);

    if (count === 0) {
      statusBtn.textContent = `No issues${langSuffix}`;
      statusBtn.title = "Spellcheck active — no issues found";
      statusBtn.setAttribute("aria-label", `Spellcheck: no issues${langSuffix}`);
    } else {
      const label = this.truncated
        ? `${count.toLocaleString()}+ issues`
        : count === 1
          ? "1 issue"
          : `${count.toLocaleString()} issues`;
      statusBtn.textContent = `${label}${langSuffix}`;
      statusBtn.title = `${label} — click or press F7 to jump to next spelling issue`;
      statusBtn.setAttribute("aria-label", `Spellcheck: ${label}${langSuffix}. Click to jump to next.`);
    }
  }
}
