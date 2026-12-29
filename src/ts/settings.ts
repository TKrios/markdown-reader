import {
  applyAccentPalette,
  DEFAULT_ACCENT_HEX,
  FLUENT_ACCENT_SWATCHES,
  normalizeHexColor,
} from "./accent";
import {
  addCustomDictionaryWord,
  broadcastSettingsChanged,
  getCustomDictionaryWords,
  getFileAssociationStatus,
  getSpellcheckInfo,
  getSystemAccentColor,
  openDefaultAppsSettings,
  openExternalUrl,
  registerFileAssociations,
  removeCustomDictionaryWord,
  setWindowZoom,
  type FileAssociationStatus,
  type SpellcheckInfo,
} from "./bridge";

export type AccentMode = "system" | "custom";
export type ReaderWidthPreset = "narrow" | "standard" | "wide" | "full" | "custom";
export type SplitWidthPreset = "compact" | "standard" | "wide" | "full" | "custom";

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
  splitWidthPreset: SplitWidthPreset;
  splitWidthCustom: number;
  smoothScrolling: boolean;
  splitSyncScroll: boolean;
  alwaysShowTabBar: boolean;
  showWelcomeSampleButton: boolean;
  openNewDocumentOnStartup: boolean;
  spellcheckEnabled: boolean;
  spellcheckLanguage: string;
  spellcheckIgnoreMarkdown: boolean;
  uiScale: number;
}

const STORAGE_KEY = "markdown-reader.settings.v1";

export const UI_SCALE_MIN = 50;
export const UI_SCALE_MAX = 200;
export const UI_SCALE_STEP = 10;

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
  splitWidthPreset: "standard",
  splitWidthCustom: 1440,
  smoothScrolling: true,
  splitSyncScroll: true,
  alwaysShowTabBar: false,
  showWelcomeSampleButton: true,
  openNewDocumentOnStartup: false,
  spellcheckEnabled: true,
  spellcheckLanguage: "system",
  spellcheckIgnoreMarkdown: true,
  uiScale: 100,
};

const READER_WIDTH_PRESET_PX: Record<"narrow" | "standard" | "wide", number> = {
  narrow: 680,
  standard: 820,
  wide: 1040,
};

const SPLIT_WIDTH_PRESET_PX: Record<"compact" | "standard" | "wide", number> = {
  compact: 1120,
  standard: 1440,
  wide: 1800,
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
  return raw
    .replace(/[\r\n\t"'`;{}<>\\()]/g, "")
    .trim()
    .slice(0, 120);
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
  // Interface scaling
  uiScalePresetButtons: NodeListOf<HTMLButtonElement>;
  uiScaleRange: HTMLInputElement;
  uiScaleValue: HTMLElement;
  // Reader width & scrolling
  widthPresetButtons: NodeListOf<HTMLButtonElement>;
  widthRange: HTMLInputElement;
  widthValue: HTMLElement;
  splitWidthPresetButtons: NodeListOf<HTMLButtonElement>;
  splitWidthRanges: HTMLInputElement[];
  splitWidthValues: HTMLElement[];
  smoothScrollToggle: HTMLInputElement;
  splitSyncScrollToggle: HTMLInputElement;
  alwaysShowTabBarToggle: HTMLInputElement;
  // Welcome screen
  welcomeSampleToggle: HTMLInputElement;
  openNewDocumentOnStartupToggles: HTMLInputElement[];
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
  // Spellcheck
  spellcheckEnabledToggle: HTMLInputElement;
  spellcheckOptionsPanel: HTMLElement;
  spellcheckLanguageSelect: HTMLSelectElement;
  spellcheckLanguageNote: HTMLElement;
  spellcheckIgnoreMarkdownToggle: HTMLInputElement;
  spellcheckDictInput: HTMLInputElement;
  spellcheckDictAddBtn: HTMLButtonElement;
  spellcheckDictCount: HTMLElement;
  spellcheckDictList: HTMLElement;
  // File associations
  assocStatusBadge: HTMLElement;
  assocDetailText: HTMLElement;
  assocRegisterBtn: HTMLButtonElement;
  assocOpenDefaultsBtn: HTMLButtonElement;
  // About
  appVersionLabel: HTMLElement;
  githubLink: HTMLAnchorElement;
  // Per-setting revert buttons
  resetSettingButtons: NodeListOf<HTMLButtonElement>;
}

export class SettingsController {
  private settings: AppSettings;
  private els: SettingsDomElements;
  private onChange: (settings: AppSettings) => void;
  private onNotify: (message: string, isError?: boolean) => void;
  private onConfirmReset?: () => Promise<boolean>;
  private onCustomDictionaryChanged?: (words: string[]) => void;
  private systemAccentHex: string | null = null;
  private effectiveTheme: "light" | "dark" = "light";
  private swatchButtons: HTMLButtonElement[] = [];
  private lastSerialized = "";
  private lastAppliedScale: number | null = null;
  private spellcheckInfo: SpellcheckInfo | null = null;
  private customDictionaryWords: string[] = [];

  constructor(
    els: SettingsDomElements,
    onChange: (settings: AppSettings) => void,
    onNotify: (message: string, isError?: boolean) => void,
    onConfirmReset?: () => Promise<boolean>,
    onCustomDictionaryChanged?: (words: string[]) => void
  ) {
    this.els = els;
    this.onChange = onChange;
    this.onNotify = onNotify;
    this.onConfirmReset = onConfirmReset;
    this.onCustomDictionaryChanged = onCustomDictionaryChanged;
    this.settings = this.load();
    this.lastSerialized = JSON.stringify(this.settings);
    this.setAppVersion(__APP_VERSION__);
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

  setAppVersion(version: string): void {
    const cleaned = version.trim().replace(/^v+/i, "");
    this.els.appVersionLabel.textContent = cleaned ? `v${cleaned}` : "v0.0.0";
  }

  setEffectiveTheme(theme: "light" | "dark"): void {
    this.effectiveTheme = theme;
    this.applyAccent();
  }

  setSplitSyncScroll(enabled: boolean): void {
    if (this.settings.splitSyncScroll === enabled) return;
    this.settings.splitSyncScroll = enabled;
    this.saveAndApply();
  }

  setSpellcheckEnabled(enabled: boolean): void {
    if (this.settings.spellcheckEnabled === enabled) return;
    this.settings.spellcheckEnabled = enabled;
    this.saveAndApply();
  }

  setSpellcheckInfo(info: SpellcheckInfo): void {
    this.spellcheckInfo = info;
    this.syncSpellcheckControls();
  }

  setCustomDictionaryWords(words: string[]): void {
    this.customDictionaryWords = [...words];
    this.renderCustomDictionary();
  }

  async refreshSpellcheckState(): Promise<void> {
    try {
      const [info, words] = await Promise.all([
        getSpellcheckInfo(),
        getCustomDictionaryWords(),
      ]);
      this.spellcheckInfo = info;
      this.customDictionaryWords = [...words];
      this.syncSpellcheckControls();
      this.renderCustomDictionary();
    } catch {
      // Leave existing state intact if query fails.
    }
  }

  setUiScale(percent: number): number {
    const clamped = Math.max(
      UI_SCALE_MIN,
      Math.min(UI_SCALE_MAX, Math.round(percent))
    );
    if (this.settings.uiScale !== clamped) {
      this.settings.uiScale = clamped;
      this.saveAndApply();
    }
    return this.settings.uiScale;
  }

  adjustUiScale(deltaPercent: number): number {
    const next =
      Math.round((this.settings.uiScale + deltaPercent) / 5) * 5;
    return this.setUiScale(next);
  }

  applyExternalSettingsJson(raw: string): void {
    if (!raw || raw === this.lastSerialized) return;
    const next = this.parseSettings(raw);
    const nextSerialized = JSON.stringify(next);
    if (nextSerialized === this.lastSerialized) return;

    this.settings = next;
    this.lastSerialized = nextSerialized;
    this.syncControls();
    this.applyToDom();
    this.onChange(this.current);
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
    void this.refreshSpellcheckState();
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
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return this.parseSettings(raw);
  }

  private parseSettings(raw: string): AppSettings {
    try {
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

      const validSplitWidthPresets: SplitWidthPreset[] = [
        "compact",
        "standard",
        "wide",
        "full",
        "custom",
      ];
      const splitWidthPreset: SplitWidthPreset =
        typeof parsed.splitWidthPreset === "string" &&
        validSplitWidthPresets.includes(parsed.splitWidthPreset as SplitWidthPreset)
          ? (parsed.splitWidthPreset as SplitWidthPreset)
          : DEFAULT_SETTINGS.splitWidthPreset;

      const splitWidthCustom =
        typeof parsed.splitWidthCustom === "number" &&
        parsed.splitWidthCustom >= 900 &&
        parsed.splitWidthCustom <= 2400
          ? parsed.splitWidthCustom
          : DEFAULT_SETTINGS.splitWidthCustom;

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
        splitWidthPreset,
        splitWidthCustom,
        smoothScrolling:
          typeof parsed.smoothScrolling === "boolean"
            ? parsed.smoothScrolling
            : DEFAULT_SETTINGS.smoothScrolling,
        splitSyncScroll:
          typeof parsed.splitSyncScroll === "boolean"
            ? parsed.splitSyncScroll
            : DEFAULT_SETTINGS.splitSyncScroll,
        alwaysShowTabBar:
          typeof parsed.alwaysShowTabBar === "boolean"
            ? parsed.alwaysShowTabBar
            : DEFAULT_SETTINGS.alwaysShowTabBar,
        showWelcomeSampleButton:
          typeof parsed.showWelcomeSampleButton === "boolean"
            ? parsed.showWelcomeSampleButton
            : DEFAULT_SETTINGS.showWelcomeSampleButton,
        openNewDocumentOnStartup:
          typeof parsed.openNewDocumentOnStartup === "boolean"
            ? parsed.openNewDocumentOnStartup
            : DEFAULT_SETTINGS.openNewDocumentOnStartup,
        spellcheckEnabled:
          typeof parsed.spellcheckEnabled === "boolean"
            ? parsed.spellcheckEnabled
            : DEFAULT_SETTINGS.spellcheckEnabled,
        spellcheckLanguage:
          typeof parsed.spellcheckLanguage === "string" &&
          parsed.spellcheckLanguage.trim().length > 0
            ? parsed.spellcheckLanguage.trim()
            : DEFAULT_SETTINGS.spellcheckLanguage,
        spellcheckIgnoreMarkdown:
          typeof parsed.spellcheckIgnoreMarkdown === "boolean"
            ? parsed.spellcheckIgnoreMarkdown
            : DEFAULT_SETTINGS.spellcheckIgnoreMarkdown,
        uiScale:
          typeof parsed.uiScale === "number" &&
          parsed.uiScale >= UI_SCALE_MIN &&
          parsed.uiScale <= UI_SCALE_MAX
            ? Math.round(parsed.uiScale)
            : DEFAULT_SETTINGS.uiScale,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private saveAndApply(): void {
    const serialized = JSON.stringify(this.settings);
    this.lastSerialized = serialized;
    window.localStorage.setItem(STORAGE_KEY, serialized);
    void broadcastSettingsChanged(serialized).catch(() => {});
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
    } else {
      const prosePx =
        this.settings.readerWidthPreset === "custom"
          ? this.settings.readerWidthCustom
          : READER_WIDTH_PRESET_PX[this.settings.readerWidthPreset];

      const cardPx = prosePx + 80;
      root.style.setProperty("--reader-prose-max-width", `${prosePx}px`);
      root.style.setProperty("--reader-card-max-width", `${cardPx}px`);
    }

    if (this.settings.splitWidthPreset === "full") {
      root.style.setProperty("--split-view-max-width", "100%");
    } else {
      const splitPx =
        this.settings.splitWidthPreset === "custom"
          ? this.settings.splitWidthCustom
          : SPLIT_WIDTH_PRESET_PX[this.settings.splitWidthPreset];
      root.style.setProperty("--split-view-max-width", `${splitPx}px`);
    }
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

    if (this.lastAppliedScale !== this.settings.uiScale) {
      this.lastAppliedScale = this.settings.uiScale;
      void setWindowZoom(this.settings.uiScale / 100).catch(() => {});
    }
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

  private syncScaleControls(): void {
    this.els.uiScaleValue.textContent = `${this.settings.uiScale}%`;
    this.els.uiScaleRange.value = String(this.settings.uiScale);
    this.els.uiScalePresetButtons.forEach((btn) => {
      const preset = Number.parseInt(btn.dataset.uiScalePreset ?? "", 10);
      btn.setAttribute("aria-pressed", String(preset === this.settings.uiScale));
    });
  }

  private syncSplitWidthControls(): void {
    this.els.splitWidthPresetButtons.forEach((btn) => {
      const selected = btn.dataset.splitWidthPreset === this.settings.splitWidthPreset;
      btn.setAttribute("aria-pressed", String(selected));
    });

    const label =
      this.settings.splitWidthPreset === "full"
        ? "Full"
        : `${
            this.settings.splitWidthPreset === "custom"
              ? this.settings.splitWidthCustom
              : SPLIT_WIDTH_PRESET_PX[this.settings.splitWidthPreset]
          }px`;
    const rangeVal =
      this.settings.splitWidthPreset === "full"
        ? "2400"
        : String(
            this.settings.splitWidthPreset === "custom"
              ? this.settings.splitWidthCustom
              : SPLIT_WIDTH_PRESET_PX[this.settings.splitWidthPreset]
          );

    for (const el of this.els.splitWidthValues) {
      el.textContent = label;
    }
    for (const range of this.els.splitWidthRanges) {
      range.value = rangeVal;
    }
  }

  private syncControls(): void {
    this.els.oledToggle.checked = this.settings.oledDark;
    this.els.smoothScrollToggle.checked = this.settings.smoothScrolling;
    this.els.splitSyncScrollToggle.checked = this.settings.splitSyncScroll;
    this.els.alwaysShowTabBarToggle.checked = this.settings.alwaysShowTabBar;
    this.els.welcomeSampleToggle.checked = this.settings.showWelcomeSampleButton;
    for (const toggle of this.els.openNewDocumentOnStartupToggles) {
      toggle.checked = this.settings.openNewDocumentOnStartup;
    }

    this.syncAccentControls();
    this.syncScaleControls();
    this.syncWidthControls();
    this.syncSplitWidthControls();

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

    this.syncSpellcheckControls();
    this.renderCustomDictionary();
    this.syncResetButtons();
  }

  private syncSpellcheckControls(): void {
    const enabled = this.settings.spellcheckEnabled;
    this.els.spellcheckEnabledToggle.checked = enabled;
    this.els.spellcheckIgnoreMarkdownToggle.checked =
      this.settings.spellcheckIgnoreMarkdown;
    this.els.spellcheckOptionsPanel.classList.toggle("is-disabled", !enabled);
    this.els.spellcheckLanguageSelect.disabled = !enabled;
    this.els.spellcheckIgnoreMarkdownToggle.disabled = !enabled;

    const select = this.els.spellcheckLanguageSelect;
    const info = this.spellcheckInfo;
    const requested = this.settings.spellcheckLanguage || "system";

    select.innerHTML = "";
    const defaultOpt = document.createElement("option");
    defaultOpt.value = "system";
    if (info && info.defaultLanguage) {
      const matched = info.languages.find(
        (l) => l.tag.toLowerCase() === info.defaultLanguage?.toLowerCase()
      );
      defaultOpt.textContent = matched
        ? `System Default (${matched.label})`
        : `System Default (${info.defaultLanguage})`;
    } else {
      defaultOpt.textContent = "System Default";
    }
    select.appendChild(defaultOpt);

    if (info && info.supported) {
      for (const lang of info.languages) {
        const opt = document.createElement("option");
        opt.value = lang.tag;
        opt.textContent = `${lang.label} (${lang.tag})`;
        select.appendChild(opt);
      }

      if (
        requested !== "system" &&
        !info.languages.some(
          (l) => l.tag.toLowerCase() === requested.toLowerCase()
        )
      ) {
        const missingOpt = document.createElement("option");
        missingOpt.value = requested;
        missingOpt.textContent = `${requested} (not installed)`;
        select.appendChild(missingOpt);
        this.els.spellcheckLanguageNote.textContent = `Language "${requested}" is not currently installed — using your system default language instead.`;
      } else {
        this.els.spellcheckLanguageNote.textContent =
          "Uses Windows 11's installed spellchecking languages and dictionaries.";
      }
      select.value = requested;
    } else if (info && !info.supported) {
      select.value = "system";
      this.els.spellcheckLanguageNote.textContent =
        "Native spellchecking is unavailable on this platform or no Windows language packs are installed.";
    } else {
      select.value = "system";
      this.els.spellcheckLanguageNote.textContent =
        "Uses Windows 11's installed spellchecking languages and dictionaries.";
    }
  }

  private renderCustomDictionary(): void {
    const words = this.customDictionaryWords;
    this.els.spellcheckDictCount.textContent =
      words.length === 1 ? "1 word" : `${words.length} words`;

    const list = this.els.spellcheckDictList;
    list.innerHTML = "";

    if (words.length === 0) {
      const empty = document.createElement("p");
      empty.className = "spellcheck-dict-empty";
      empty.textContent = "No custom words added yet.";
      list.appendChild(empty);
      return;
    }

    for (const word of words) {
      const chip = document.createElement("span");
      chip.className = "spellcheck-dict-chip";
      chip.setAttribute("role", "listitem");

      const text = document.createElement("span");
      text.className = "spellcheck-dict-word";
      text.textContent = word;
      chip.appendChild(text);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "spellcheck-dict-remove";
      removeBtn.title = `Remove "${word}"`;
      removeBtn.setAttribute("aria-label", `Remove ${word} from custom dictionary`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        void this.handleRemoveCustomWord(word);
      });
      chip.appendChild(removeBtn);

      list.appendChild(chip);
    }
  }

  private async handleAddCustomWord(): Promise<void> {
    const raw = this.els.spellcheckDictInput.value.trim();
    if (!raw) return;
    try {
      const updated = await addCustomDictionaryWord(raw);
      this.els.spellcheckDictInput.value = "";
      this.customDictionaryWords = [...updated];
      this.renderCustomDictionary();
      this.onCustomDictionaryChanged?.(updated);
      this.onNotify(`Added "${raw}" to custom dictionary`);
    } catch (err) {
      this.onNotify(String(err), true);
    }
  }

  private async handleRemoveCustomWord(word: string): Promise<void> {
    try {
      const updated = await removeCustomDictionaryWord(word);
      this.customDictionaryWords = [...updated];
      this.renderCustomDictionary();
      this.onCustomDictionaryChanged?.(updated);
      this.onNotify(`Removed "${word}" from custom dictionary`);
    } catch (err) {
      this.onNotify(String(err), true);
    }
  }

  private isSettingModified(key: string): boolean {
    switch (key) {
      case "oledDark":
        return this.settings.oledDark !== DEFAULT_SETTINGS.oledDark;
      case "accent":
        return this.settings.accentMode !== DEFAULT_SETTINGS.accentMode;
      case "uiScale":
        return this.settings.uiScale !== DEFAULT_SETTINGS.uiScale;
      case "readerWidth":
        return (
          this.settings.readerWidthPreset !== DEFAULT_SETTINGS.readerWidthPreset ||
          this.settings.readerWidthCustom !== DEFAULT_SETTINGS.readerWidthCustom
        );
      case "splitWidth":
        return (
          this.settings.splitWidthPreset !== DEFAULT_SETTINGS.splitWidthPreset ||
          this.settings.splitWidthCustom !== DEFAULT_SETTINGS.splitWidthCustom
        );
      case "smoothScrolling":
        return this.settings.smoothScrolling !== DEFAULT_SETTINGS.smoothScrolling;
      case "splitSyncScroll":
        return this.settings.splitSyncScroll !== DEFAULT_SETTINGS.splitSyncScroll;
      case "alwaysShowTabBar":
        return this.settings.alwaysShowTabBar !== DEFAULT_SETTINGS.alwaysShowTabBar;
      case "showWelcomeSampleButton":
        return (
          this.settings.showWelcomeSampleButton !==
          DEFAULT_SETTINGS.showWelcomeSampleButton
        );
      case "openNewDocumentOnStartup":
        return (
          this.settings.openNewDocumentOnStartup !==
          DEFAULT_SETTINGS.openNewDocumentOnStartup
        );
      case "spellcheckEnabled":
        return (
          this.settings.spellcheckEnabled !== DEFAULT_SETTINGS.spellcheckEnabled
        );
      case "spellcheckLanguage":
        return (
          this.settings.spellcheckLanguage !== DEFAULT_SETTINGS.spellcheckLanguage
        );
      case "spellcheckIgnoreMarkdown":
        return (
          this.settings.spellcheckIgnoreMarkdown !==
          DEFAULT_SETTINGS.spellcheckIgnoreMarkdown
        );
      case "readingFont":
        return this.settings.readingFontPreset !== DEFAULT_SETTINGS.readingFontPreset;
      case "readingFontSize":
        return this.settings.readingFontSize !== DEFAULT_SETTINGS.readingFontSize;
      case "monoFont":
        return this.settings.monoFontPreset !== DEFAULT_SETTINGS.monoFontPreset;
      default:
        return false;
    }
  }

  private revertSetting(key: string): void {
    switch (key) {
      case "oledDark":
        this.settings.oledDark = DEFAULT_SETTINGS.oledDark;
        break;
      case "accent":
        this.settings.accentMode = DEFAULT_SETTINGS.accentMode;
        this.settings.accentCustom = DEFAULT_SETTINGS.accentCustom;
        void this.refreshSystemAccent();
        break;
      case "uiScale":
        this.settings.uiScale = DEFAULT_SETTINGS.uiScale;
        break;
      case "readerWidth":
        this.settings.readerWidthPreset = DEFAULT_SETTINGS.readerWidthPreset;
        this.settings.readerWidthCustom = DEFAULT_SETTINGS.readerWidthCustom;
        break;
      case "splitWidth":
        this.settings.splitWidthPreset = DEFAULT_SETTINGS.splitWidthPreset;
        this.settings.splitWidthCustom = DEFAULT_SETTINGS.splitWidthCustom;
        break;
      case "smoothScrolling":
        this.settings.smoothScrolling = DEFAULT_SETTINGS.smoothScrolling;
        break;
      case "splitSyncScroll":
        this.settings.splitSyncScroll = DEFAULT_SETTINGS.splitSyncScroll;
        break;
      case "alwaysShowTabBar":
        this.settings.alwaysShowTabBar = DEFAULT_SETTINGS.alwaysShowTabBar;
        break;
      case "showWelcomeSampleButton":
        this.settings.showWelcomeSampleButton =
          DEFAULT_SETTINGS.showWelcomeSampleButton;
        break;
      case "openNewDocumentOnStartup":
        this.settings.openNewDocumentOnStartup =
          DEFAULT_SETTINGS.openNewDocumentOnStartup;
        break;
      case "spellcheckEnabled":
        this.settings.spellcheckEnabled = DEFAULT_SETTINGS.spellcheckEnabled;
        break;
      case "spellcheckLanguage":
        this.settings.spellcheckLanguage = DEFAULT_SETTINGS.spellcheckLanguage;
        break;
      case "spellcheckIgnoreMarkdown":
        this.settings.spellcheckIgnoreMarkdown =
          DEFAULT_SETTINGS.spellcheckIgnoreMarkdown;
        break;
      case "readingFont":
        this.settings.readingFontPreset = DEFAULT_SETTINGS.readingFontPreset;
        this.settings.readingFontCustom = DEFAULT_SETTINGS.readingFontCustom;
        break;
      case "readingFontSize":
        this.settings.readingFontSize = DEFAULT_SETTINGS.readingFontSize;
        break;
      case "monoFont":
        this.settings.monoFontPreset = DEFAULT_SETTINGS.monoFontPreset;
        this.settings.monoFontCustom = DEFAULT_SETTINGS.monoFontCustom;
        break;
      default:
        return;
    }
    this.saveAndApply();
  }

  private syncResetButtons(): void {
    this.els.resetSettingButtons.forEach((btn) => {
      const key = btn.dataset.resetSetting ?? "";
      btn.classList.toggle("hidden", !this.isSettingModified(key));
    });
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

    this.els.splitSyncScrollToggle.addEventListener("change", () => {
      this.settings.splitSyncScroll = this.els.splitSyncScrollToggle.checked;
      this.saveAndApply();
    });

    this.els.alwaysShowTabBarToggle.addEventListener("change", () => {
      this.settings.alwaysShowTabBar = this.els.alwaysShowTabBarToggle.checked;
      this.saveAndApply();
    });

    this.els.welcomeSampleToggle.addEventListener("change", () => {
      this.settings.showWelcomeSampleButton = this.els.welcomeSampleToggle.checked;
      this.saveAndApply();
    });

    for (const toggle of this.els.openNewDocumentOnStartupToggles) {
      toggle.addEventListener("change", () => {
        this.settings.openNewDocumentOnStartup = toggle.checked;
        this.saveAndApply();
      });
    }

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

    // Interface scaling presets & slider
    this.els.uiScalePresetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = Number.parseInt(btn.dataset.uiScalePreset ?? "", 10);
        if (!Number.isNaN(preset)) {
          this.setUiScale(preset);
        }
      });
    });

    this.els.uiScaleRange.addEventListener("input", () => {
      const pct = Number.parseInt(this.els.uiScaleRange.value, 10);
      if (!Number.isNaN(pct)) {
        // Preview the target percentage while dragging without zooming under the pointer
        this.els.uiScaleValue.textContent = `${pct}%`;
        this.els.uiScalePresetButtons.forEach((btn) => {
          const preset = Number.parseInt(btn.dataset.uiScalePreset ?? "", 10);
          btn.setAttribute("aria-pressed", String(preset === pct));
        });
      }
    });

    this.els.uiScaleRange.addEventListener("change", () => {
      const pct = Number.parseInt(this.els.uiScaleRange.value, 10);
      if (!Number.isNaN(pct)) {
        this.setUiScale(pct);
      }
    });

    // Sync settings (including OLED Dark Mode & Scaling) when modified in another window
    window.addEventListener("storage", (event) => {
      if (event.key === STORAGE_KEY && typeof event.newValue === "string") {
        this.applyExternalSettingsJson(event.newValue);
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

    // Maximum Split View width presets & sliders (Settings drawer + inline Split View popover)
    this.els.splitWidthPresetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.splitWidthPreset as SplitWidthPreset | undefined;
        if (!preset) return;
        this.settings.splitWidthPreset = preset;
        if (preset === "compact" || preset === "standard" || preset === "wide") {
          this.settings.splitWidthCustom = SPLIT_WIDTH_PRESET_PX[preset];
        }
        this.saveAndApply();
      });
    });

    for (const range of this.els.splitWidthRanges) {
      range.addEventListener("input", () => {
        const px = Number.parseInt(range.value, 10);
        if (!Number.isNaN(px)) {
          this.settings.splitWidthCustom = px;
          if (px === SPLIT_WIDTH_PRESET_PX.compact) {
            this.settings.splitWidthPreset = "compact";
          } else if (px === SPLIT_WIDTH_PRESET_PX.standard) {
            this.settings.splitWidthPreset = "standard";
          } else if (px === SPLIT_WIDTH_PRESET_PX.wide) {
            this.settings.splitWidthPreset = "wide";
          } else {
            this.settings.splitWidthPreset = "custom";
          }
          this.saveAndApply();
        }
      });
    }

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

    // Spellcheck controls
    this.els.spellcheckEnabledToggle.addEventListener("change", () => {
      this.settings.spellcheckEnabled = this.els.spellcheckEnabledToggle.checked;
      this.saveAndApply();
    });

    this.els.spellcheckLanguageSelect.addEventListener("change", () => {
      this.settings.spellcheckLanguage = this.els.spellcheckLanguageSelect.value;
      this.saveAndApply();
    });

    this.els.spellcheckIgnoreMarkdownToggle.addEventListener("change", () => {
      this.settings.spellcheckIgnoreMarkdown =
        this.els.spellcheckIgnoreMarkdownToggle.checked;
      this.saveAndApply();
    });

    this.els.spellcheckDictAddBtn.addEventListener("click", () => {
      void this.handleAddCustomWord();
    });

    this.els.spellcheckDictInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void this.handleAddCustomWord();
      }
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

    this.els.githubLink.addEventListener("click", async (event) => {
      event.preventDefault();
      try {
        await openExternalUrl(this.els.githubLink.href);
      } catch (err) {
        this.onNotify(String(err), true);
      }
    });

    this.els.resetBtn.addEventListener("click", async () => {
      if (this.onConfirmReset) {
        const confirmed = await this.onConfirmReset();
        if (!confirmed) return;
      }
      this.settings = { ...DEFAULT_SETTINGS };
      this.saveAndApply();
      this.onNotify("Settings reset to defaults.");
    });

    this.els.resetSettingButtons.forEach((btn) => {
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const key = btn.dataset.resetSetting;
        if (key) {
          this.revertSetting(key);
        }
      });
    });
  }
}
