import {
  applyAccentPalette,
  DEFAULT_ACCENT_HEX,
  FLUENT_ACCENT_SWATCHES,
  normalizeHexColor,
} from "./accent";
import {
  getFileAssociationStatus,
  getSystemAccentColor,
  openDefaultAppsSettings,
  registerFileAssociations,
  type FileAssociationStatus,
} from "./bridge";

export type AccentMode = "system" | "custom";
export type ReaderWidthPreset = "narrow" | "standard" | "wide" | "full" | "custom";

export interface AppSettings {
  readingFontPreset: string;
  readingFontCustom: string;
  monoFontPreset: string;
  monoFontCustom: string;
  readingFontSize: number;
  oledDark: boolean;
  accentMode: AccentMode;
  accentCustom: string;
  readerWidthPreset: ReaderWidthPreset;
  readerWidthCustom: number;
  smoothScrolling: boolean;
}

const STORAGE_KEY = "markdown-reader.settings.v1";

export const DEFAULT_SETTINGS: AppSettings = {
  readingFontPreset: "segoe",
  readingFontCustom: "",
  monoFontPreset: "cascadia",
  monoFontCustom: "",
  readingFontSize: 15.5,
  oledDark: false,
  accentMode: "system",
  accentCustom: DEFAULT_ACCENT_HEX,
  readerWidthPreset: "standard",
  readerWidthCustom: 820,
  smoothScrolling: true,
};

const READER_WIDTH_PRESET_PX: Record<"narrow" | "standard" | "wide", number> = {
  narrow: 680,
  standard: 820,
  wide: 1040,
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
  // Accent colour
  accentModeButtons: NodeListOf<HTMLButtonElement>;
  systemAccentChip: HTMLElement;
  systemAccentLabel: HTMLElement;
  accentCustomPanel: HTMLElement;
  accentSwatchesContainer: HTMLElement;
  accentColorPicker: HTMLInputElement;
  accentHexInput: HTMLInputElement;
  // Reader width & scrolling
  widthPresetButtons: NodeListOf<HTMLButtonElement>;
  widthRange: HTMLInputElement;
  widthValue: HTMLElement;
  smoothScrollToggle: HTMLInputElement;
  // Typography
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
  // File associations
  assocStatusBadge: HTMLElement;
  assocDetailText: HTMLElement;
  assocRegisterBtn: HTMLButtonElement;
  assocOpenDefaultsBtn: HTMLButtonElement;
}

export class SettingsController {
  private settings: AppSettings;
  private els: SettingsDomElements;
  private onChange: (settings: AppSettings) => void;
  private onNotify: (message: string, isError?: boolean) => void;
  private systemAccentHex: string | null = null;
  private effectiveTheme: "light" | "dark" = "light";
  private swatchButtons: HTMLButtonElement[] = [];

  constructor(
    els: SettingsDomElements,
    onChange: (settings: AppSettings) => void,
    onNotify: (message: string, isError?: boolean) => void
  ) {
    this.els = els;
    this.onChange = onChange;
    this.onNotify = onNotify;
    this.settings = this.load();
    this.buildAccentSwatches();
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

  setEffectiveTheme(theme: "light" | "dark"): void {
    this.effectiveTheme = theme;
    this.applyAccent();
  }

  setSystemAccent(hex: string | null): void {
    this.systemAccentHex = hex ? normalizeHexColor(hex) : null;
    this.syncAccentControls();
    if (this.settings.accentMode === "system") {
      this.applyAccent();
    }
  }

  async refreshSystemAccent(): Promise<void> {
    const fresh = await getSystemAccentColor();
    if (fresh !== this.systemAccentHex) {
      this.setSystemAccent(fresh);
      if (this.settings.accentMode === "system") {
        this.onChange(this.current);
      }
    }
  }

  async refreshFileAssociationStatus(): Promise<void> {
    try {
      const status = await getFileAssociationStatus();
      this.renderFileAssociationStatus(status);
    } catch {
      this.els.assocStatusBadge.textContent = "Unavailable";
      this.els.assocStatusBadge.className = "assoc-badge assoc-neutral";
    }
  }

  open(): void {
    this.syncControls();
    this.els.backdrop.classList.remove("hidden");
    this.els.backdrop.setAttribute("aria-hidden", "false");
    this.els.closeBtn.focus();
    void this.refreshSystemAccent();
    void this.refreshFileAssociationStatus();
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

      const accentMode: AccentMode =
        parsed.accentMode === "custom" ? "custom" : "system";
      const accentCustom =
        typeof parsed.accentCustom === "string"
          ? normalizeHexColor(parsed.accentCustom) ?? DEFAULT_ACCENT_HEX
          : DEFAULT_ACCENT_HEX;

      const validWidthPresets: ReaderWidthPreset[] = [
        "narrow",
        "standard",
        "wide",
        "full",
        "custom",
      ];
      const readerWidthPreset: ReaderWidthPreset =
        typeof parsed.readerWidthPreset === "string" &&
        validWidthPresets.includes(parsed.readerWidthPreset as ReaderWidthPreset)
          ? (parsed.readerWidthPreset as ReaderWidthPreset)
          : DEFAULT_SETTINGS.readerWidthPreset;

      const readerWidthCustom =
        typeof parsed.readerWidthCustom === "number" &&
        parsed.readerWidthCustom >= 600 &&
        parsed.readerWidthCustom <= 1500
          ? parsed.readerWidthCustom
          : DEFAULT_SETTINGS.readerWidthCustom;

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
        accentMode,
        accentCustom,
        readerWidthPreset,
        readerWidthCustom,
        smoothScrolling:
          typeof parsed.smoothScrolling === "boolean"
            ? parsed.smoothScrolling
            : DEFAULT_SETTINGS.smoothScrolling,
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

  private applyAccent(): void {
    const baseHex =
      this.settings.accentMode === "custom"
        ? this.settings.accentCustom
        : this.systemAccentHex ?? DEFAULT_ACCENT_HEX;
    applyAccentPalette(baseHex, this.effectiveTheme);
  }

  private applyReaderWidth(): void {
    const root = document.documentElement;
    if (this.settings.readerWidthPreset === "full") {
      root.style.setProperty("--reader-prose-max-width", "100%");
      root.style.setProperty("--reader-card-max-width", "100%");
      return;
    }

    const prosePx =
      this.settings.readerWidthPreset === "custom"
        ? this.settings.readerWidthCustom
        : READER_WIDTH_PRESET_PX[this.settings.readerWidthPreset];

    const cardPx = prosePx + 80;
    root.style.setProperty("--reader-prose-max-width", `${prosePx}px`);
    root.style.setProperty("--reader-card-max-width", `${cardPx}px`);
  }

  private applyToDom(): void {
    const root = document.documentElement;
    const readingStack = resolveReadingFontStack(this.settings);
    const monoStack = resolveMonoFontStack(this.settings);

    root.style.setProperty("--font-reading", readingStack);
    root.style.setProperty("--font-mono", monoStack);
    root.style.setProperty(
      "--reading-font-size",
      `${this.settings.readingFontSize}px`
    );
    root.classList.toggle("oled-dark", this.settings.oledDark);
    root.classList.toggle("smooth-scroll", this.settings.smoothScrolling);

    this.els.readingPreview.style.fontFamily = readingStack;
    this.els.monoPreview.style.fontFamily = monoStack;

    this.applyReaderWidth();
    this.applyAccent();
  }

  private syncAccentControls(): void {
    this.els.accentModeButtons.forEach((btn) => {
      const selected = btn.dataset.accentMode === this.settings.accentMode;
      btn.setAttribute("aria-pressed", String(selected));
    });

    const sysHex = this.systemAccentHex ?? DEFAULT_ACCENT_HEX;
    this.els.systemAccentChip.style.backgroundColor = sysHex;
    this.els.systemAccentLabel.textContent = this.systemAccentHex
      ? `Windows Accent (${this.systemAccentHex.toUpperCase()})`
      : `Default Fluent Blue (${DEFAULT_ACCENT_HEX.toUpperCase()})`;

    this.els.accentCustomPanel.classList.toggle(
      "hidden",
      this.settings.accentMode !== "custom"
    );

    this.els.accentColorPicker.value = this.settings.accentCustom;
    if (document.activeElement !== this.els.accentHexInput) {
      this.els.accentHexInput.value = this.settings.accentCustom.toUpperCase();
    }

    this.swatchButtons.forEach((btn) => {
      const hex = btn.dataset.swatchHex ?? "";
      btn.setAttribute(
        "aria-pressed",
        String(
          this.settings.accentMode === "custom" &&
            hex.toLowerCase() === this.settings.accentCustom.toLowerCase()
        )
      );
    });
  }

  private syncWidthControls(): void {
    this.els.widthPresetButtons.forEach((btn) => {
      const selected = btn.dataset.widthPreset === this.settings.readerWidthPreset;
      btn.setAttribute("aria-pressed", String(selected));
    });

    if (this.settings.readerWidthPreset === "full") {
      this.els.widthValue.textContent = "Full";
      this.els.widthRange.value = "1500";
    } else {
      const px =
        this.settings.readerWidthPreset === "custom"
          ? this.settings.readerWidthCustom
          : READER_WIDTH_PRESET_PX[this.settings.readerWidthPreset];
      this.els.widthValue.textContent = `${px}px`;
      this.els.widthRange.value = String(px);
    }
  }

  private syncControls(): void {
    this.els.oledToggle.checked = this.settings.oledDark;
    this.els.smoothScrollToggle.checked = this.settings.smoothScrolling;

    this.syncAccentControls();
    this.syncWidthControls();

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

  private renderFileAssociationStatus(status: FileAssociationStatus): void {
    if (!status.supported) {
      this.els.assocStatusBadge.textContent = "Windows Only";
      this.els.assocStatusBadge.className = "assoc-badge assoc-neutral";
      this.els.assocDetailText.textContent =
        "File association registration and Windows Default Apps settings are available when running on Windows 11.";
      this.els.assocRegisterBtn.disabled = true;
      this.els.assocOpenDefaultsBtn.disabled = true;
      return;
    }

    this.els.assocRegisterBtn.disabled = false;
    this.els.assocOpenDefaultsBtn.disabled = false;

    if (status.isDefaultForMd) {
      this.els.assocStatusBadge.textContent = "Default for .md";
      this.els.assocStatusBadge.className = "assoc-badge assoc-ok";
      this.els.assocDetailText.textContent =
        "Markdown Reader is registered and set as your Windows default handler for .md files.";
    } else if (status.isRegistered) {
      this.els.assocStatusBadge.textContent = "Registered";
      this.els.assocStatusBadge.className = "assoc-badge assoc-info";
      const current = status.currentMdProgId
        ? ` Current default: ${status.currentMdProgId}.`
        : "";
      this.els.assocDetailText.textContent = `Registered for ${status.extensions.join(", ")}.${current} Open Windows Default Apps to make it your default.`;
    } else {
      this.els.assocStatusBadge.textContent = "Not Registered";
      this.els.assocStatusBadge.className = "assoc-badge assoc-warn";
      this.els.assocDetailText.textContent =
        "Register Markdown Reader for your user account (no admin prompt) so it appears in Windows Open With & Default Apps.";
    }
  }

  private buildAccentSwatches(): void {
    this.els.accentSwatchesContainer.innerHTML = "";
    this.swatchButtons = [];

    for (const swatch of FLUENT_ACCENT_SWATCHES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "accent-swatch-btn";
      btn.style.backgroundColor = swatch.hex;
      btn.title = `${swatch.name} (${swatch.hex.toUpperCase()})`;
      btn.setAttribute("aria-label", swatch.name);
      btn.setAttribute("aria-pressed", "false");
      btn.dataset.swatchHex = swatch.hex;

      btn.addEventListener("click", () => {
        this.settings.accentMode = "custom";
        this.settings.accentCustom = swatch.hex;
        this.saveAndApply();
      });

      this.els.accentSwatchesContainer.appendChild(btn);
      this.swatchButtons.push(btn);
    }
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

    this.els.smoothScrollToggle.addEventListener("change", () => {
      this.settings.smoothScrolling = this.els.smoothScrollToggle.checked;
      this.saveAndApply();
    });

    // Accent mode & custom color controls
    this.els.accentModeButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.accentMode as AccentMode | undefined;
        if (!mode) return;
        this.settings.accentMode = mode;
        this.saveAndApply();
        if (mode === "system") {
          void this.refreshSystemAccent();
        }
      });
    });

    this.els.accentColorPicker.addEventListener("input", () => {
      const hex = normalizeHexColor(this.els.accentColorPicker.value);
      if (hex) {
        this.settings.accentMode = "custom";
        this.settings.accentCustom = hex;
        this.saveAndApply();
      }
    });

    this.els.accentHexInput.addEventListener("input", () => {
      const hex = normalizeHexColor(this.els.accentHexInput.value);
      if (hex) {
        this.settings.accentMode = "custom";
        this.settings.accentCustom = hex;
        this.saveAndApply();
      }
    });

    // Maximum reader width presets & slider
    this.els.widthPresetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.widthPreset as ReaderWidthPreset | undefined;
        if (!preset) return;
        this.settings.readerWidthPreset = preset;
        if (preset === "narrow" || preset === "standard" || preset === "wide") {
          this.settings.readerWidthCustom = READER_WIDTH_PRESET_PX[preset];
        }
        this.saveAndApply();
      });
    });

    this.els.widthRange.addEventListener("input", () => {
      const px = Number.parseInt(this.els.widthRange.value, 10);
      if (!Number.isNaN(px)) {
        this.settings.readerWidthCustom = px;
        if (px === READER_WIDTH_PRESET_PX.narrow) {
          this.settings.readerWidthPreset = "narrow";
        } else if (px === READER_WIDTH_PRESET_PX.standard) {
          this.settings.readerWidthPreset = "standard";
        } else if (px === READER_WIDTH_PRESET_PX.wide) {
          this.settings.readerWidthPreset = "wide";
        } else {
          this.settings.readerWidthPreset = "custom";
        }
        this.saveAndApply();
      }
    });

    // Typography controls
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

    // File Associations helper buttons
    this.els.assocRegisterBtn.addEventListener("click", async () => {
      try {
        const status = await registerFileAssociations();
        this.renderFileAssociationStatus(status);
        this.onNotify("Registered .md, .markdown, .mdown, and .mkd file associations.");
      } catch (err) {
        this.onNotify(String(err), true);
      }
    });

    this.els.assocOpenDefaultsBtn.addEventListener("click", async () => {
      try {
        await openDefaultAppsSettings();
      } catch (err) {
        this.onNotify(String(err), true);
      }
    });

    this.els.resetBtn.addEventListener("click", () => {
      this.settings = { ...DEFAULT_SETTINGS };
      this.saveAndApply();
    });
  }
}
