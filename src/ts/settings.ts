export interface AppSettings {
  readingFontPreset: string;
  readingFontCustom: string;
  monoFontPreset: string;
  monoFontCustom: string;
  readingFontSize: number;
  oledDark: boolean;
}

const STORAGE_KEY = "markdown-reader.settings.v1";

export const DEFAULT_SETTINGS: AppSettings = {
  readingFontPreset: "segoe",
  readingFontCustom: "",
  monoFontPreset: "cascadia",
  monoFontCustom: "",
  readingFontSize: 15.5,
  oledDark: false,
};

const READING_FONT_STACKS: Record<string, string> = {
  segoe:
    '"Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
  inter:
    '"Inter", "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif',
  aptos: '"Aptos", "Calibri", "Segoe UI", system-ui, sans-serif',
  georgia: '"Georgia", "Cambria", "Times New Roman", serif',
  cambria: '"Cambria", "Georgia", "Times New Roman", serif',
};

const MONO_FONT_STACKS: Record<string, string> = {
  cascadia:
    '"Cascadia Code", "Cascadia Mono", "Consolas", ui-monospace, monospace',
  consolas: '"Consolas", "Cascadia Mono", ui-monospace, monospace',
  jetbrains:
    '"JetBrains Mono", "Cascadia Code", "Consolas", ui-monospace, monospace',
  fira: '"Fira Code", "Cascadia Code", "Consolas", ui-monospace, monospace',
  courier: '"Courier New", ui-monospace, monospace',
};

function sanitizeCustomFontName(raw: string): string {
  return raw.replace(/["'`;{}<>\\]/g, "").trim();
}

export function resolveReadingFontStack(settings: AppSettings): string {
  if (settings.readingFontPreset === "custom") {
    const custom = sanitizeCustomFontName(settings.readingFontCustom);
    if (custom.length > 0) {
      return `"${custom}", ${READING_FONT_STACKS.segoe}`;
    }
  }
  return READING_FONT_STACKS[settings.readingFontPreset] ?? READING_FONT_STACKS.segoe;
}

export function resolveMonoFontStack(settings: AppSettings): string {
  if (settings.monoFontPreset === "custom") {
    const custom = sanitizeCustomFontName(settings.monoFontCustom);
    if (custom.length > 0) {
      return `"${custom}", ${MONO_FONT_STACKS.cascadia}`;
    }
  }
  return MONO_FONT_STACKS[settings.monoFontPreset] ?? MONO_FONT_STACKS.cascadia;
}

export interface SettingsDomElements {
  openBtn: HTMLButtonElement;
  backdrop: HTMLElement;
  drawer: HTMLElement;
  closeBtn: HTMLButtonElement;
  doneBtn: HTMLButtonElement;
  resetBtn: HTMLButtonElement;
  oledToggle: HTMLInputElement;
  readingSelect: HTMLSelectElement;
  readingCustomRow: HTMLElement;
  readingCustomInput: HTMLInputElement;
  readingPreview: HTMLElement;
  fontSizeRange: HTMLInputElement;
  fontSizeValue: HTMLElement;
  monoSelect: HTMLSelectElement;
  monoCustomRow: HTMLElement;
  monoCustomInput: HTMLInputElement;
  monoPreview: HTMLElement;
}

export class SettingsController {
  private settings: AppSettings;
  private els: SettingsDomElements;
  private onChange: (settings: AppSettings) => void;

  constructor(
    els: SettingsDomElements,
    onChange: (settings: AppSettings) => void
  ) {
    this.els = els;
    this.onChange = onChange;
    this.settings = this.load();
    this.wireEvents();
    this.syncControls();
    this.applyToDom();
  }

  get current(): AppSettings {
    return { ...this.settings };
  }

  get isOpen(): boolean {
    return !this.els.backdrop.classList.contains("hidden");
  }

  open(): void {
    this.syncControls();
    this.els.backdrop.classList.remove("hidden");
    this.els.backdrop.setAttribute("aria-hidden", "false");
    this.els.closeBtn.focus();
  }

  close(): void {
    this.els.backdrop.classList.add("hidden");
    this.els.backdrop.setAttribute("aria-hidden", "true");
  }

  toggle(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  private load(): AppSettings {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const size =
        typeof parsed.readingFontSize === "number" &&
        parsed.readingFontSize >= 13 &&
        parsed.readingFontSize <= 20
          ? parsed.readingFontSize
          : DEFAULT_SETTINGS.readingFontSize;

      return {
        readingFontPreset:
          typeof parsed.readingFontPreset === "string"
            ? parsed.readingFontPreset
            : DEFAULT_SETTINGS.readingFontPreset,
        readingFontCustom:
          typeof parsed.readingFontCustom === "string"
            ? parsed.readingFontCustom
            : "",
        monoFontPreset:
          typeof parsed.monoFontPreset === "string"
            ? parsed.monoFontPreset
            : DEFAULT_SETTINGS.monoFontPreset,
        monoFontCustom:
          typeof parsed.monoFontCustom === "string"
            ? parsed.monoFontCustom
            : "",
        readingFontSize: size,
        oledDark: Boolean(parsed.oledDark),
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private saveAndApply(): void {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    this.syncControls();
    this.applyToDom();
    this.onChange(this.current);
  }

  private applyToDom(): void {
    const root = document.documentElement;
    const readingStack = resolveReadingFontStack(this.settings);
    const monoStack = resolveMonoFontStack(this.settings);

    root.style.setProperty("--font-reading", readingStack);
    root.style.setProperty("--font-mono", monoStack);
    root.style.setProperty("--reading-font-size", `${this.settings.readingFontSize}px`);
    root.classList.toggle("oled-dark", this.settings.oledDark);

    this.els.readingPreview.style.fontFamily = readingStack;
    this.els.monoPreview.style.fontFamily = monoStack;
  }

  private syncControls(): void {
    this.els.oledToggle.checked = this.settings.oledDark;

    this.els.readingSelect.value = this.settings.readingFontPreset;
    this.els.readingCustomInput.value = this.settings.readingFontCustom;
    this.els.readingCustomRow.classList.toggle(
      "hidden",
      this.settings.readingFontPreset !== "custom"
    );

    this.els.fontSizeRange.value = String(this.settings.readingFontSize);
    this.els.fontSizeValue.textContent = `${this.settings.readingFontSize}px`;

    this.els.monoSelect.value = this.settings.monoFontPreset;
    this.els.monoCustomInput.value = this.settings.monoFontCustom;
    this.els.monoCustomRow.classList.toggle(
      "hidden",
      this.settings.monoFontPreset !== "custom"
    );
  }

  private wireEvents(): void {
    this.els.openBtn.addEventListener("click", () => this.toggle());
    this.els.closeBtn.addEventListener("click", () => this.close());
    this.els.doneBtn.addEventListener("click", () => this.close());

    this.els.backdrop.addEventListener("click", (event) => {
      if (event.target === this.els.backdrop) {
        this.close();
      }
    });

    this.els.oledToggle.addEventListener("change", () => {
      this.settings.oledDark = this.els.oledToggle.checked;
      this.saveAndApply();
    });

    this.els.readingSelect.addEventListener("change", () => {
      this.settings.readingFontPreset = this.els.readingSelect.value;
      this.saveAndApply();
      if (this.settings.readingFontPreset === "custom") {
        this.els.readingCustomInput.focus();
      }
    });

    this.els.readingCustomInput.addEventListener("input", () => {
      this.settings.readingFontCustom = this.els.readingCustomInput.value;
      this.saveAndApply();
    });

    this.els.fontSizeRange.addEventListener("input", () => {
      const value = Number.parseFloat(this.els.fontSizeRange.value);
      if (!Number.isNaN(value)) {
        this.settings.readingFontSize = value;
        this.saveAndApply();
      }
    });

    this.els.monoSelect.addEventListener("change", () => {
      this.settings.monoFontPreset = this.els.monoSelect.value;
      this.saveAndApply();
      if (this.settings.monoFontPreset === "custom") {
        this.els.monoCustomInput.focus();
      }
    });

    this.els.monoCustomInput.addEventListener("input", () => {
      this.settings.monoFontCustom = this.els.monoCustomInput.value;
      this.saveAndApply();
    });

    this.els.resetBtn.addEventListener("click", () => {
      this.settings = { ...DEFAULT_SETTINGS };
      this.saveAndApply();
    });
  }
}
