import {
  onNativeThemeChanged,
  onThemeModeChanged,
  setNativeThemeMode,
  type ThemeMode,
} from "./bridge";

const STORAGE_KEY = "markdown-reader.theme-mode";

export class ThemeController {
  private mode: ThemeMode = "system";
  private resolvedTheme: "light" | "dark";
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

    this.resolvedTheme =
      this.mode === "system"
        ? this.mediaQuery.matches
          ? "dark"
          : "light"
        : this.mode;

    // Apply immediately so newly opened windows render in the saved theme on first paint
    this.applyDomTheme();
    this.syncButtons();

    this.buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.themeMode as ThemeMode | undefined;
        if (next) {
          void this.setMode(next);
        }
      });
    });

    // Browser fallback listener when running outside Tauri
    this.mediaQuery.addEventListener("change", () => {
      if (this.mode === "system") {
        const next: "light" | "dark" = this.mediaQuery.matches ? "dark" : "light";
        if (next !== this.resolvedTheme) {
          this.resolvedTheme = next;
          this.applyDomTheme();
          this.onEffectiveChange(this.resolvedTheme);
        }
      }
    });

    // Browser multi-tab fallback when running outside Tauri
    window.addEventListener("storage", (event) => {
      if (event.key !== STORAGE_KEY) return;
      const val = event.newValue;
      if (val !== "system" && val !== "light" && val !== "dark") return;
      if (val === this.mode) return;
      const previousEffective = this.resolvedTheme;
      this.mode = val;
      this.resolvedTheme =
        val === "system"
          ? this.mediaQuery.matches
            ? "dark"
            : "light"
          : val;
      this.syncButtons();
      this.applyDomTheme();
      if (this.resolvedTheme !== previousEffective) {
        this.onEffectiveChange(this.resolvedTheme);
      }
    });
  }

  get effectiveTheme(): "light" | "dark" {
    return this.resolvedTheme;
  }

  async init(): Promise<void> {
    this.syncButtons();

    // Sync this window (and Rust AppState) to the persisted theme without
    // redundantly re-broadcasting to already-open windows.
    const nativeResult = await setNativeThemeMode(this.mode, false);
    if (nativeResult) {
      this.resolvedTheme = nativeResult.effectiveTheme;
      document.documentElement.classList.toggle("mica-active", nativeResult.micaActive);
    } else {
      this.resolvedTheme =
        this.mode === "system"
          ? this.mediaQuery.matches
            ? "dark"
            : "light"
          : this.mode;
    }

    this.applyDomTheme();

    // Sync immediately whenever another open window changes the theme preference
    await onThemeModeChanged((payload) => {
      const previousEffective = this.resolvedTheme;
      this.mode = payload.mode;
      this.resolvedTheme = payload.effectiveTheme;
      document.documentElement.classList.toggle("mica-active", payload.micaActive);
      this.syncButtons();
      this.applyDomTheme();
      if (this.resolvedTheme !== previousEffective) {
        this.onEffectiveChange(this.resolvedTheme);
      }
    });

    // Listen to OS theme changes natively via Tauri so live Windows 11 theme
    // toggles immediately update the document surface while in "system" mode.
    await onNativeThemeChanged((osTheme) => {
      if (this.mode === "system" && osTheme !== this.resolvedTheme) {
        this.resolvedTheme = osTheme;
        this.applyDomTheme();
        this.onEffectiveChange(this.resolvedTheme);
      }
    });
  }

  async setMode(next: ThemeMode): Promise<void> {
    const previousEffective = this.resolvedTheme;
    this.mode = next;
    window.localStorage.setItem(STORAGE_KEY, next);
    this.syncButtons();

    // For explicit Light/Dark, apply DOM immediately for instant responsiveness.
    // For System, await Rust's authoritative window.theme() first so we never read
    // stale WebView2 matchMedia state before window.set_theme(None) completes.
    if (next === "light" || next === "dark") {
      this.resolvedTheme = next;
      this.applyDomTheme();
    }

    const nativeResult = await setNativeThemeMode(next, true);
    if (nativeResult) {
      this.resolvedTheme = nativeResult.effectiveTheme;
      document.documentElement.classList.toggle("mica-active", nativeResult.micaActive);
      this.applyDomTheme();
    } else if (next === "system") {
      this.resolvedTheme = this.mediaQuery.matches ? "dark" : "light";
      this.applyDomTheme();
    }

    if (this.resolvedTheme !== previousEffective) {
      this.onEffectiveChange(this.resolvedTheme);
    }
  }

  private applyDomTheme(): void {
    document.documentElement.dataset.theme = this.resolvedTheme;
  }

  private syncButtons(): void {
    this.buttons.forEach((btn) => {
      const isSelected = btn.dataset.themeMode === this.mode;
      btn.setAttribute("aria-pressed", String(isSelected));
    });
  }
}
