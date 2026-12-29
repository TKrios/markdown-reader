import { openExternalUrl, resolveRelativeMarkdown } from "./bridge";
import { copyTextToClipboard } from "./domUtils";

type HljsModule = typeof import("highlight.js").default;
type KatexModule = typeof import("katex").default;
type MermaidModule = typeof import("mermaid").default;

interface HydrateLinkHandlers {
  baseId: string | null;
  onOpenLocalMarkdown: (fullPath: string) => void;
  onError: (message: string) => void;
}

const MAX_AUTO_HIGHLIGHT_CHARS = 20_000;
const MAX_MERMAID_CACHE_ENTRIES = 60;

// Curated subset for unlabeled code blocks so highlightAuto stays fast without scanning ~190 grammars
const COMMON_AUTO_LANGS = [
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "diff",
  "dockerfile",
  "go",
  "ini",
  "java",
  "javascript",
  "json",
  "kotlin",
  "lua",
  "makefile",
  "markdown",
  "php",
  "plaintext",
  "powershell",
  "python",
  "ruby",
  "rust",
  "scss",
  "shell",
  "sql",
  "swift",
  "toml",
  "typescript",
  "xml",
  "yaml",
];

let mermaidCounter = 0;
let hljsPromise: Promise<HljsModule> | null = null;
let katexPromise: Promise<KatexModule> | null = null;
let mermaidPromise: Promise<MermaidModule> | null = null;
let lastMermaidConfigKey = "";

const mermaidSvgCache = new Map<string, string>();
const containerLinkHandlers = new WeakMap<HTMLElement, HydrateLinkHandlers>();

function loadHljs(): Promise<HljsModule> {
  if (!hljsPromise) {
    hljsPromise = import("highlight.js").then((mod) => mod.default);
  }
  return hljsPromise;
}

function loadKatex(): Promise<KatexModule> {
  if (!katexPromise) {
    katexPromise = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ]).then(([mod]) => mod.default);
  }
  return katexPromise;
}

function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((mod) => mod.default);
  }
  return mermaidPromise;
}

const ALERT_ICONS: Record<string, string> = {
  note: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`,
  tip: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z"/></svg>`,
  important: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>`,
  warning: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>`,
  caution: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`,
};

const COPY_ICON = `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg>`;

const CHECK_ICON = `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>`;

function getMermaidVisualContext(theme: "light" | "dark"): {
  configKey: string;
  readingFont: string;
  isOled: boolean;
  accentColor: string;
} {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const readingFont =
    computed.getPropertyValue("--font-reading").trim() ||
    '"Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif';
  const isOled = theme === "dark" && root.classList.contains("oled-dark");
  const accentColor = computed.getPropertyValue("--accent").trim() || "#60cdff";
  const configKey = `${theme}|${isOled ? 1 : 0}|${accentColor}|${readingFont}`;
  return { configKey, readingFont, isOled, accentColor };
}

function getCachedMermaidSvg(cacheKey: string): string | undefined {
  const cached = mermaidSvgCache.get(cacheKey);
  if (cached !== undefined) {
    // Refresh recency for LRU eviction
    mermaidSvgCache.delete(cacheKey);
    mermaidSvgCache.set(cacheKey, cached);
  }
  return cached;
}

function setCachedMermaidSvg(cacheKey: string, svg: string): void {
  if (mermaidSvgCache.has(cacheKey)) {
    mermaidSvgCache.delete(cacheKey);
  } else if (mermaidSvgCache.size >= MAX_MERMAID_CACHE_ENTRIES) {
    const oldestKey = mermaidSvgCache.keys().next().value;
    if (oldestKey !== undefined) {
      mermaidSvgCache.delete(oldestKey);
    }
  }
  mermaidSvgCache.set(cacheKey, svg);
}

function configureMermaid(
  mermaid: MermaidModule,
  theme: "light" | "dark",
  ctx: ReturnType<typeof getMermaidVisualContext>
): void {
  if (lastMermaidConfigKey === ctx.configKey) {
    return;
  }
  lastMermaidConfigKey = ctx.configKey;

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    linkSchemes: ["http", "https", "mailto"],
    maxTextSize: 50_000,
    maxEdges: 500,
    theme: theme === "dark" ? "dark" : "default",
    themeVariables: ctx.isOled
      ? {
          background: "#000000",
          mainBkg: "#0d0d0d",
          primaryColor: "#141414",
          primaryBorderColor: ctx.accentColor,
          lineColor: "#a0a0a0",
        }
      : undefined,
    fontFamily: ctx.readingFont,
  });
}

function ensureDelegatedLinkListener(
  container: HTMLElement,
  handlers: HydrateLinkHandlers
): void {
  const alreadyWired = containerLinkHandlers.has(container);
  containerLinkHandlers.set(container, handlers);
  if (alreadyWired) {
    return;
  }

  container.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest<HTMLAnchorElement>("a[href]");
    if (!anchor || !container.contains(anchor)) {
      return;
    }

    const activeHandlers = containerLinkHandlers.get(container);
    if (!activeHandlers) return;

    const href = anchor.getAttribute("href") ?? "";
    if (!href) return;

    event.preventDefault();

    if (href.startsWith("#")) {
      const rawId = href.slice(1);
      let targetId = rawId;
      try {
        targetId = decodeURIComponent(rawId);
      } catch {
        // Keep raw fragment if percent-encoding is malformed
      }
      const heading =
        document.getElementById(targetId) ??
        document.getElementById(`user-content-${targetId}`);
      const smooth = document.documentElement.classList.contains("smooth-scroll");
      heading?.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "start",
      });
      return;
    }

    if (/^(https?:|mailto:)/i.test(href)) {
      try {
        await openExternalUrl(href);
      } catch (err) {
        activeHandlers.onError(`Could not open external link: ${String(err)}`);
      }
      return;
    }

    if (/\.(md|markdown|mdown|mkd|mkdn|mdx)([#?].*)?$/i.test(href)) {
      try {
        const fullPath = await resolveRelativeMarkdown(href, activeHandlers.baseId);
        activeHandlers.onOpenLocalMarkdown(fullPath);
      } catch (err) {
        activeHandlers.onError(String(err));
      }
    }
  });
}

export async function renderMermaidDiagrams(
  container: HTMLElement,
  theme: "light" | "dark"
): Promise<void> {
  const nodes = container.querySelectorAll<HTMLElement>(
    ".mermaid-container[data-mermaid-source]"
  );
  if (nodes.length === 0) {
    return;
  }

  const ctx = getMermaidVisualContext(theme);
  const uncachedNodes: Array<{ node: HTMLElement; source: string; cacheKey: string }> = [];

  for (const node of nodes) {
    const source = node.dataset.mermaidSource ?? "";
    if (!source.trim()) continue;

    const cacheKey = `${ctx.configKey}\u0000${source}`;
    const cachedSvg = getCachedMermaidSvg(cacheKey);
    if (cachedSvg !== undefined) {
      node.innerHTML = cachedSvg;
    } else {
      uncachedNodes.push({ node, source, cacheKey });
    }
  }

  if (uncachedNodes.length === 0) {
    return;
  }

  const mermaid = await loadMermaid();
  configureMermaid(mermaid, theme, ctx);

  for (const { node, source, cacheKey } of uncachedNodes) {
    mermaidCounter += 1;
    const renderId = `mermaid-svg-${mermaidCounter}`;
    try {
      const { svg } = await mermaid.render(renderId, source);
      setCachedMermaidSvg(cacheKey, svg);
      node.innerHTML = svg;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      node.innerHTML = "";
      const errBox = document.createElement("div");
      errBox.className = "mermaid-error";
      errBox.textContent = `Mermaid diagram error: ${message}`;
      node.appendChild(errBox);
    }
  }
}

export async function hydrateDocument(
  container: HTMLElement,
  theme: "light" | "dark",
  handlers: HydrateLinkHandlers
): Promise<void> {
  // 0. Ensure single delegated link handler is wired for this container
  ensureDelegatedLinkListener(container, handlers);

  // 1. Enhance GitHub Alerts with crisp Fluent/Octicon SVG icons
  container.querySelectorAll<HTMLElement>(".markdown-alert").forEach((alertEl) => {
    const titleEl = alertEl.querySelector<HTMLElement>(".markdown-alert-title");
    if (!titleEl || titleEl.querySelector("svg")) return;

    const kind = ["note", "tip", "important", "warning", "caution"].find((k) =>
      alertEl.classList.contains(`markdown-alert-${k}`)
    );
    if (kind && ALERT_ICONS[kind]) {
      titleEl.insertAdjacentHTML("afterbegin", ALERT_ICONS[kind]);
    }
  });

  // 2. Wrap tables in horizontally scrollable Fluent cards
  container.querySelectorAll<HTMLTableElement>("table").forEach((table) => {
    if (table.parentElement?.classList.contains("table-wrapper")) return;
    const wrapper = document.createElement("div");
    wrapper.className = "table-wrapper";
    table.parentNode?.insertBefore(wrapper, table);
    wrapper.appendChild(table);
  });

  // 3. Render KaTeX inline & display math (lazily loading KaTeX + CSS only when present)
  const mathNodes = container.querySelectorAll<HTMLElement>("[data-math-style]");
  if (mathNodes.length > 0) {
    const katex = await loadKatex();
    mathNodes.forEach((mathEl) => {
      const displayMode = mathEl.dataset.mathStyle === "display";
      const tex = mathEl.textContent ?? "";
      const target = document.createElement(displayMode ? "div" : "span");
      if (displayMode) {
        target.className = "math-display-wrapper";
      }
      try {
        katex.render(tex, target, {
          displayMode,
          throwOnError: false,
          strict: "ignore",
          trust: false,
          maxSize: 100,
          maxExpand: 200,
        });
      } catch {
        target.textContent = tex;
      }

      // If Comrak wrapped a display math block inside a <pre><code>, replace the whole <pre>
      if (
        displayMode &&
        mathEl.tagName === "CODE" &&
        mathEl.parentElement?.tagName === "PRE"
      ) {
        const sourcepos =
          mathEl.parentElement.getAttribute("data-sourcepos") ??
          mathEl.getAttribute("data-sourcepos");
        if (sourcepos) {
          target.setAttribute("data-sourcepos", sourcepos);
        }
        mathEl.parentElement.replaceWith(target);
      } else {
        const sourcepos = mathEl.getAttribute("data-sourcepos");
        if (sourcepos) {
          target.setAttribute("data-sourcepos", sourcepos);
        }
        mathEl.replaceWith(target);
      }
    });
  }

  // 4. Convert Mermaid code blocks & lazily syntax-highlight standard code blocks
  const preBlocks = Array.from(container.querySelectorAll<HTMLPreElement>("pre"));
  const codeBlocksToHighlight: Array<{
    pre: HTMLPreElement;
    code: HTMLElement;
    rawLang: string;
    rawCode: string;
  }> = [];

  for (const pre of preBlocks) {
    const code = pre.querySelector("code");
    if (!code) continue;

    const langMatch = code.className.match(/language-([\w+-]+)/i);
    const rawLang = langMatch ? langMatch[1].toLowerCase() : "";

    if (rawLang === "mermaid") {
      const mermaidBox = document.createElement("div");
      mermaidBox.className = "mermaid-container";
      mermaidBox.dataset.mermaidSource = code.textContent ?? "";
      const sourcepos = pre.getAttribute("data-sourcepos");
      if (sourcepos) {
        mermaidBox.setAttribute("data-sourcepos", sourcepos);
      }
      pre.replaceWith(mermaidBox);
      continue;
    }

    codeBlocksToHighlight.push({
      pre,
      code,
      rawLang,
      rawCode: code.textContent ?? "",
    });
  }

  if (codeBlocksToHighlight.length > 0) {
    const needsHighlight = codeBlocksToHighlight.some(
      ({ rawLang, rawCode }) =>
        (rawLang.length > 0 && rawCode.length > 0) ||
        (rawCode.trim().length > 0 && rawCode.length <= MAX_AUTO_HIGHLIGHT_CHARS)
    );
    const hljs = needsHighlight ? await loadHljs() : null;

    for (const { pre, code, rawLang, rawCode } of codeBlocksToHighlight) {
      if (hljs) {
        if (rawLang && hljs.getLanguage(rawLang)) {
          code.innerHTML = hljs.highlight(rawCode, {
            language: rawLang,
            ignoreIllegals: true,
          }).value;
          code.classList.add("hljs");
        } else if (
          rawCode.trim().length > 0 &&
          rawCode.length <= MAX_AUTO_HIGHLIGHT_CHARS
        ) {
          const auto = hljs.highlightAuto(rawCode, COMMON_AUTO_LANGS);
          code.innerHTML = auto.value;
          code.classList.add("hljs");
        }
      }

      // Wrap code block with Fluent header bar and copy button
      const wrapper = document.createElement("div");
      wrapper.className = "code-block-wrapper";
      const preSourcepos = pre.getAttribute("data-sourcepos");
      if (preSourcepos) {
        wrapper.setAttribute("data-sourcepos", preSourcepos);
      }

      const header = document.createElement("div");
      header.className = "code-block-header";

      const langLabel = document.createElement("span");
      langLabel.className = "code-lang";
      langLabel.textContent = rawLang || "code";

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "code-copy-btn";
      copyBtn.innerHTML = `${COPY_ICON}<span>Copy</span>`;
      copyBtn.addEventListener("click", async () => {
        const ok = await copyTextToClipboard(rawCode);
        if (ok) {
          copyBtn.classList.add("copied");
          copyBtn.innerHTML = `${CHECK_ICON}<span>Copied</span>`;
          window.setTimeout(() => {
            copyBtn.classList.remove("copied");
            copyBtn.innerHTML = `${COPY_ICON}<span>Copy</span>`;
          }, 1600);
        } else {
          handlers.onError("Could not copy code to clipboard.");
        }
      });

      header.appendChild(langLabel);
      header.appendChild(copyBtn);

      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.appendChild(header);
      wrapper.appendChild(pre);
    }
  }

  // 5. Render all Mermaid diagrams with the active Light/Dark theme (lazily loading Mermaid)
  await renderMermaidDiagrams(container, theme);
}
