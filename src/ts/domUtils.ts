/**
 * Shared DOM helpers for clipboard writes and middle-click close gestures.
 */

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "true");
    helper.style.position = "fixed";
    helper.style.top = "-9999px";
    helper.style.left = "-9999px";
    document.body.appendChild(helper);
    helper.select();
    const ok = document.execCommand("copy");
    helper.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Wires middle-click-to-close on an interactive row or tab while suppressing
 * WebView2's native middle-click autoscroll and cancelling if the pointer leaves.
 */
export function wireMiddleClickClose(
  element: HTMLElement,
  onClose: () => void
): void {
  let middlePointerId: number | null = null;

  element.addEventListener("mousedown", (event) => {
    if (event.button === 1) {
      event.preventDefault();
    }
  });

  element.addEventListener("auxclick", (event) => {
    if (event.button === 1) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    middlePointerId = event.pointerId;
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  });

  element.addEventListener("pointerup", (event) => {
    if (event.button !== 1 || middlePointerId !== event.pointerId) return;
    middlePointerId = null;
    event.preventDefault();
    event.stopPropagation();
    try {
      if (element.hasPointerCapture(event.pointerId)) {
        element.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    const rect = element.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (inside) {
      onClose();
    }
  });

  element.addEventListener("pointercancel", (event) => {
    if (middlePointerId === event.pointerId) {
      middlePointerId = null;
    }
  });
}
