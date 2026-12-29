export interface RecentFileEntry {
  filePath: string;
  fileName: string;
  openedAt: number;
}

const STORAGE_KEY = "markdown-reader.recent-files.v1";
const MAX_RECENT_FILES = 12;

function normalizePathKey(filePath: string): string {
  return filePath.trim().toLowerCase();
}

export function extractFileName(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, "");
  const sepIdx = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
  return sepIdx >= 0 ? normalized.slice(sepIdx + 1) : normalized;
}

export function extractParentDir(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, "");
  const sepIdx = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
  if (sepIdx <= 0) return "";
  return normalized.slice(0, sepIdx);
}

function saveRecentFiles(entries: RecentFileEntry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function getRecentFiles(): RecentFileEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const valid: RecentFileEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Partial<RecentFileEntry>;
      if (typeof candidate.filePath !== "string" || !candidate.filePath.trim()) {
        continue;
      }
      const key = normalizePathKey(candidate.filePath);
      if (seen.has(key)) continue;
      seen.add(key);

      valid.push({
        filePath: candidate.filePath,
        fileName:
          typeof candidate.fileName === "string" && candidate.fileName.trim()
            ? candidate.fileName
            : extractFileName(candidate.filePath),
        openedAt:
          typeof candidate.openedAt === "number" && Number.isFinite(candidate.openedAt)
            ? candidate.openedAt
            : 0,
      });

      if (valid.length >= MAX_RECENT_FILES) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function recordRecentFile(
  filePath: string,
  fileName?: string
): RecentFileEntry[] {
  const trimmed = filePath.trim();
  if (!trimmed) return getRecentFiles();

  const key = normalizePathKey(trimmed);
  const existing = getRecentFiles().filter(
    (entry) => normalizePathKey(entry.filePath) !== key
  );

  const next: RecentFileEntry[] = [
    {
      filePath: trimmed,
      fileName: fileName?.trim() || extractFileName(trimmed),
      openedAt: Date.now(),
    },
    ...existing,
  ].slice(0, MAX_RECENT_FILES);

  saveRecentFiles(next);
  return next;
}

export function removeRecentFile(filePath: string): RecentFileEntry[] {
  const key = normalizePathKey(filePath);
  const next = getRecentFiles().filter(
    (entry) => normalizePathKey(entry.filePath) !== key
  );
  saveRecentFiles(next);
  return next;
}

export function clearRecentFiles(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
