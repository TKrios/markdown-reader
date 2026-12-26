export interface AccentSwatch {
  name: string;
  hex: string;
}

export const DEFAULT_ACCENT_HEX = "#0078d4";

export const FLUENT_ACCENT_SWATCHES: AccentSwatch[] = [
  { name: "Fluent Blue", hex: "#0078d4" },
  { name: "Teal", hex: "#008272" },
  { name: "Emerald", hex: "#107c10" },
  { name: "Violet", hex: "#744da9" },
  { name: "Rose", hex: "#e3008c" },
  { name: "Crimson", hex: "#d13438" },
  { name: "Amber", hex: "#ca5010" },
  { name: "Slate", hex: "#4c566a" },
];

export function normalizeHexColor(input: string): string | null {
  const cleaned = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase();
    return `#${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g)
    .toString(16)
    .padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hp >= 0 && hp < 1) {
    [r1, g1, b1] = [c, x, 0];
  } else if (hp >= 1 && hp < 2) {
    [r1, g1, b1] = [x, c, 0];
  } else if (hp >= 2 && hp < 3) {
    [r1, g1, b1] = [0, c, x];
  } else if (hp >= 3 && hp < 4) {
    [r1, g1, b1] = [0, x, c];
  } else if (hp >= 4 && hp < 5) {
    [r1, g1, b1] = [x, 0, c];
  } else {
    [r1, g1, b1] = [c, 0, x];
  }

  const m = l - c / 2;
  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Applies a contrast-safe Windows 11 Fluent accent palette derived from `baseHex`
 * to CSS custom properties (`--accent`, `--accent-hover`, `--accent-active`, `--accent-soft`, `--accent-text`).
 */
export function applyAccentPalette(
  baseHex: string,
  effectiveTheme: "light" | "dark"
): void {
  const validHex = normalizeHexColor(baseHex) ?? DEFAULT_ACCENT_HEX;
  const [r, g, b] = hexToRgb(validHex);
  const [h, s, l] = rgbToHsl(r, g, b);

  // Clamp lightness into readable WinUI 3 ranges per theme while preserving hue & saturation
  const targetL =
    effectiveTheme === "dark"
      ? Math.max(0.62, Math.min(0.76, l + 0.22))
      : Math.max(0.32, Math.min(0.46, l));

  const hoverL =
    effectiveTheme === "dark"
      ? Math.min(0.84, targetL + 0.07)
      : Math.min(0.54, targetL + 0.05);

  const activeL =
    effectiveTheme === "dark"
      ? Math.max(0.52, targetL - 0.06)
      : Math.max(0.24, targetL - 0.06);

  const [ar, ag, ab] = hslToRgb(h, s, targetL);
  const [hr, hg, hb] = hslToRgb(h, s, hoverL);
  const [pr, pg, pb] = hslToRgb(h, s, activeL);

  const accentHex = rgbToHex(ar, ag, ab);
  const hoverHex = rgbToHex(hr, hg, hb);
  const activeHex = rgbToHex(pr, pg, pb);

  // Choose accessible foreground text color (#000 vs #fff) via WCAG luminance
  const lum = relativeLuminance(ar, ag, ab);
  const accentText = lum > 0.34 ? "#001422" : "#ffffff";

  const softAlpha = effectiveTheme === "dark" ? 0.16 : 0.11;
  const accentSoft = `rgba(${Math.round(ar)}, ${Math.round(ag)}, ${Math.round(ab)}, ${softAlpha})`;

  const root = document.documentElement;
  root.style.setProperty("--accent", accentHex);
  root.style.setProperty("--accent-hover", hoverHex);
  root.style.setProperty("--accent-active", activeHex);
  root.style.setProperty("--accent-text", accentText);
  root.style.setProperty("--accent-soft", accentSoft);
}
