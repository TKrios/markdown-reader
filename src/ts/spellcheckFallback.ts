import { SAMPLE_MARKDOWN } from "./sample";

export interface SpellLanguageInfo {
  tag: string;
  label: string;
}

export interface SpellcheckInfo {
  supported: boolean;
  systemLanguage: string | null;
  defaultLanguage: string | null;
  languages: SpellLanguageInfo[];
}

export type SpellErrorAction = "suggestions" | "replace" | "delete";

export interface SpellErrorItem {
  start: number;
  length: number;
  word: string;
  action: SpellErrorAction;
  replacement: string | null;
}

export interface SpellCheckResult {
  supported: boolean;
  activeLanguage: string | null;
  errors: SpellErrorItem[];
  truncated: boolean;
}

const FALLBACK_DICT_STORAGE_KEY = "markdown-reader.spellcheck-dictionary.v1";

const FALLBACK_LANGUAGES: SpellLanguageInfo[] = [
  { tag: "en-GB", label: "English (United Kingdom)" },
  { tag: "en-US", label: "English (United States)" },
];

const sessionIgnored = new Set<string>();

// Compact core English vocabulary + Markdown/sample prose terms for browser dev preview.
const BASE_WORDS = new Set<string>(
  (
    "a able about above accept access accurate across action actions active add added adding " +
    "additional address adjust advanced after again against align aligned all allow allows almost " +
    "alone along already also always am among an and another answer any anyone anything api app " +
    "appear appearance applies apply apps are area around arrow as ask associated association " +
    "associations at auto automatic automatically available away back backdrop background bad bar " +
    "base based basic be because become been before begin behavior behaviour behind being below " +
    "best better between big black block blocks blue body bold both bottom box branch break bright " +
    "bring brown browser build built button buttons by call called calls came can cannot card case " +
    "categories category center centre change changed changes char character characters chars check " +
    "checked checker checking chip choose chrome class clean clear click clicked clipboard close " +
    "closed closes closing code color colour colors colours column come comes command commands " +
    "common compact complete completely component components config configuration confirm consider " +
    "content contents context control controls copied copy core correct count counter create created " +
    "creates creating current currently cursor custom dark data date day default defaults delete " +
    "deleted desktop detail details dialog dictionary did different direct directly disable disabled " +
    "discard display displays do doc docs document documents does done dot down drag dragged " +
    "dragging drawer drop dropped due during each ease easy edit edited editing editor editors " +
    "effect effective effects element elements else email empty enable enabled enables end engine " +
    "enough enter entry error errors escape even ever every everyone everything exact exactly " +
    "example existing exit expand expected experience explicit export extra eye fact fail failed " +
    "false far fast feature features feel few field file files filter find fine first fit fix " +
    "fixed flag flagged flags fluent focus focused folder font fonts for form format formatting " +
    "found fox frame free from front full function functions further general get gets getting give " +
    "given gives global go going good got gray grey green group guide gutter had half hand handle " +
    "happy has have having he header headers heading headings height hello help helper her here " +
    "hidden hide high highlight highlighted highlights him his history hold home horizontal hover " +
    "how html http https icon icons id idea if ignore ignored ignores image images immediate " +
    "immediately important in include included includes including index indicator info inline input " +
    "insert inserted inside install installed instant instead interface into is issue issues it " +
    "italic item items its itself join jump just keep kept key keyboard keys kind know known label " +
    "labels language languages large last later latex launch layout lazy lead leading learn leave " +
    "left length less let letter level light like limit line lines link links list lists live load " +
    "loaded loading local locale location log long look looks loop lost low lower mac made main " +
    "make makes making manage manager many mark markdown marker match matched matches matching math " +
    "max maximum may maybe me mean meaning menu menus merge merged message meta mica middle might " +
    "min minimum minor minute minutes missing mode modes modern modified modify mono monospace " +
    "more most mouse move moved moves moving multi multiple must my name named names native near " +
    "need needed needs neutral never new next night no node none normal not note noted notes " +
    "nothing notice now number numbers of off offer often ok old on once one online only open " +
    "opened opening opens option optional options or order other our out outer outline output over " +
    "overflow overlay override own page pages pane panes panel paragraph part parts pass passed " +
    "paste path paths pause per percent performance persistent pick picker picture pill placeholder " +
    "plain plan platform play please plus point pointer popup position possible post power prefer " +
    "preset presets press pressed preview previous primary print probably problem process project " +
    "prompt prose protect provide provided provides public pull pure purple push put quality query " +
    "quick quickly quiet quite quote range rate raw read reader reading ready real really reason " +
    "recent red reduce reference refresh region register registered relative release reload remain " +
    "remember remove removed rename render rendered rendering replace replaced replacement report " +
    "request required reset resize resizing resolve respect response restore result results return " +
    "revert review rich right role room root round row rows rule rules run running runs rust safe " +
    "same sample save saved saves saving saw say says scale scaling scheme scope screen scroll " +
    "scrollable scrollbar scrolling seamless search second secondary section sections see seem " +
    "seems seen select selected selection self send sense separate separator serif server service " +
    "session set sets setting settings shadow shape share shared shift short shortcut shortcuts " +
    "should show showing shown shows side sidebar sign simple simply since single site size sizes " +
    "skip skipped slice slide slider small smart smooth snap so soft solid some someone something " +
    "sometimes sort sorted source space spaces span spell spellcheck spellchecker spelling split " +
    "stack standard start started starting startup state static status stay stays step steps still " +
    "stop store stored straight stream string strings strip strong style styled styles subtle " +
    "such suggest suggestion suggestions summary support supported supports sure surface surfaces " +
    "swap swatch swatches switch switcher sync synced synchronized syntax system tab tabbed table " +
    "tables tabs tag tags take taken takes target task tauri tell template term terms test tests " +
    "text textarea than thank that the their them theme themes then there therefore these they " +
    "thing things think this those though thought three through throw tie tight time title titles " +
    "to today toggle toggled toggles token tokens too tool toolbar tools top total touch touchpad " +
    "track transition transparent tree trim true try turn turned turns two type typed types typing " +
    "ui undo underlined underline unit units unless unlock unmodified unsaved until up update " +
    "updated updates upgrade upon upper url urls us usage use used useful user users using usual " +
    "usually valid value values variable variant verify version vertical via view views visible " +
    "visit visual wait want wants warm warn warning was watch wave wavy way we web webview well " +
    "were what when where whether which while white whole wide width will win window windows " +
    "winner wire wired with within without word words work worked working works workspace wrap " +
    "wrapped wrapping write writes writing written wrong wrote yes yet you your zero zoom " +
    "comrak ammonia mermaid katex github vite typescript rustup cargo"
  ).split(/\s+/)
);

// Learn words present in the built-in sample document so the sample stays clean in preview mode.
for (const m of SAMPLE_MARKDOWN.matchAll(/[A-Za-z][A-Za-z'-]{1,}/g)) {
  const token = m[0].replace(/^'+|'+$/g, "");
  if (token.length >= 2) {
    BASE_WORDS.add(token.toLowerCase());
  }
}

const US_TO_UK_MAP: Record<string, string> = {
  color: "colour",
  colors: "colours",
  behavior: "behaviour",
  center: "centre",
  organize: "organise",
  organized: "organised",
  customize: "customise",
  customizable: "customisable",
  analyze: "analyse",
  gray: "grey",
  favor: "favour",
  favorite: "favourite",
  honor: "honour",
  humor: "humour",
  labor: "labour",
  neighbor: "neighbour",
  realize: "realise",
  recognize: "recognise",
  summarize: "summarise",
  synchronized: "synchronised",
  optimize: "optimise",
};

const UK_TO_US_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(US_TO_UK_MAP).map(([us, uk]) => [uk, us])
);

const COMMON_TYPOS: Record<string, string[]> = {
  teh: ["the"],
  hte: ["the"],
  adn: ["and"],
  recieve: ["receive"],
  recieved: ["received"],
  seperate: ["separate"],
  definately: ["definitely"],
  occured: ["occurred"],
  untill: ["until"],
  writting: ["writing"],
  speling: ["spelling"],
  documnet: ["document"],
  exmple: ["example"],
  chekc: ["check"],
  txet: ["text"],
  thier: ["their"],
  wierd: ["weird"],
  beggining: ["beginning"],
  mispelled: ["misspelled"],
  langauge: ["language"],
  dictonary: ["dictionary"],
};

// Ensure every suggestion target and common prose/number word is accepted by the fallback checker.
for (const word of [
  "but",
  "currency",
  "demo",
  "eight",
  "eleven",
  "fifteen",
  "filler",
  "five",
  "four",
  "fourteen",
  "nine",
  "repeat",
  "repeated",
  "seven",
  "six",
  "ten",
  "thirteen",
  "twelve",
]) {
  BASE_WORDS.add(word);
}
for (const targets of Object.values(COMMON_TYPOS)) {
  for (const t of targets) {
    BASE_WORDS.add(t.toLowerCase());
  }
}

function normalizeWord(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function loadCustomWords(): string[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_DICT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const word = normalizeWord(item);
      if (word && !out.some((w) => w.toLowerCase() === word.toLowerCase())) {
        out.push(word);
      }
    }
    return out.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  } catch {
    return [];
  }
}

function saveCustomWords(words: string[]): void {
  try {
    window.localStorage.setItem(FALLBACK_DICT_STORAGE_KEY, JSON.stringify(words));
  } catch {
    // Ignore storage quota errors in browser preview.
  }
}

function resolveLang(requested: string): string {
  const req = requested.trim().toLowerCase();
  if (req === "en-us") return "en-US";
  return "en-GB";
}

function buildMaskedUtf16(text: string, ignoreMarkdown: boolean): string {
  if (!ignoreMarkdown || !text) return text;
  // Build mask strictly over UTF-16 code units so indices match JS strings 1:1.
  const units = text.split("");
  const mask = new Uint8Array(units.length);
  const maskSpan = (start: number, end: number) => {
    for (let i = Math.max(0, start); i < Math.min(units.length, end); i += 1) {
      if (units[i] !== "\n" && units[i] !== "\r") {
        mask[i] = 1;
      }
    }
  };
  const maskRegex = (re: RegExp) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      maskSpan(m.index, m.index + m[0].length);
    }
  };

  maskRegex(/^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/);
  maskRegex(/^[ ]{0,3}(`{3,})[^\n]*\n[\s\S]*?(?:^[ ]{0,3}\1[ \t]*\r?$|$)/gm);
  maskRegex(/^[ ]{0,3}(~{3,})[^\n]*\n[\s\S]*?(?:^[ ]{0,3}\1[ \t]*\r?$|$)/gm);
  maskRegex(/<!--[\s\S]*?-->/g);
  maskRegex(/<(script|style|pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>/gi);
  maskRegex(/\$\$[\s\S]*?\$\$/g);

  const latexRe = /\$([^\s$\n](?:[^\n$]*[^\s$\n])?)\$(?!\d)/g;
  let lm: RegExpExecArray | null;
  while ((lm = latexRe.exec(text)) !== null) {
    const prev = lm.index > 0 ? text[lm.index - 1] : "";
    if (prev === "\\" || prev === "$") continue;
    const inner = lm[1];
    if (/^\d/.test(inner) && /\s/.test(inner) && !/[\\^_=+\-*/{}]/.test(inner)) {
      continue;
    }
    maskSpan(lm.index, lm.index + lm[0].length);
  }

  maskRegex(/(`+)([\s\S]*?)\1/g);
  maskRegex(/<(?:https?:\/\/|mailto:|mdimg:\/\/)[^>\s]+>/gi);
  maskRegex(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[^<>\n]*)?\/?>/g);
  maskRegex(/^[ ]{0,3}\[[^\]\n]+\]:[ \t]+[^\n]+$/gm);

  const destRe = /\]\((?:[^()\n]|\([^()\n]*\))*\)/g;
  let dm: RegExpExecArray | null;
  while ((dm = destRe.exec(text)) !== null) {
    maskSpan(dm.index + 1, dm.index + dm[0].length);
  }
  const refRe = /\]\[([^\]\n]*)\]/g;
  let rm: RegExpExecArray | null;
  while ((rm = refRe.exec(text)) !== null) {
    maskSpan(rm.index + 1, rm.index + rm[0].length);
  }
  maskRegex(/\[\^[^\]\s]+\]:?/g);
  maskRegex(/\b(?:https?:\/\/|mailto:|mdimg:\/\/|www\.)[^\s\]>"')]+/gi);
  maskRegex(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g);

  let offset = 0;
  let prevBlank = true;
  let prevIndented = false;
  for (const line of text.split("\n")) {
    const clean = line.endsWith("\r") ? line.slice(0, -1) : line;
    const isBlank = /^[ \t]*$/.test(clean);
    if (isBlank) {
      prevBlank = true;
      prevIndented = false;
    } else if (
      (prevBlank || prevIndented) &&
      /^(?: {4,}|\t)/.test(clean) &&
      !/^(?:[ \t]+)(?:[-*+]|\d+[.)])[ \t]/.test(clean)
    ) {
      maskSpan(offset, offset + clean.length);
      prevBlank = false;
      prevIndented = true;
    } else {
      prevBlank = false;
      prevIndented = false;
    }
    offset += line.length + 1;
  }

  for (let i = 0; i < units.length; i += 1) {
    if (mask[i]) units[i] = " ";
  }
  return units.join("");
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < m; i += 1) {
    curr[0] = i + 1;
    for (let j = 0; j < n; j += 1) {
      const cost = a[i] === b[j] ? 0 : 1;
      curr[j + 1] = Math.min(prev[j + 1] + 1, curr[j] + 1, prev[j] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function isKnownWord(word: string, lang: string, customLower: Set<string>): boolean {
  const lower = word.toLowerCase();
  if (customLower.has(lower) || sessionIgnored.has(lower)) {
    return true;
  }
  if (lang === "en-GB" && Object.prototype.hasOwnProperty.call(US_TO_UK_MAP, lower)) {
    return false;
  }
  if (lang === "en-US" && Object.prototype.hasOwnProperty.call(UK_TO_US_MAP, lower)) {
    return false;
  }
  if (BASE_WORDS.has(lower)) {
    return true;
  }
  // Common English morphological suffixes (keeps browser fallback quiet on normal prose).
  const stems = [
    lower.replace(/s$/, ""),
    lower.replace(/es$/, ""),
    lower.replace(/ed$/, ""),
    lower.replace(/d$/, ""),
    lower.replace(/ing$/, ""),
    lower.replace(/ly$/, ""),
    lower.replace(/ies$/, "y"),
  ];
  return stems.some((s) => s.length >= 2 && BASE_WORDS.has(s));
}

export function fallbackGetInfo(): SpellcheckInfo {
  return {
    supported: true,
    systemLanguage: "en-GB",
    defaultLanguage: "en-GB",
    languages: [...FALLBACK_LANGUAGES],
  };
}

export function fallbackCheckText(
  text: string,
  language: string,
  ignoreMarkdown: boolean
): SpellCheckResult {
  const activeLanguage = resolveLang(language);
  const masked = buildMaskedUtf16(text, ignoreMarkdown);
  const customLower = new Set(loadCustomWords().map((w) => w.toLowerCase()));
  const errors: SpellErrorItem[] = [];

  const wordRe = /[A-Za-z][A-Za-z'’\-]*[A-Za-z]|[A-Za-z]{2,}/g;
  let prevWord = "";
  let prevEnd = -1;
  let m: RegExpExecArray | null;

  while ((m = wordRe.exec(masked)) !== null) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    const lower = raw.toLowerCase();

    // Repeated word check (only separated by horizontal spaces/tabs).
    if (
      prevWord &&
      prevWord === lower &&
      prevEnd >= 0 &&
      /^[ \t]+$/.test(masked.slice(prevEnd, start))
    ) {
      errors.push({
        start,
        length: raw.length,
        word: text.slice(start, end),
        action: "delete",
        replacement: null,
      });
    } else if (!isKnownWord(raw, activeLanguage, customLower)) {
      const replacement =
        activeLanguage === "en-GB"
          ? US_TO_UK_MAP[lower] ?? null
          : UK_TO_US_MAP[lower] ?? null;
      errors.push({
        start,
        length: raw.length,
        word: text.slice(start, end),
        action: replacement ? "replace" : "suggestions",
        replacement,
      });
    }

    prevWord = lower;
    prevEnd = end;
    if (errors.length >= 2000) {
      return { supported: true, activeLanguage, errors, truncated: true };
    }
  }

  return { supported: true, activeLanguage, errors, truncated: false };
}

export function fallbackSuggest(word: string, language: string): string[] {
  const activeLanguage = resolveLang(language);
  const lower = word.trim().toLowerCase();
  if (!lower) return [];

  const out: string[] = [];
  const push = (w: string) => {
    if (w && !out.includes(w) && out.length < 6) {
      out.push(w);
    }
  };

  if (activeLanguage === "en-GB" && US_TO_UK_MAP[lower]) {
    push(US_TO_UK_MAP[lower]);
  }
  if (activeLanguage === "en-US" && UK_TO_US_MAP[lower]) {
    push(UK_TO_US_MAP[lower]);
  }
  for (const s of COMMON_TYPOS[lower] ?? []) {
    push(s);
  }

  const candidates: Array<{ word: string; dist: number }> = [];
  const pool = new Set<string>([...loadCustomWords(), ...BASE_WORDS]);
  for (const candidate of pool) {
    const cl = candidate.toLowerCase();
    if (cl === lower || Math.abs(cl.length - lower.length) > 2) continue;
    const dist = levenshtein(lower, cl);
    if (dist >= 1 && dist <= (lower.length <= 3 ? 1 : 2)) {
      candidates.push({ word: candidate, dist });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist || a.word.localeCompare(b.word));
  for (const c of candidates) {
    push(c.word);
  }

  return out;
}

export function fallbackGetCustomWords(): string[] {
  return loadCustomWords();
}

export function fallbackAddCustomWord(raw: string): string[] {
  const word = normalizeWord(raw);
  if (!word) {
    throw new Error("Enter a single word without spaces or control characters.");
  }
  const words = loadCustomWords();
  if (!words.some((w) => w.toLowerCase() === word.toLowerCase())) {
    words.push(word);
    words.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    saveCustomWords(words);
  }
  return words;
}

export function fallbackRemoveCustomWord(raw: string): string[] {
  const target = raw.trim().toLowerCase();
  const next = loadCustomWords().filter((w) => w.toLowerCase() !== target);
  saveCustomWords(next);
  return next;
}

export function fallbackIgnoreWord(raw: string): string[] {
  const word = normalizeWord(raw);
  if (word) {
    sessionIgnored.add(word.toLowerCase());
  }
  return Array.from(sessionIgnored);
}
