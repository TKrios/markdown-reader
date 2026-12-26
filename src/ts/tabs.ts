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
}

export interface TabBarCallbacks {
  onSelectTab: (tab: DocumentTab) => void;
  onRequestCloseTab: (tab: DocumentTab) => void;
  onNewTab: () => void;
  onNewWindow: () => void;
}

export interface TabBarElements {
  bar: HTMLElement;
  list: HTMLElement;
  newTabBtn: HTMLButtonElement;
  newWindowBtn: HTMLButtonElement;
}

let nextTabId = 1;

function normalizePathForCompare(p: string): string {
  return p.replace(/\\/g, "/").toLowerCase();
}

export class TabBarController {
  private els: TabBarElements;
  private callbacks: TabBarCallbacks;
  private tabs: DocumentTab[] = [];
  private activeId: string | null = null;
  private suppressNextClick = false;

  constructor(els: TabBarElements, callbacks: TabBarCallbacks) {
    this.els = els;
    this.callbacks = callbacks;

    this.els.newTabBtn.addEventListener("click", () => {
      this.callbacks.onNewTab();
    });

    this.els.newWindowBtn.addEventListener("click", () => {
      this.callbacks.onNewWindow();
    });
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
        (t) => t.filePath !== null && normalizePathForCompare(t.filePath) === target
      ) ?? null
    );
  }

  findSampleTab(): DocumentTab | null {
    return this.tabs.find((t) => t.isSample) ?? null;
  }

  createTab(input: Omit<DocumentTab, "id">): DocumentTab {
    const tab: DocumentTab = {
      ...input,
      id: `tab-${nextTabId++}`,
    };
    this.tabs.push(tab);
    this.activeId = tab.id;
    this.render();
    return tab;
  }

  setActiveId(tabId: string | null): void {
    this.activeId = tabId;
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
    this.render();
    return nextTab;
  }

  private wireTabPointerDrag(item: HTMLElement, tab: DocumentTab): void {
    item.addEventListener("pointerdown", (downEvent) => {
      if (downEvent.button !== 0 || this.tabs.length <= 1) return;
      if ((downEvent.target as HTMLElement | null)?.closest(".tab-close-btn")) {
        return;
      }

      const startX = downEvent.clientX;
      let isDragging = false;

      const onPointerMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        if (!isDragging) {
          if (Math.abs(dx) < 6) return;
          isDragging = true;
          this.suppressNextClick = true;
          item.classList.add("is-dragging");
          this.els.list.classList.add("is-reordering");
        }

        const children = Array.from(
          this.els.list.querySelectorAll<HTMLElement>(".tab-item")
        );
        const currentIndex = children.indexOf(item);
        if (currentIndex === -1) return;

        let targetIndex = currentIndex;
        for (let i = 0; i < children.length; i += 1) {
          if (i === currentIndex) continue;
          const rect = children[i].getBoundingClientRect();
          const midX = rect.left + rect.width / 2;
          if (i < currentIndex && moveEvent.clientX < midX) {
            targetIndex = i;
            break;
          }
          if (i > currentIndex && moveEvent.clientX > midX) {
            targetIndex = i;
          }
        }

        if (targetIndex !== currentIndex) {
          this.reorderTab(currentIndex, targetIndex);
          const referenceNode =
            targetIndex < currentIndex
              ? children[targetIndex]
              : children[targetIndex].nextSibling;
          this.els.list.insertBefore(item, referenceNode);
        }
      };

      const finishDrag = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finishDrag);
        window.removeEventListener("pointercancel", finishDrag);

        if (isDragging) {
          item.classList.remove("is-dragging");
          this.els.list.classList.remove("is-reordering");
          // Activate the dragged tab if not already active, then cleanly re-render
          if (tab.id !== this.activeId) {
            this.callbacks.onSelectTab(tab);
          } else {
            this.render();
          }
          window.setTimeout(() => {
            this.suppressNextClick = false;
          }, 0);
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finishDrag);
      window.addEventListener("pointercancel", finishDrag);
    });
  }

  render(): void {
    const hasTabs = this.tabs.length > 0;
    this.els.bar.classList.toggle("hidden", !hasTabs);
    this.els.list.innerHTML = "";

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

      // Middle-click anywhere on the tab closes it
      item.addEventListener("auxclick", (event) => {
        if (event.button === 1) {
          event.preventDefault();
          this.callbacks.onRequestCloseTab(tab);
        }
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
  }
}
