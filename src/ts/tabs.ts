import { wireMiddleClickClose } from "./domUtils";
import type { ViewMode } from "./editor";

export interface DocumentTab {
  id: string;
  filePath: string | null;
  fileName: string;
  parentDir: string | null;
  baseId: string | null;
  title: string;
  rawMarkdown: string;
  savedMarkdown: string;
  html: string;
  wordCount: number;
  readingTimeMinutes: number;
  viewMode: ViewMode;
  previewScrollTop: number;
  editorScrollTop: number;
  isSample: boolean;
  isStartupUntitled?: boolean;
}

export interface TabDetachCoords {
  clientX: number;
  clientY: number;
  offsetX: number;
}

export interface TabContextMenuCoords {
  clientX: number;
  clientY: number;
}

export interface TabBarCallbacks {
  onSelectTab: (tab: DocumentTab) => void;
  onRequestCloseTab: (tab: DocumentTab) => void;
  onRequestCloseWelcomeTab?: () => void;
  onNewTab: () => void;
  onNewWindow?: () => void;
  onDetachTab?: (tab: DocumentTab, coords: TabDetachCoords) => void;
  onDragHoverMove?: (tab: DocumentTab) => Promise<{ label: string; title: string } | null>;
  onDragHoverEnd?: () => void;
  onDropDetachedTab?: (tab: DocumentTab, coords: TabDetachCoords) => void;
  onTabContextMenu?: (tab: DocumentTab, coords: TabContextMenuCoords) => void;
  onTabBarVisibilityChange?: (visible: boolean) => void;
}

export interface TabBarElements {
  bar: HTMLElement;
  list: HTMLElement;
  newTabBtn: HTMLButtonElement;
  newWindowBtn?: HTMLButtonElement;
  scrollLeftBtn?: HTMLButtonElement;
  scrollRightBtn?: HTMLButtonElement;
  dropIndicator?: HTMLElement;
}

export interface TabBarOptions {
  canDetach?: boolean;
  alwaysShowBar?: boolean;
  welcomeVisible?: boolean;
  canTransferSingleTab?: boolean;
}

interface TabSlotMetric {
  el: HTMLElement;
  contentLeft: number;
  width: number;
  contentCenter: number;
}

let nextTabId = 1;

const DRAG_START_THRESHOLD_PX = 5;
const DETACH_DOWN_THRESHOLD_PX = 52;
const DETACH_UP_THRESHOLD_PX = 50;
const DETACH_EDGE_THRESHOLD_PX = 24;
const REATTACH_DOWN_HYSTERESIS_PX = 28;
const REATTACH_UP_HYSTERESIS_PX = 24;
const AUTO_SCROLL_EDGE_PX = 36;
const AUTO_SCROLL_MAX_SPEED = 14;
const SETTLE_DURATION_MS = 155;

function normalizePathForCompare(p: string): string {
  return p.replace(/\\/g, "/").toLowerCase();
}

export class TabBarController {
  private els: TabBarElements;
  private callbacks: TabBarCallbacks;
  private canDetach: boolean;
  private alwaysShowBar: boolean;
  private welcomeVisible: boolean;
  private canTransferSingleTab: boolean;
  private tabs: DocumentTab[] = [];
  private activeId: string | null = null;
  private suppressNextClick = false;
  private isDragging = false;
  private pointerDownPending = false;
  private renderDeferred = false;
  private lastReportedVisible: boolean | null = null;
  private wheelTargetLeft = 0;
  private wheelRafId: number | null = null;
  private wheelLastTs = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    els: TabBarElements,
    callbacks: TabBarCallbacks,
    options: TabBarOptions = {}
  ) {
    this.els = els;
    this.callbacks = callbacks;
    this.canDetach = Boolean(options.canDetach);
    this.alwaysShowBar = Boolean(options.alwaysShowBar);
    this.welcomeVisible = Boolean(options.welcomeVisible);
    this.canTransferSingleTab = Boolean(options.canTransferSingleTab);

    // Suppress the native WebView browser context menu anywhere on the tab bar
    this.els.bar.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });

    this.els.newTabBtn.addEventListener("click", () => {
      this.callbacks.onNewTab();
    });

    this.els.newWindowBtn?.addEventListener("click", () => {
      this.callbacks.onNewWindow?.();
    });

    this.wireTabBarScrolling();
    this.render();
  }

  get allTabs(): readonly DocumentTab[] {
    return this.tabs;
  }

  get activeTab(): DocumentTab | null {
    if (!this.activeId) return null;
    return this.tabs.find((t) => t.id === this.activeId) ?? null;
  }

  get count(): number {
    return this.tabs.length;
  }

  get isBarVisible(): boolean {
    return this.alwaysShowBar || this.tabs.length > 1;
  }

  get isWelcomeTabVisible(): boolean {
    return this.tabs.length === 0 && this.isBarVisible && this.welcomeVisible;
  }

  setAlwaysShowBar(enabled: boolean): void {
    if (this.alwaysShowBar === enabled) return;
    this.alwaysShowBar = enabled;
    this.render();
  }

  setWelcomeVisible(visible: boolean): void {
    this.welcomeVisible = visible;
    this.render();
  }

  setCanTransferSingleTab(enabled: boolean): void {
    this.canTransferSingleTab = enabled;
  }

  getDropInsertIndex(clientX: number, clientY: number): number | null {
    if (!this.isBarVisible || this.tabs.length === 0) {
      return null;
    }
    const barRect = this.els.bar.getBoundingClientRect();
    if (clientY < barRect.top - 40 || clientY > barRect.bottom + 28) {
      return null;
    }
    const items = Array.from(
      this.els.list.querySelectorAll<HTMLElement>(".tab-item:not(.tab-item-welcome)")
    );
    for (let i = 0; i < items.length; i += 1) {
      const rect = items[i].getBoundingClientRect();
      if (clientX < rect.left + rect.width / 2) {
        return i;
      }
    }
    return items.length;
  }

  showExternalDropPreview(clientX: number, clientY: number): boolean {
    const insertIndex = this.getDropInsertIndex(clientX, clientY);
    if (insertIndex === null) {
      this.clearExternalDropPreview();
      return false;
    }

    this.els.bar.classList.add("is-external-drop-target");
    const indicator = this.els.dropIndicator;
    const strip = indicator?.parentElement;
    if (indicator && strip) {
      const stripRect = strip.getBoundingClientRect();
      const items = Array.from(
        this.els.list.querySelectorAll<HTMLElement>(".tab-item:not(.tab-item-welcome)")
      );
      let x = 0;
      if (items.length === 0) {
        x = 4;
      } else if (insertIndex < items.length) {
        x = items[insertIndex].getBoundingClientRect().left - stripRect.left - 2;
      } else {
        x =
          items[items.length - 1].getBoundingClientRect().right -
          stripRect.left +
          2;
      }
      const clampedX = Math.max(2, Math.min(stripRect.width - 2, x));
      indicator.style.left = `${clampedX}px`;
      indicator.classList.remove("hidden");
    }
    return true;
  }

  clearExternalDropPreview(): void {
    this.els.bar.classList.remove("is-external-drop-target");
    this.els.dropIndicator?.classList.add("hidden");
  }

  isTabDirty(tab: DocumentTab): boolean {
    return tab.rawMarkdown !== tab.savedMarkdown;
  }

  hasAnyDirtyTabs(): boolean {
    return this.tabs.some((t) => this.isTabDirty(t));
  }

  findByFilePath(filePath: string): DocumentTab | null {
    const target = normalizePathForCompare(filePath);
    return (
      this.tabs.find(
        (t) =>
          t.filePath !== null && normalizePathForCompare(t.filePath) === target
      ) ?? null
    );
  }

  findSampleTab(): DocumentTab | null {
    return this.tabs.find((t) => t.isSample) ?? null;
  }

  createTab(input: Omit<DocumentTab, "id">, insertIndex?: number): DocumentTab {
    const tab: DocumentTab = {
      ...input,
      id: `tab-${nextTabId++}`,
    };
    if (
      typeof insertIndex === "number" &&
      Number.isInteger(insertIndex) &&
      insertIndex >= 0 &&
      insertIndex <= this.tabs.length
    ) {
      this.tabs.splice(insertIndex, 0, tab);
    } else {
      this.tabs.push(tab);
    }
    this.activeId = tab.id;
    this.render();
    return tab;
  }

  replaceTab(tabId: string, input: Omit<DocumentTab, "id">): DocumentTab {
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) {
      return this.createTab(input);
    }
    const tab: DocumentTab = {
      ...input,
      id: `tab-${nextTabId++}`,
    };
    this.tabs[idx] = tab;
    this.activeId = tab.id;
    this.render();
    return tab;
  }

  setActiveId(tabId: string | null): void {
    this.activeId = tabId;
    if (this.trySyncActiveInPlace()) {
      return;
    }
    this.render();
  }

  removeTab(tabId: string): DocumentTab | null {
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return this.activeTab;

    this.tabs.splice(idx, 1);

    if (this.activeId === tabId) {
      if (this.tabs.length === 0) {
        this.activeId = null;
      } else {
        const nextIdx = Math.min(idx, this.tabs.length - 1);
        this.activeId = this.tabs[nextIdx].id;
      }
    }

    this.render();
    return this.activeTab;
  }

  reorderTab(fromIndex: number, toIndex: number): void {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.tabs.length ||
      toIndex >= this.tabs.length
    ) {
      return;
    }
    const [moved] = this.tabs.splice(fromIndex, 1);
    this.tabs.splice(toIndex, 0, moved);
  }

  cycleTab(delta: number): DocumentTab | null {
    if (this.tabs.length <= 1 || !this.activeId) {
      return this.activeTab;
    }
    const idx = this.tabs.findIndex((t) => t.id === this.activeId);
    if (idx === -1) return this.activeTab;
    const nextIdx = (idx + delta + this.tabs.length) % this.tabs.length;
    const nextTab = this.tabs[nextIdx];
    this.activeId = nextTab.id;
    if (!this.trySyncActiveInPlace()) {
      this.render();
    }
    return nextTab;
  }

  private syncVisibility(): void {
    const visible = this.isBarVisible;
    this.els.bar.classList.toggle("hidden", !visible);
    if (this.lastReportedVisible !== visible) {
      this.lastReportedVisible = visible;
      this.callbacks.onTabBarVisibilityChange?.(visible);
    }
    this.scheduleOverflowUpdate();
  }

  private cancelWheelScroll(): void {
    if (this.wheelRafId !== null) {
      window.cancelAnimationFrame(this.wheelRafId);
      this.wheelRafId = null;
    }
  }

  private scrollTabListBy(deltaPx: number, smooth: boolean): void {
    const list = this.els.list;
    const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
    if (maxScroll <= 1) return;

    const base = this.wheelRafId !== null ? this.wheelTargetLeft : list.scrollLeft;
    const nextTarget = Math.max(0, Math.min(maxScroll, base + deltaPx));

    if (!smooth) {
      this.cancelWheelScroll();
      list.scrollLeft = nextTarget;
      this.updateScrollOverflow();
      return;
    }

    this.wheelTargetLeft = nextTarget;
    if (this.wheelRafId !== null) return;

    this.wheelLastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.wheelLastTs) / 1000));
      this.wheelLastTs = now;

      const current = list.scrollLeft;
      const diff = this.wheelTargetLeft - current;
      if (Math.abs(diff) <= 0.6) {
        list.scrollLeft = this.wheelTargetLeft;
        this.wheelRafId = null;
        this.updateScrollOverflow();
        return;
      }

      const factor = 1 - Math.exp(-16 * dt);
      list.scrollLeft = current + diff * factor;
      this.updateScrollOverflow();
      this.wheelRafId = window.requestAnimationFrame(step);
    };

    this.wheelRafId = window.requestAnimationFrame(step);
  }

  private scheduleOverflowUpdate(): void {
    window.requestAnimationFrame(() => {
      this.updateScrollOverflow();
    });
  }

  updateScrollOverflow(): void {
    const list = this.els.list;
    const { scrollLeftBtn, scrollRightBtn } = this.els;

    if (!this.isBarVisible) {
      list.dataset.overflowLeft = "false";
      list.dataset.overflowRight = "false";
      scrollLeftBtn?.classList.add("hidden");
      scrollRightBtn?.classList.add("hidden");
      return;
    }

    const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
    const hasOverflow = maxScroll > 1;
    const canScrollLeft = hasOverflow && list.scrollLeft > 1;
    const canScrollRight = hasOverflow && list.scrollLeft < maxScroll - 1;

    list.dataset.overflowLeft = canScrollLeft ? "true" : "false";
    list.dataset.overflowRight = canScrollRight ? "true" : "false";

    if (scrollLeftBtn) {
      scrollLeftBtn.classList.toggle("hidden", !hasOverflow);
      scrollLeftBtn.disabled = !canScrollLeft;
    }
    if (scrollRightBtn) {
      scrollRightBtn.classList.toggle("hidden", !hasOverflow);
      scrollRightBtn.disabled = !canScrollRight;
    }
  }

  private wireScrollArrowButton(
    btn: HTMLButtonElement | undefined,
    direction: -1 | 1
  ): void {
    if (!btn) return;
    let holdTimer: number | null = null;
    let holdRaf: number | null = null;
    let didHoldScroll = false;

    const stopHold = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (holdRaf !== null) {
        window.cancelAnimationFrame(holdRaf);
        holdRaf = null;
      }
    };

    btn.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || btn.disabled) return;
      didHoldScroll = false;
      this.cancelWheelScroll();

      holdTimer = window.setTimeout(() => {
        didHoldScroll = true;
        const tick = () => {
          const list = this.els.list;
          const prev = list.scrollLeft;
          const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
          list.scrollLeft = Math.max(0, Math.min(maxScroll, prev + direction * 10));
          this.updateScrollOverflow();
          if (list.scrollLeft !== prev) {
            holdRaf = window.requestAnimationFrame(tick);
          } else {
            stopHold();
          }
        };
        holdRaf = window.requestAnimationFrame(tick);
      }, 240);
    });

    btn.addEventListener("pointerup", stopHold);
    btn.addEventListener("pointerleave", stopHold);
    btn.addEventListener("pointercancel", stopHold);

    btn.addEventListener("click", () => {
      if (didHoldScroll) {
        didHoldScroll = false;
        return;
      }
      const stepPx = Math.max(160, Math.round(this.els.list.clientWidth * 0.55));
      const smooth = document.documentElement.classList.contains("smooth-scroll");
      this.scrollTabListBy(direction * stepPx, smooth);
    });
  }

  private wireTabBarScrolling(): void {
    const list = this.els.list;

    list.addEventListener("scroll", () => {
      this.updateScrollOverflow();
    });

    // Translate vertical mouse-wheel scrolling over the tab bar into horizontal tab scrolling
    this.els.bar.addEventListener(
      "wheel",
      (event) => {
        if (this.isDragging || event.ctrlKey || event.metaKey) return;
        const maxScroll = list.scrollWidth - list.clientWidth;
        if (maxScroll <= 1) return;

        const rawDelta =
          Math.abs(event.deltaX) > Math.abs(event.deltaY)
            ? event.deltaX
            : event.deltaY;
        if (rawDelta === 0) return;

        let deltaPx = rawDelta;
        if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
          deltaPx = rawDelta * 36;
        } else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
          deltaPx = rawDelta * list.clientWidth * 0.85;
        }

        event.preventDefault();
        const isDiscrete =
          event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL ||
          (Math.abs(rawDelta) >= 48 && Number.isInteger(rawDelta));
        const smooth =
          isDiscrete && document.documentElement.classList.contains("smooth-scroll");
        this.scrollTabListBy(deltaPx, smooth);
      },
      { passive: false }
    );

    this.wireScrollArrowButton(this.els.scrollLeftBtn, -1);
    this.wireScrollArrowButton(this.els.scrollRightBtn, 1);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateScrollOverflow();
      });
      this.resizeObserver.observe(list);
      this.resizeObserver.observe(this.els.bar);
    }
  }

  /**
   * Updates existing `.tab-item` nodes in-place (active state, label, tooltip, dirty dot)
   * whenever the DOM list already matches `this.tabs` IDs in order. This guarantees that
   * clicking/pressing an inactive tab never tears down the DOM node before a drag starts.
   */
  private trySyncActiveInPlace(): boolean {
    this.syncVisibility();
    if (!this.isBarVisible) {
      if (this.els.list.childElementCount > 0) {
        this.els.list.innerHTML = "";
      }
      return true;
    }

    if (this.tabs.length === 0) {
      const shouldShowWelcome = this.isBarVisible && this.welcomeVisible;
      const hasWelcomeItem =
        this.els.list.childElementCount === 1 &&
        Boolean(
          this.els.list.firstElementChild?.classList.contains("tab-item-welcome")
        );
      return shouldShowWelcome === hasWelcomeItem;
    }

    const items = Array.from(
      this.els.list.querySelectorAll<HTMLElement>(".tab-item")
    );
    if (items.length !== this.tabs.length) {
      return false;
    }
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].dataset.tabId !== this.tabs[i].id) {
        return false;
      }
    }

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const tab = this.tabs[i];
      const isActive = tab.id === this.activeId;
      const isDirty = this.isTabDirty(tab);

      item.classList.toggle("is-active", isActive);
      item.setAttribute("aria-selected", String(isActive));
      item.title = tab.filePath ?? tab.fileName;

      const labelSpan = item.querySelector<HTMLElement>(".tab-label");
      if (labelSpan && labelSpan.textContent !== tab.fileName) {
        labelSpan.textContent = tab.fileName;
      }

      const selectBtn = item.querySelector<HTMLElement>(".tab-select-btn");
      if (selectBtn) {
        const existingDot = selectBtn.querySelector<HTMLElement>(".tab-dirty-dot");
        if (isDirty && !existingDot) {
          const dot = document.createElement("span");
          dot.className = "tab-dirty-dot";
          dot.title = "Unsaved changes";
          selectBtn.appendChild(dot);
        } else if (!isDirty && existingDot) {
          existingDot.remove();
        }
      }

      const closeBtn = item.querySelector<HTMLButtonElement>(".tab-close-btn");
      if (closeBtn) {
        closeBtn.title = `Close ${tab.fileName} (Ctrl+W)`;
        closeBtn.setAttribute("aria-label", `Close ${tab.fileName}`);
      }

      if (isActive && !this.isDragging && !this.pointerDownPending) {
        item.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    return true;
  }

  private createDetachGhost(tab: DocumentTab, width: number): HTMLElement {
    const ghost = document.createElement("div");
    ghost.className = "tab-detach-ghost";
    ghost.style.width = `${Math.max(120, Math.min(240, Math.round(width)))}px`;

    const header = document.createElement("div");
    header.className = "tab-detach-ghost-tab";

    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = tab.fileName;
    header.appendChild(label);

    if (this.isTabDirty(tab)) {
      const dot = document.createElement("span");
      dot.className = "tab-dirty-dot";
      header.appendChild(dot);
    }

    const hint = document.createElement("div");
    hint.className = "tab-detach-ghost-hint";
    hint.textContent = "Release to open in new window";

    ghost.appendChild(header);
    ghost.appendChild(hint);
    document.body.appendChild(ghost);
    return ghost;
  }

  private wireTabPointerDrag(item: HTMLElement, tab: DocumentTab): void {
    item.addEventListener("pointerdown", (downEvent) => {
      if (downEvent.button !== 0) return;
      if ((downEvent.target as HTMLElement | null)?.closest(".tab-close-btn")) {
        return;
      }

      const pointerId = downEvent.pointerId;
      const startX = downEvent.clientX;
      const startY = downEvent.clientY;
      this.pointerDownPending = true;

      // Chrome-like immediate activation on press so content switches before dragging.
      // Because `trySyncActiveInPlace` updates existing DOM nodes in-place, `item` stays
      // mounted and ready to drag immediately even when it was previously inactive.
      if (tab.id !== this.activeId) {
        this.callbacks.onSelectTab(tab);
      }

      if (this.tabs.length <= 1 && !(this.canDetach && this.canTransferSingleTab)) {
        this.pointerDownPending = false;
        return;
      }

      const initialItemRect = item.getBoundingClientRect();
      let tabOffsetX = Math.max(
        0,
        Math.min(initialItemRect.width, downEvent.clientX - initialItemRect.left)
      );
      let tabOffsetY = Math.max(
        0,
        Math.min(initialItemRect.height, downEvent.clientY - initialItemRect.top)
      );

      let dragActive = false;
      let isDetaching = false;
      let detachGhost: HTMLElement | null = null;
      let hoverTargetTitle: string | null = null;
      let hoverPollInFlight = false;
      let hoverPollQueued = false;
      let slots: TabSlotMetric[] = [];
      let originIndex = -1;
      let targetIndex = -1;
      let tabGap = 4;
      let draggedWidth = initialItemRect.width;
      let startScrollLeft = this.els.list.scrollLeft;
      let minDeltaX = 0;
      let maxDeltaX = 0;
      let currentClampedX = 0;
      let lastClientX = startX;
      let lastClientY = startY;
      let autoScrollRaf: number | null = null;
      let autoScrollVelocity = 0;

      const stopAutoScroll = () => {
        autoScrollVelocity = 0;
        if (autoScrollRaf !== null) {
          window.cancelAnimationFrame(autoScrollRaf);
          autoScrollRaf = null;
        }
      };

      const removeDetachGhost = () => {
        if (detachGhost) {
          detachGhost.remove();
          detachGhost = null;
        }
      };

      const applySiblingTransforms = () => {
        const shiftPx = draggedWidth + tabGap;
        for (let i = 0; i < slots.length; i += 1) {
          if (i === originIndex) continue;
          const siblingEl = slots[i].el;
          if (isDetaching) {
            // Collapse the vacated slot smoothly while tab is pulled out of the bar
            siblingEl.style.transform =
              i > originIndex
                ? `translate3d(${-shiftPx}px, 0, 0)`
                : "translate3d(0, 0, 0)";
            continue;
          }

          if (originIndex < targetIndex && i > originIndex && i <= targetIndex) {
            siblingEl.style.transform = `translate3d(${-shiftPx}px, 0, 0)`;
          } else if (
            originIndex > targetIndex &&
            i >= targetIndex &&
            i < originIndex
          ) {
            siblingEl.style.transform = `translate3d(${shiftPx}px, 0, 0)`;
          } else {
            siblingEl.style.transform = "translate3d(0, 0, 0)";
          }
        }
      };

      const updateHorizontalPosition = () => {
        const rawDeltaX =
          lastClientX - startX + (this.els.list.scrollLeft - startScrollLeft);
        currentClampedX = Math.max(minDeltaX, Math.min(maxDeltaX, rawDeltaX));
        item.style.transform = `translate3d(${currentClampedX}px, 0, 0)`;

        // Compare leading edge against sibling midpoints so variable-width tabs
        // (including wide tabs crossing narrower edge tabs) can always reach index 0
        // and index length - 1 without getting stuck on the strip clamp boundary.
        const dragLeft = slots[originIndex].contentLeft + currentClampedX;
        const dragRight = dragLeft + draggedWidth;
        let nextTarget = originIndex;

        if (currentClampedX > 0) {
          for (let i = originIndex + 1; i < slots.length; i += 1) {
            if (dragRight > slots[i].contentCenter) {
              nextTarget = i;
            }
          }
        } else if (currentClampedX < 0) {
          for (let i = originIndex - 1; i >= 0; i -= 1) {
            if (dragLeft < slots[i].contentCenter) {
              nextTarget = i;
            }
          }
        }

        if (nextTarget !== targetIndex) {
          targetIndex = nextTarget;
          applySiblingTransforms();
        }
      };

      const updateAutoScroll = () => {
        if (!dragActive || isDetaching) {
          stopAutoScroll();
          return;
        }
        const list = this.els.list;
        const maxScroll = list.scrollWidth - list.clientWidth;
        if (maxScroll <= 1) {
          stopAutoScroll();
          return;
        }

        const listRect = list.getBoundingClientRect();
        let velocity = 0;

        if (lastClientX < listRect.left + AUTO_SCROLL_EDGE_PX && list.scrollLeft > 0) {
          const ratio = Math.min(
            1,
            (listRect.left + AUTO_SCROLL_EDGE_PX - lastClientX) /
              AUTO_SCROLL_EDGE_PX
          );
          velocity = -Math.max(2, ratio * AUTO_SCROLL_MAX_SPEED);
        } else if (
          lastClientX > listRect.right - AUTO_SCROLL_EDGE_PX &&
          list.scrollLeft < maxScroll
        ) {
          const ratio = Math.min(
            1,
            (lastClientX - (listRect.right - AUTO_SCROLL_EDGE_PX)) /
              AUTO_SCROLL_EDGE_PX
          );
          velocity = Math.max(2, ratio * AUTO_SCROLL_MAX_SPEED);
        }

        autoScrollVelocity = velocity;
        if (velocity === 0) {
          stopAutoScroll();
          return;
        }

        if (autoScrollRaf === null) {
          const step = () => {
            if (!dragActive || isDetaching || autoScrollVelocity === 0) {
              autoScrollRaf = null;
              return;
            }
            const prevScroll = list.scrollLeft;
            list.scrollLeft = Math.max(
              0,
              Math.min(list.scrollWidth - list.clientWidth, prevScroll + autoScrollVelocity)
            );
            if (list.scrollLeft !== prevScroll) {
              updateHorizontalPosition();
              autoScrollRaf = window.requestAnimationFrame(step);
            } else {
              autoScrollRaf = null;
            }
          };
          autoScrollRaf = window.requestAnimationFrame(step);
        }
      };

      const updateDetachGhostPosition = () => {
        if (!detachGhost) return;
        const gx = lastClientX - tabOffsetX;
        const gy = lastClientY - tabOffsetY;
        detachGhost.style.transform = `translate3d(${gx}px, ${gy}px, 0)`;
      };

      const updateGhostHint = () => {
        if (!detachGhost) return;
        const hintEl = detachGhost.querySelector<HTMLElement>(".tab-detach-ghost-hint");
        if (!hintEl) return;
        if (hoverTargetTitle) {
          hintEl.textContent = `Move to ${hoverTargetTitle}`;
          detachGhost.classList.add("is-targeting-window");
        } else if (this.tabs.length > 1) {
          hintEl.textContent = "Release to open in new window";
          detachGhost.classList.remove("is-targeting-window");
        } else {
          hintEl.textContent = "Drag onto another window to move";
          detachGhost.classList.remove("is-targeting-window");
        }
      };

      const pollCrossWindowHover = () => {
        if (!dragActive || !isDetaching || !this.callbacks.onDragHoverMove) {
          return;
        }
        if (hoverPollInFlight) {
          hoverPollQueued = true;
          return;
        }
        hoverPollInFlight = true;
        hoverPollQueued = false;
        void this.callbacks
          .onDragHoverMove(tab)
          .then((target) => {
            hoverPollInFlight = false;
            if (!dragActive || !isDetaching) {
              this.callbacks.onDragHoverEnd?.();
              return;
            }
            hoverTargetTitle = target ? target.title || "Markdown Reader" : null;
            updateGhostHint();
            if (hoverPollQueued) {
              hoverPollQueued = false;
              pollCrossWindowHover();
            }
          })
          .catch(() => {
            hoverPollInFlight = false;
            hoverTargetTitle = null;
            updateGhostHint();
          });
      };

      const setDetachingState = (nextDetaching: boolean) => {
        if (isDetaching === nextDetaching) return;
        isDetaching = nextDetaching;

        if (isDetaching) {
          stopAutoScroll();
          item.classList.add("is-detached-placeholder");
          detachGhost = this.createDetachGhost(tab, draggedWidth);
          updateGhostHint();
          updateDetachGhostPosition();
          applySiblingTransforms();
          pollCrossWindowHover();
        } else {
          hoverTargetTitle = null;
          hoverPollQueued = false;
          this.callbacks.onDragHoverEnd?.();
          removeDetachGhost();
          item.classList.remove("is-detached-placeholder");
          updateHorizontalPosition();
          applySiblingTransforms();
        }
      };

      const startDrag = () => {
        this.cancelWheelScroll();
        dragActive = true;
        this.pointerDownPending = false;
        this.isDragging = true;
        this.suppressNextClick = true;

        try {
          item.setPointerCapture(pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }

        const currentRect = item.getBoundingClientRect();
        tabOffsetX = Math.max(
          0,
          Math.min(currentRect.width, startX - currentRect.left)
        );
        tabOffsetY = Math.max(
          0,
          Math.min(currentRect.height, startY - currentRect.top)
        );

        const listRect = this.els.list.getBoundingClientRect();
        startScrollLeft = this.els.list.scrollLeft;

        const domItems = Array.from(
          this.els.list.querySelectorAll<HTMLElement>(".tab-item")
        );
        slots = domItems.map((el) => {
          const rect = el.getBoundingClientRect();
          const contentLeft = rect.left - listRect.left + startScrollLeft;
          return {
            el,
            contentLeft,
            width: rect.width,
            contentCenter: contentLeft + rect.width / 2,
          };
        });

        originIndex = domItems.indexOf(item);
        targetIndex = originIndex;
        if (originIndex === -1) {
          dragActive = false;
          this.isDragging = false;
          return;
        }

        draggedWidth = slots[originIndex].width;
        if (slots.length > 1) {
          tabGap = Math.max(
            0,
            slots[1].contentLeft - (slots[0].contentLeft + slots[0].width)
          );
        }

        const firstSlot = slots[0];
        const lastSlot = slots[slots.length - 1];
        minDeltaX = firstSlot.contentLeft - slots[originIndex].contentLeft;
        maxDeltaX =
          lastSlot.contentLeft +
          lastSlot.width -
          (slots[originIndex].contentLeft + draggedWidth);

        item.classList.add("is-dragging");
        this.els.list.classList.add("is-reordering");
        document.body.classList.add("is-tab-dragging");
      };

      const cleanupListeners = () => {
        this.pointerDownPending = false;
        stopAutoScroll();
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerCancel);
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("blur", onWindowBlur);
        try {
          if (item.hasPointerCapture(pointerId)) {
            item.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore release errors
        }
      };

      const finalizeDomAfterDrag = (commitReorder: boolean) => {
        removeDetachGhost();
        item.classList.remove("is-dragging", "is-settling", "is-detached-placeholder");
        this.els.list.classList.remove("is-reordering");
        document.body.classList.remove("is-tab-dragging");

        for (const slot of slots) {
          slot.el.style.transform = "";
        }

        if (commitReorder && originIndex !== -1 && targetIndex !== -1) {
          this.reorderTab(originIndex, targetIndex);
        }

        this.isDragging = false;
        const shouldRender =
          this.renderDeferred || (commitReorder && originIndex !== targetIndex);
        this.renderDeferred = false;

        if (shouldRender) {
          this.render();
        }

        window.setTimeout(() => {
          this.suppressNextClick = false;
        }, 0);
      };

      const computeFinalDeltaX = (destIndex: number): number => {
        if (destIndex === originIndex) return 0;
        if (destIndex > originIndex) {
          let sum = 0;
          for (let i = originIndex + 1; i <= destIndex; i += 1) {
            sum += slots[i].width + tabGap;
          }
          return sum;
        }
        let sum = 0;
        for (let i = destIndex; i < originIndex; i += 1) {
          sum += slots[i].width + tabGap;
        }
        return -sum;
      };

      const settleAndFinish = (cancelled: boolean) => {
        cleanupListeners();
        if (!dragActive) {
          item.scrollIntoView({ block: "nearest", inline: "nearest" });
          return;
        }

        const wasDetaching = isDetaching;
        hoverTargetTitle = null;
        hoverPollQueued = false;

        // If released in detach state (and not cancelled), move to hovered window or detach
        if (!cancelled && wasDetaching && (this.callbacks.onDropDetachedTab || this.callbacks.onDetachTab)) {
          const coords: TabDetachCoords = {
            clientX: lastClientX,
            clientY: lastClientY,
            offsetX: tabOffsetX,
          };
          isDetaching = false;
          dragActive = false;
          finalizeDomAfterDrag(false);
          if (this.callbacks.onDropDetachedTab) {
            this.callbacks.onDropDetachedTab(tab, coords);
          } else {
            this.callbacks.onDetachTab?.(tab, coords);
          }
          return;
        }

        if (cancelled && wasDetaching) {
          this.callbacks.onDragHoverEnd?.();
          setDetachingState(false);
        }

        dragActive = false;
        const destIndex = cancelled ? originIndex : targetIndex;
        if (cancelled) {
          targetIndex = originIndex;
          applySiblingTransforms();
        }

        const finalDeltaX = computeFinalDeltaX(destIndex);
        if (Math.abs(finalDeltaX - currentClampedX) <= 0.75) {
          finalizeDomAfterDrag(!cancelled);
          return;
        }

        item.classList.add("is-settling");
        item.style.transform = `translate3d(${finalDeltaX}px, 0, 0)`;

        let settled = false;
        const complete = () => {
          if (settled) return;
          settled = true;
          finalizeDomAfterDrag(!cancelled);
        };

        item.addEventListener("transitionend", complete, { once: true });
        window.setTimeout(complete, SETTLE_DURATION_MS + 25);
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        lastClientX = moveEvent.clientX;
        lastClientY = moveEvent.clientY;

        if (!dragActive) {
          const dist = Math.hypot(lastClientX - startX, lastClientY - startY);
          if (dist < DRAG_START_THRESHOLD_PX) return;
          startDrag();
          if (!dragActive) return;
        }

        const canLeaveBar =
          this.canDetach &&
          Boolean(this.callbacks.onDropDetachedTab || this.callbacks.onDetachTab) &&
          (this.tabs.length > 1 || this.canTransferSingleTab);

        if (canLeaveBar) {
          const barRect = this.els.bar.getBoundingClientRect();
          if (this.tabs.length > 1) {
            if (!isDetaching) {
              if (
                lastClientY > barRect.bottom + DETACH_DOWN_THRESHOLD_PX ||
                lastClientY < barRect.top - DETACH_UP_THRESHOLD_PX ||
                lastClientX < -DETACH_EDGE_THRESHOLD_PX ||
                lastClientX > window.innerWidth + DETACH_EDGE_THRESHOLD_PX
              ) {
                setDetachingState(true);
              }
            } else if (
              lastClientY <= barRect.bottom + REATTACH_DOWN_HYSTERESIS_PX &&
              lastClientY >= barRect.top - REATTACH_UP_HYSTERESIS_PX &&
              lastClientX >= 0 &&
              lastClientX <= window.innerWidth
            ) {
              setDetachingState(false);
            }
          } else {
            if (!isDetaching) {
              if (
                lastClientY > barRect.bottom + 28 ||
                lastClientY < barRect.top - 28 ||
                Math.abs(lastClientX - startX) > 48 ||
                lastClientX < -DETACH_EDGE_THRESHOLD_PX ||
                lastClientX > window.innerWidth + DETACH_EDGE_THRESHOLD_PX
              ) {
                setDetachingState(true);
              }
            } else if (
              lastClientY <= barRect.bottom + 16 &&
              lastClientY >= barRect.top - 16 &&
              Math.abs(lastClientX - startX) <= 32 &&
              lastClientX >= 0 &&
              lastClientX <= window.innerWidth
            ) {
              setDetachingState(false);
            }
          }
        }

        if (isDetaching) {
          updateDetachGhostPosition();
          pollCrossWindowHover();
        } else {
          updateHorizontalPosition();
          updateAutoScroll();
        }
      };

      const onPointerUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        lastClientX = upEvent.clientX;
        lastClientY = upEvent.clientY;
        settleAndFinish(false);
      };

      const onPointerCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        settleAndFinish(true);
      };

      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape" && dragActive) {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          settleAndFinish(true);
        }
      };

      const onWindowBlur = () => {
        if (dragActive) {
          settleAndFinish(true);
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerCancel);
      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("blur", onWindowBlur);
    });
  }

  render(): void {
    if (this.isDragging) {
      this.renderDeferred = true;
      return;
    }

    if (this.trySyncActiveInPlace()) {
      return;
    }

    this.syncVisibility();
    this.els.list.innerHTML = "";

    if (!this.isBarVisible) {
      return;
    }

    if (this.tabs.length === 0) {
      if (this.welcomeVisible) {
        const welcomeItem = document.createElement("div");
        welcomeItem.className = "tab-item is-active tab-item-welcome";
        welcomeItem.setAttribute("role", "tab");
        welcomeItem.setAttribute("aria-selected", "true");
        welcomeItem.title = "Welcome";

        const labelWrap = document.createElement("span");
        labelWrap.className = "tab-welcome-btn";

        const titleSpan = document.createElement("span");
        titleSpan.className = "tab-label";
        titleSpan.textContent = "Welcome";
        labelWrap.appendChild(titleSpan);

        const handleCloseWelcome = () => {
          if (this.callbacks.onRequestCloseWelcomeTab) {
            this.callbacks.onRequestCloseWelcomeTab();
          } else {
            this.callbacks.onNewTab();
          }
        };

        wireMiddleClickClose(welcomeItem, handleCloseWelcome);

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "tab-close-btn";
        closeBtn.title = "Close Welcome (opens a new tab)";
        closeBtn.setAttribute("aria-label", "Close Welcome tab");
        closeBtn.innerHTML = `<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
        closeBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          handleCloseWelcome();
        });

        welcomeItem.appendChild(labelWrap);
        welcomeItem.appendChild(closeBtn);
        this.els.list.appendChild(welcomeItem);
      }
      this.scheduleOverflowUpdate();
      return;
    }

    for (const tab of this.tabs) {
      const isActive = tab.id === this.activeId;
      const isDirty = this.isTabDirty(tab);

      const item = document.createElement("div");
      item.className = `tab-item${isActive ? " is-active" : ""}`;
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", String(isActive));
      item.title = tab.filePath ?? tab.fileName;
      item.dataset.tabId = tab.id;

      const labelBtn = document.createElement("button");
      labelBtn.type = "button";
      labelBtn.className = "tab-select-btn";
      labelBtn.addEventListener("click", () => {
        if (this.suppressNextClick) return;
        if (tab.id !== this.activeId) {
          this.callbacks.onSelectTab(tab);
        }
      });

      // Middle-click anywhere on the tab closes it without activating or triggering autoscroll
      wireMiddleClickClose(item, () => this.callbacks.onRequestCloseTab(tab));

      // Custom Fluent tab context menu (replaces default WebView browser menu)
      item.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.callbacks.onTabContextMenu?.(tab, {
          clientX: event.clientX,
          clientY: event.clientY,
        });
      });

      this.wireTabPointerDrag(item, tab);

      const titleSpan = document.createElement("span");
      titleSpan.className = "tab-label";
      titleSpan.textContent = tab.fileName;
      labelBtn.appendChild(titleSpan);

      if (isDirty) {
        const dot = document.createElement("span");
        dot.className = "tab-dirty-dot";
        dot.title = "Unsaved changes";
        labelBtn.appendChild(dot);
      }

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "tab-close-btn";
      closeBtn.title = `Close ${tab.fileName} (Ctrl+W)`;
      closeBtn.setAttribute("aria-label", `Close ${tab.fileName}`);
      closeBtn.innerHTML = `<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
      closeBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        this.callbacks.onRequestCloseTab(tab);
      });

      item.appendChild(labelBtn);
      item.appendChild(closeBtn);
      this.els.list.appendChild(item);

      if (isActive) {
        item.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }

    this.scheduleOverflowUpdate();
  }
}
