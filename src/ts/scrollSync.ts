import type { SmoothScrollController } from "./smoothScroll";

interface ScrollAnchor {
  editorY: number;
  previewY: number;
}

interface PreviewLineAnchor {
  line: number;
  previewY: number;
}

export interface DocumentScrollPosition {
  line: number;
  fraction: number;
}

export interface SplitScrollSyncElements {
  editor: HTMLTextAreaElement;
  preview: HTMLElement;
  markdownBody: HTMLElement;
  smoothScroll: SmoothScrollController;
}

const MAX_MIRROR_LINES = 5000;
const LEADER_RELEASE_MS = 140;

function parseStartLine(sourcepos: string | null): number | null {
  if (!sourcepos) return null;
  const colonIdx = sourcepos.indexOf(":");
  if (colonIdx <= 0) return null;
  const line = Number.parseInt(sourcepos.slice(0, colonIdx), 10);
  return Number.isFinite(line) && line >= 1 ? line : null;
}

/**
 * Bidirectional, line-accurate synchronized scrolling for Split View.
 * Uses Comrak `data-sourcepos` block anchors mapped to wrapped textarea line offsets
 * via a cached offscreen mirror, degrading gracefully to proportional sync when needed.
 */
export class SplitScrollSyncController {
  private els: SplitScrollSyncElements;
  private enabled = true;
  private active = false;

  private leader: "editor" | "preview" | null = null;
  private leaderTimer: number | null = null;
  private suppressedUntil = 0;

  private lineTops: number[] = [];
  private lineTopsDirty = true;
  private lastMirrorText = "";
  private lastMirrorWidth = -1;
  private lastMirrorStyleKey = "";
  private anchors: ScrollAnchor[] = [];
  private anchorsDirty = true;

  private mirrorEl: HTMLDivElement | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(els: SplitScrollSyncElements) {
    this.els = els;
    this.wireEvents();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearLeader();
    }
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.invalidateAll();
    } else {
      this.clearLeader();
    }
  }

  suppressFor(ms = 100): void {
    this.suppressedUntil = performance.now() + ms;
    this.clearLeader();
  }

  invalidateEditor(): void {
    this.lineTopsDirty = true;
    this.anchorsDirty = true;
  }

  invalidatePreview(): void {
    this.anchorsDirty = true;
    // Re-invalidate once lazy images finish loading and shift preview heights
    const images = this.els.markdownBody.querySelectorAll<HTMLImageElement>("img");
    for (const img of images) {
      if (!img.complete) {
        img.addEventListener(
          "load",
          () => {
            this.anchorsDirty = true;
          },
          { once: true }
        );
      }
    }
  }

  invalidateAll(): void {
    this.lineTopsDirty = true;
    this.anchorsDirty = true;
  }

  /**
   * Immediately aligns the follower pane to the specified source pane's current position.
   */
  syncFrom(source: "editor" | "preview"): void {
    if (!this.enabled || !this.active) return;
    this.anchorsDirty = true;
    this.claimLeader(source);
    if (source === "editor") {
      this.applyEditorToPreview();
    } else {
      this.applyPreviewToEditor();
    }
  }

  /**
   * Captures the current source line & scroll fraction visible at the top of a preview
   * scroll container (`viewportEl` in Read mode, or `previewPaneEl` in Split mode).
   */
  getLineAtPreviewScroll(previewContainer: HTMLElement): DocumentScrollPosition {
    const maxScroll = Math.max(
      0,
      previewContainer.scrollHeight - previewContainer.clientHeight
    );
    const scrollTop = Math.max(0, Math.min(previewContainer.scrollTop, maxScroll));
    const fraction = maxScroll > 0 ? scrollTop / maxScroll : 0;

    const totalLines = this.getEditorLineCount();
    const anchors = this.buildPreviewLineAnchors(previewContainer, maxScroll, totalLines);
    if (anchors.length < 2 || maxScroll <= 0) {
      return { line: 1, fraction };
    }

    if (scrollTop <= anchors[0].previewY) {
      return { line: anchors[0].line, fraction };
    }
    const last = anchors[anchors.length - 1];
    if (scrollTop >= last.previewY) {
      return { line: last.line, fraction };
    }

    let lo = 0;
    let hi = anchors.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (anchors[mid].previewY <= scrollTop) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const a = anchors[lo];
    const b = anchors[hi];
    const span = b.previewY - a.previewY;
    const t = span > 0 ? (scrollTop - a.previewY) / span : 0;
    return {
      line: a.line + t * (b.line - a.line),
      fraction,
    };
  }

  /**
   * Captures the current source line & scroll fraction visible at the top of the editor textarea.
   */
  getLineAtEditorScroll(): DocumentScrollPosition {
    const { editor } = this.els;
    const maxScroll = Math.max(0, editor.scrollHeight - editor.clientHeight);
    const scrollTop = Math.max(0, Math.min(editor.scrollTop, maxScroll));
    const fraction = maxScroll > 0 ? scrollTop / maxScroll : 0;

    if (maxScroll <= 0 || editor.clientWidth <= 0) {
      return { line: 1, fraction };
    }

    this.ensureLineTops();
    const tops = this.lineTops;
    const totalLines = tops.length;
    if (totalLines <= 1) {
      return { line: 1, fraction };
    }

    if (scrollTop >= maxScroll - 0.5) {
      return { line: totalLines, fraction: 1 };
    }

    // Binary search for the line whose wrapped offset is <= scrollTop
    let lo = 0;
    let hi = totalLines - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (tops[mid] <= scrollTop) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const aY = tops[lo];
    const bY = tops[hi];
    const span = bY - aY;
    const t = span > 0 ? Math.max(0, Math.min(1, (scrollTop - aY) / span)) : 0;
    return {
      line: lo + 1 + t,
      fraction,
    };
  }

  /**
   * Scrolls the editor textarea so the given source line is aligned at the top of the pane.
   */
  scrollEditorToLine(pos: DocumentScrollPosition): void {
    const { editor, smoothScroll } = this.els;
    const maxScroll = Math.max(0, editor.scrollHeight - editor.clientHeight);
    if (maxScroll <= 0) {
      smoothScroll.cancel(editor);
      editor.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    let target = pos.fraction * maxScroll;

    if (editor.clientWidth > 0) {
      this.anchorsDirty = true;
      this.ensureLineTops();
      const tops = this.lineTops;
      const totalLines = tops.length;
      if (totalLines > 1) {
        if (pos.line <= 1) {
          target = 0;
        } else if (pos.line >= totalLines) {
          target = maxScroll;
        } else {
          const idx = Math.max(0, Math.min(totalLines - 2, Math.floor(pos.line) - 1));
          const frac = Math.max(0, Math.min(1, pos.line - (idx + 1)));
          const aY = tops[idx];
          const bY = tops[idx + 1];
          target = Math.max(0, Math.min(maxScroll, aY + frac * (bY - aY)));
        }
      }
    }

    smoothScroll.cancel(editor);
    editor.scrollTo({ top: target, behavior: "instant" });
  }

  /**
   * Scrolls a preview container (`viewportEl` or `previewPaneEl`) so the given source line
   * is aligned at the top of the reading area.
   */
  scrollPreviewToLine(
    previewContainer: HTMLElement,
    pos: DocumentScrollPosition
  ): void {
    const { smoothScroll } = this.els;
    const maxScroll = Math.max(
      0,
      previewContainer.scrollHeight - previewContainer.clientHeight
    );
    if (maxScroll <= 0) {
      smoothScroll.cancel(previewContainer);
      previewContainer.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    const totalLines = this.getEditorLineCount();
    const anchors = this.buildPreviewLineAnchors(previewContainer, maxScroll, totalLines);
    let target = pos.fraction * maxScroll;

    if (anchors.length >= 2) {
      if (pos.line <= anchors[0].line) {
        target = anchors[0].previewY;
      } else {
        const last = anchors[anchors.length - 1];
        if (pos.line >= last.line) {
          target = last.previewY;
        } else {
          let lo = 0;
          let hi = anchors.length - 1;
          while (lo + 1 < hi) {
            const mid = (lo + hi) >> 1;
            if (anchors[mid].line <= pos.line) {
              lo = mid;
            } else {
              hi = mid;
            }
          }
          const a = anchors[lo];
          const b = anchors[hi];
          const span = b.line - a.line;
          const t = span > 0 ? (pos.line - a.line) / span : 0;
          target = Math.max(
            0,
            Math.min(maxScroll, a.previewY + t * (b.previewY - a.previewY))
          );
        }
      }
    }

    smoothScroll.cancel(previewContainer);
    previewContainer.scrollTo({ top: target, behavior: "instant" });
  }

  private getEditorLineCount(): number {
    const val = this.els.editor.value;
    if (!val) return 1;
    let count = 1;
    for (let i = 0; i < val.length; i += 1) {
      if (val.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }

  private collectSourceposOffsets(
    container: HTMLElement,
    totalLines: number
  ): Map<number, number> {
    const { markdownBody } = this.els;
    const containerRect = container.getBoundingClientRect();
    const lineToPreviewY = new Map<number, number>();
    if (containerRect.height === 0 && containerRect.width === 0) {
      return lineToPreviewY;
    }

    const bodyStyle = window.getComputedStyle(markdownBody);
    const bodyPaddingTop = Number.parseFloat(bodyStyle.paddingTop) || 0;
    const basePreviewOffset =
      markdownBody.getBoundingClientRect().top -
      containerRect.top +
      container.scrollTop +
      bodyPaddingTop;

    const elements = markdownBody.querySelectorAll<HTMLElement>("[data-sourcepos]");
    for (const el of elements) {
      const startLine = parseStartLine(el.getAttribute("data-sourcepos"));
      if (startLine === null || startLine > totalLines) continue;

      const rect = el.getBoundingClientRect();
      if (rect.height === 0 && rect.width === 0) continue;

      const previewY =
        rect.top - containerRect.top + container.scrollTop - basePreviewOffset;

      const existing = lineToPreviewY.get(startLine);
      if (existing === undefined || previewY < existing) {
        lineToPreviewY.set(startLine, previewY);
      }
    }

    return lineToPreviewY;
  }

  private buildPreviewLineAnchors(
    previewContainer: HTMLElement,
    maxPreviewScroll: number,
    totalLines: number
  ): PreviewLineAnchor[] {
    if (maxPreviewScroll <= 0 || totalLines <= 1) {
      return [
        { line: 1, previewY: 0 },
        { line: Math.max(1, totalLines), previewY: maxPreviewScroll },
      ];
    }

    const lineToPreviewY = this.collectSourceposOffsets(previewContainer, totalLines);
    const sortedLines = Array.from(lineToPreviewY.keys()).sort((a, b) => a - b);
    const anchors: PreviewLineAnchor[] = [{ line: 1, previewY: 0 }];

    for (const line of sortedLines) {
      const previewY = lineToPreviewY.get(line) ?? 0;
      if (line <= 1 || line >= totalLines) continue;
      if (previewY <= 0 || previewY >= maxPreviewScroll) continue;

      const prev = anchors[anchors.length - 1];
      if (line > prev.line && previewY > prev.previewY + 0.5) {
        anchors.push({ line, previewY });
      }
    }

    anchors.push({ line: totalLines, previewY: maxPreviewScroll });
    return anchors;
  }

  private clearLeader(): void {
    this.leader = null;
    if (this.leaderTimer !== null) {
      window.clearTimeout(this.leaderTimer);
      this.leaderTimer = null;
    }
  }

  private claimLeader(pane: "editor" | "preview"): void {
    this.leader = pane;
    if (this.leaderTimer !== null) {
      window.clearTimeout(this.leaderTimer);
    }
    this.leaderTimer = window.setTimeout(() => {
      this.leader = null;
      this.leaderTimer = null;
    }, LEADER_RELEASE_MS);
  }

  private wireEvents(): void {
    const { editor, preview, markdownBody } = this.els;

    // Transfer scroll leadership immediately when the user interacts with a pane
    const claimEditor = () => {
      if (this.active && this.enabled) {
        this.claimLeader("editor");
      }
    };
    const claimPreview = () => {
      if (this.active && this.enabled) {
        this.claimLeader("preview");
      }
    };

    editor.addEventListener("wheel", claimEditor, { passive: true });
    editor.addEventListener("pointerdown", claimEditor, { passive: true });
    editor.addEventListener("touchstart", claimEditor, { passive: true });

    preview.addEventListener("wheel", claimPreview, { passive: true });
    preview.addEventListener("pointerdown", claimPreview, { passive: true });
    preview.addEventListener("touchstart", claimPreview, { passive: true });

    editor.addEventListener("scroll", () => {
      if (!this.active || !this.enabled) return;
      if (performance.now() < this.suppressedUntil) return;
      if (this.leader === "preview") return;
      this.claimLeader("editor");
      this.applyEditorToPreview();
    });

    preview.addEventListener("scroll", () => {
      if (!this.active || !this.enabled) return;
      if (performance.now() < this.suppressedUntil) return;
      if (this.leader === "editor") return;
      this.claimLeader("preview");
      this.applyPreviewToEditor();
    });

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.active) {
          this.invalidateAll();
        }
      });
      this.resizeObserver.observe(editor);
      this.resizeObserver.observe(preview);
      this.resizeObserver.observe(markdownBody);
    }
  }

  private getOrCreateMirror(): HTMLDivElement {
    if (this.mirrorEl) return this.mirrorEl;
    const div = document.createElement("div");
    div.setAttribute("aria-hidden", "true");
    div.style.position = "fixed";
    div.style.top = "-99999px";
    div.style.left = "-99999px";
    div.style.visibility = "hidden";
    div.style.pointerEvents = "none";
    div.style.whiteSpace = "pre-wrap";
    div.style.wordWrap = "break-word";
    div.style.overflowWrap = "break-word";
    div.style.boxSizing = "border-box";
    div.style.border = "0";
    div.style.margin = "0";
    document.body.appendChild(div);
    this.mirrorEl = div;
    return div;
  }

  private ensureLineTops(): void {
    const { editor } = this.els;
    const width = editor.clientWidth;
    const text = editor.value;

    if (
      !this.lineTopsDirty &&
      text === this.lastMirrorText &&
      width === this.lastMirrorWidth &&
      this.lineTops.length > 0
    ) {
      return;
    }

    this.lineTopsDirty = false;

    if (width <= 0) {
      this.lineTops = [0];
      this.lastMirrorText = "";
      this.lastMirrorWidth = -1;
      this.lastMirrorStyleKey = "";
      return;
    }

    const cs = window.getComputedStyle(editor);
    const styleKey = `${cs.fontFamily}|${cs.fontSize}|${cs.fontWeight}|${cs.lineHeight}|${cs.letterSpacing}|${cs.tabSize}|${cs.paddingTop}|${cs.paddingRight}|${cs.paddingBottom}|${cs.paddingLeft}`;

    if (
      text === this.lastMirrorText &&
      width === this.lastMirrorWidth &&
      styleKey === this.lastMirrorStyleKey &&
      this.lineTops.length > 0
    ) {
      return;
    }

    const lines = text.split("\n");
    const count = lines.length;
    if (count === 0) {
      this.lineTops = [0];
      this.lastMirrorText = text;
      this.lastMirrorWidth = width;
      this.lastMirrorStyleKey = styleKey;
      return;
    }

    const parsedLineHeight = Number.parseFloat(cs.lineHeight);
    const fontSize = Number.parseFloat(cs.fontSize) || 14;
    const fallbackLineHeight = Number.isFinite(parsedLineHeight)
      ? parsedLineHeight
      : fontSize * 1.68;

    // Fast uniform approximation for very large documents to keep layout snappy
    if (count > MAX_MIRROR_LINES) {
      const paddingTop = Number.parseFloat(cs.paddingTop) || 0;
      const paddingBottom = Number.parseFloat(cs.paddingBottom) || 0;
      const contentHeight = Math.max(
        1,
        editor.scrollHeight - paddingTop - paddingBottom
      );
      const step = contentHeight / count;
      const tops = new Array<number>(count);
      for (let i = 0; i < count; i += 1) {
        tops[i] = i * step;
      }
      this.lineTops = tops;
      this.lastMirrorText = text;
      this.lastMirrorWidth = width;
      this.lastMirrorStyleKey = styleKey;
      return;
    }

    const mirror = this.getOrCreateMirror();
    mirror.style.width = `${width}px`;
    mirror.style.fontFamily = cs.fontFamily;
    mirror.style.fontSize = cs.fontSize;
    mirror.style.fontWeight = cs.fontWeight;
    mirror.style.lineHeight = `${fallbackLineHeight}px`;
    mirror.style.letterSpacing = cs.letterSpacing;
    mirror.style.tabSize = cs.tabSize;
    mirror.style.paddingTop = cs.paddingTop;
    mirror.style.paddingRight = cs.paddingRight;
    mirror.style.paddingBottom = cs.paddingBottom;
    mirror.style.paddingLeft = cs.paddingLeft;

    const fragment = document.createDocumentFragment();
    const rowEls = new Array<HTMLDivElement>(count);
    for (let i = 0; i < count; i += 1) {
      const row = document.createElement("div");
      row.textContent = lines[i].length === 0 ? "\u200b" : lines[i];
      rowEls[i] = row;
      fragment.appendChild(row);
    }

    mirror.textContent = "";
    mirror.appendChild(fragment);

    const baseOffset = rowEls[0].offsetTop;
    const tops = new Array<number>(count);
    for (let i = 0; i < count; i += 1) {
      tops[i] = Math.max(0, rowEls[i].offsetTop - baseOffset);
    }
    this.lineTops = tops;
    this.lastMirrorText = text;
    this.lastMirrorWidth = width;
    this.lastMirrorStyleKey = styleKey;
  }

  private ensureAnchors(): void {
    if (!this.anchorsDirty && !this.lineTopsDirty) return;

    this.ensureLineTops();
    this.anchorsDirty = false;

    const { editor, preview } = this.els;
    const maxEditorScroll = Math.max(0, editor.scrollHeight - editor.clientHeight);
    const maxPreviewScroll = Math.max(0, preview.scrollHeight - preview.clientHeight);

    if (maxEditorScroll <= 0 || maxPreviewScroll <= 0) {
      this.anchors = [
        { editorY: 0, previewY: 0 },
        { editorY: maxEditorScroll, previewY: maxPreviewScroll },
      ];
      return;
    }

    const lineToPreviewY = this.collectSourceposOffsets(preview, this.lineTops.length);
    const sortedLines = Array.from(lineToPreviewY.keys()).sort((a, b) => a - b);
    const anchors: ScrollAnchor[] = [{ editorY: 0, previewY: 0 }];

    for (const line of sortedLines) {
      const editorY = this.lineTops[line - 1] ?? 0;
      const previewY = lineToPreviewY.get(line) ?? 0;

      if (editorY <= 0 || editorY >= maxEditorScroll) continue;
      if (previewY <= 0 || previewY >= maxPreviewScroll) continue;

      const prev = anchors[anchors.length - 1];
      if (editorY > prev.editorY + 0.5 && previewY > prev.previewY + 0.5) {
        anchors.push({ editorY, previewY });
      }
    }

    anchors.push({ editorY: maxEditorScroll, previewY: maxPreviewScroll });
    this.anchors = anchors;
  }

  private mapEditorToPreview(editorY: number): number {
    this.ensureAnchors();
    const anchors = this.anchors;
    if (anchors.length < 2) return 0;

    if (editorY <= anchors[0].editorY) return anchors[0].previewY;
    const last = anchors[anchors.length - 1];
    if (editorY >= last.editorY) return last.previewY;

    // Binary search for surrounding anchors
    let lo = 0;
    let hi = anchors.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (anchors[mid].editorY <= editorY) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const a = anchors[lo];
    const b = anchors[hi];
    const span = b.editorY - a.editorY;
    if (span <= 0) return a.previewY;
    const t = (editorY - a.editorY) / span;
    return a.previewY + t * (b.previewY - a.previewY);
  }

  private mapPreviewToEditor(previewY: number): number {
    this.ensureAnchors();
    const anchors = this.anchors;
    if (anchors.length < 2) return 0;

    if (previewY <= anchors[0].previewY) return anchors[0].editorY;
    const last = anchors[anchors.length - 1];
    if (previewY >= last.previewY) return last.editorY;

    let lo = 0;
    let hi = anchors.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (anchors[mid].previewY <= previewY) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const a = anchors[lo];
    const b = anchors[hi];
    const span = b.previewY - a.previewY;
    if (span <= 0) return a.editorY;
    const t = (previewY - a.previewY) / span;
    return a.editorY + t * (b.editorY - a.editorY);
  }

  private applyEditorToPreview(): void {
    const { editor, preview, smoothScroll } = this.els;
    const target = this.mapEditorToPreview(editor.scrollTop);
    if (Math.abs(preview.scrollTop - target) < 0.5) return;

    smoothScroll.cancel(preview);
    preview.scrollTo({ top: target, behavior: "instant" });
  }

  private applyPreviewToEditor(): void {
    const { editor, preview, smoothScroll } = this.els;
    const target = this.mapPreviewToEditor(preview.scrollTop);
    if (Math.abs(editor.scrollTop - target) < 0.5) return;

    smoothScroll.cancel(editor);
    editor.scrollTo({ top: target, behavior: "instant" });
  }
}
