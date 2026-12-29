export type UnsavedDialogChoice = "save" | "discard" | "cancel";

export interface ConfirmDialogElements {
  backdrop: HTMLElement;
  titleEl: HTMLElement;
  messageEl: HTMLElement;
  saveBtn: HTMLButtonElement;
  discardBtn: HTMLButtonElement;
  cancelBtn: HTMLButtonElement;
}

/**
 * Windows 11 Fluent confirmation dialog (Save / Don't Save / Cancel) for closing
 * tabs or windows with unsaved Markdown edits.
 */
export class UnsavedChangesDialog {
  private els: ConfirmDialogElements;
  private activeResolve: ((choice: UnsavedDialogChoice) => void) | null = null;

  constructor(els: ConfirmDialogElements) {
    this.els = els;

    this.els.saveBtn.addEventListener("click", () => this.finish("save"));
    this.els.discardBtn.addEventListener("click", () => this.finish("discard"));
    this.els.cancelBtn.addEventListener("click", () => this.finish("cancel"));

    this.els.backdrop.addEventListener("click", (event) => {
      if (event.target === this.els.backdrop) {
        this.finish("cancel");
      }
    });
  }

  get isOpen(): boolean {
    return this.activeResolve !== null;
  }

  cancelIfOpen(): boolean {
    if (!this.isOpen) return false;
    this.finish("cancel");
    return true;
  }

  ask(options: {
    title: string;
    message: string;
    saveLabel?: string;
    discardLabel?: string;
  }): Promise<UnsavedDialogChoice> {
    if (this.activeResolve) {
      this.finish("cancel");
    }

    this.els.titleEl.textContent = options.title;
    this.els.messageEl.textContent = options.message;
    this.els.saveBtn.textContent = options.saveLabel ?? "Save";
    this.els.discardBtn.textContent = options.discardLabel ?? "Don't Save";
    this.els.discardBtn.classList.remove("hidden");
    this.els.cancelBtn.textContent = "Cancel";

    this.els.backdrop.classList.remove("hidden");
    this.els.backdrop.setAttribute("aria-hidden", "false");
    this.els.saveBtn.focus();

    return new Promise<UnsavedDialogChoice>((resolve) => {
      this.activeResolve = resolve;
    });
  }

  async confirm(options: {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
  }): Promise<boolean> {
    if (this.activeResolve) {
      this.finish("cancel");
    }

    this.els.titleEl.textContent = options.title;
    this.els.messageEl.textContent = options.message;
    this.els.saveBtn.textContent = options.confirmLabel ?? "Confirm";
    this.els.discardBtn.classList.add("hidden");
    this.els.cancelBtn.textContent = options.cancelLabel ?? "Cancel";

    this.els.backdrop.classList.remove("hidden");
    this.els.backdrop.setAttribute("aria-hidden", "false");
    this.els.cancelBtn.focus();

    const choice = await new Promise<UnsavedDialogChoice>((resolve) => {
      this.activeResolve = resolve;
    });
    return choice === "save";
  }

  private finish(choice: UnsavedDialogChoice): void {
    const resolve = this.activeResolve;
    this.activeResolve = null;
    this.els.backdrop.classList.add("hidden");
    this.els.backdrop.setAttribute("aria-hidden", "true");
    resolve?.(choice);
  }
}
