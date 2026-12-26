import { setNativeThemeMode, type ThemeMode } from "./bridge";

const STORAGE_KEY = "markdown-reader.theme-mode";

export class ThemeController {
  private mode: ThemeMode = "system";
  private mediaQuery: MediaQueryList;
  private buttons: NodeListOf<HTMLButtonElement>;
  private onEffectiveChange: (effective: "light" | "dark") => void;

  constructor(
    buttons: NodeListOf<HTMLButtonElement>,
    onEffectiveChange: (effective: "light" | "dark") => void
  ) {
    this.buttons = buttons;
    this.onEffectiveChange = onEffectiveChange;
    this.mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "system" || saved === "light" || saved === "dark") {
      this.mode = saved;
    }

    this.buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.themeMode as ThemeMode | undefined;
        if (next) {
          void this.setMode(next);
        }
      });
    });

    this.mediaQuery.addEventListener("change", () => {
      if (this.mode === "system") {
        this.applyDomTheme();
        this.onEffectiveChange(this.effectiveTheme);
      }
    });
  }

  get effectiveTheme(): "light" | "dark" {
    if (this.mode === "light" || this.mode === "dark") {
      return this.mode;
    }
    return this.mediaQuery.matches ? "dark" : "light";
  }

  async init(): Promise<void> {
    this.applyDomTheme();
    this.syncButtons();
    const micaActive = await setNativeThemeMode(this.mode);
    document.documentElement.classList.toggle("mica-active", micaActive);
  }

  async setMode(next: ThemeMode): Promise<void> {
    const previousEffective = this.effectiveTheme;
    this.mode = next;
    window.localStorage.setItem(STORAGE_KEY, next);

    this.applyDomTheme();
    this.syncButtons();

    const micaActive = await setNativeThemeMode(next);
    document.documentElement.classList.toggle("mica-active", micaActive);

    if (this.effectiveTheme !== previousEffective) {
      this.onEffectiveChange(this.effectiveTheme);
    }
  }

  private applyDomTheme(): void {
    document.documentElement.dataset.theme = this.effectiveTheme;
  }

  private syncButtons(): void {
    this.buttons.forEach((btn) => {
      const isSelected = btn.dataset.themeMode === this.mode;
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }
}
