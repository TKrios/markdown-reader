interface ScrollAnimationState {
  target: number;
  rafId: number | null;
  lastTimestamp: number;
}

/**
 * Provides smooth, frame-rate-independent mouse-wheel scrolling across the reader
 * and editor panes while leaving Windows Precision Touchpad gestures untouched.
 */
export class SmoothScrollController {
  private enabled = true;
  private states = new Map<HTMLElement, ScrollAnimationState>();

  constructor(containers: HTMLElement[]) {
    for (const container of containers) {
      this.attach(container);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    document.documentElement.classList.toggle("smooth-scroll", enabled);
    if (!enabled) {
      this.cancelAll();
    }
  }

  cancelAll(): void {
    for (const [container, state] of this.states.entries()) {
      if (state.rafId !== null) {
        window.cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      container.classList.remove("is-wheel-animating");
    }
  }

  private cancel(container: HTMLElement): void {
    const state = this.states.get(container);
    if (!state) return;
    if (state.rafId !== null) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    container.classList.remove("is-wheel-animating");
  }

  private isDiscreteMouseWheel(event: WheelEvent): boolean {
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return true;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return true;
    // Standard Windows notched mouse wheels report integer pixel deltas >= 48 (typically 100 or 120)
    return Math.abs(event.deltaY) >= 48 && Number.isInteger(event.deltaY);
  }

  private deltaToPixels(event: WheelEvent, container: HTMLElement): number {
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
      return event.deltaY * 36;
    }
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
      return event.deltaY * container.clientHeight * 0.85;
    }
    return event.deltaY;
  }

  private hasScrollableInnerAncestor(
    target: EventTarget | null,
    boundary: HTMLElement,
    deltaY: number
  ): boolean {
    let el = target instanceof HTMLElement ? target : null;
    while (el && el !== boundary) {
      if (el.scrollHeight > el.clientHeight + 1) {
        const style = window.getComputedStyle(el);
        const overflowY = style.overflowY;
        if (overflowY === "auto" || overflowY === "scroll") {
          const canScrollDown =
            deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1;
          const canScrollUp = deltaY < 0 && el.scrollTop > 0;
          if (canScrollDown || canScrollUp) {
            return true;
          }
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  private attach(container: HTMLElement): void {
    const state: ScrollAnimationState = {
      target: container.scrollTop,
      rafId: null,
      lastTimestamp: 0,
    };
    this.states.set(container, state);

    container.addEventListener("pointerdown", () => this.cancel(container));
    container.addEventListener("keydown", () => this.cancel(container));

    container.addEventListener(
      "wheel",
      (event) => {
        if (!this.enabled) return;
        if (event.ctrlKey || event.metaKey || event.deltaY === 0) return;
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        if (!this.isDiscreteMouseWheel(event)) return;

        const maxScroll = container.scrollHeight - container.clientHeight;
        if (maxScroll <= 0) return;

        if (this.hasScrollableInnerAncestor(event.target, container, event.deltaY)) {
          return;
        }

        const deltaPx = this.deltaToPixels(event, container);
        const currentBase = state.rafId !== null ? state.target : container.scrollTop;
        const nextTarget = Math.max(0, Math.min(maxScroll, currentBase + deltaPx));

        // If already pinned at boundary, allow default propagation
        if (Math.abs(nextTarget - container.scrollTop) < 0.5 && state.rafId === null) {
          return;
        }

        event.preventDefault();
        state.target = nextTarget;

        if (state.rafId === null) {
          container.classList.add("is-wheel-animating");
          state.lastTimestamp = performance.now();

          const step = (now: number) => {
            const dt = Math.min(0.05, Math.max(0.001, (now - state.lastTimestamp) / 1000));
            state.lastTimestamp = now;

            const current = container.scrollTop;
            const diff = state.target - current;

            if (Math.abs(diff) <= 0.6) {
              container.scrollTop = state.target;
              state.rafId = null;
              container.classList.remove("is-wheel-animating");
              return;
            }

            // Critically damped exponential interpolation (~180-220ms settle)
            const factor = 1 - Math.exp(-15 * dt);
            container.scrollTop = current + diff * factor;
            state.rafId = window.requestAnimationFrame(step);
          };

          state.rafId = window.requestAnimationFrame(step);
        }
      },
      { passive: false }
    );
  }
}
