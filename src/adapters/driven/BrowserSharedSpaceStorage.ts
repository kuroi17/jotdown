import { normalizeSpaceCode, type LectureRequest } from "../../core/domain/lectureSharing";

export type SharedHistoryEntry = {
  id: string;
  direction: "received" | "sent";
  title: string;
  peerName: string;
  lectureId?: string;
  timestamp: number;
  sizeLabel: string;
};

const peerNameKey = "jotdown-shared-peer-name";
const spaceCodeKey = "jotdown-shared-space-code";
const historyKey = "jotdown-shared-space-history-v1";
const requestsKey = "jotdown-shared-space-requests-v1";

export function generateSpaceCode(): string {
  return `JOT-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function saveSpaceCode(code: string): void {
  try {
    sessionStorage.setItem(spaceCodeKey, code);
  } catch {
    // Continue with the current session if storage is unavailable.
  }
}

export function loadOrCreateSpaceCode(): string {
  try {
    const saved = normalizeSpaceCode(sessionStorage.getItem(spaceCodeKey) ?? "");
    if (saved) return saved;
  } catch {
    // A new code can still be used for this session.
  }
  const code = generateSpaceCode();
  saveSpaceCode(code);
  return code;
}

export function loadSavedPeerName(): string {
  try {
    const saved = localStorage.getItem(peerNameKey)?.trim();
    if (saved) return saved;
  } catch {
    // Use a default name if storage is unavailable.
  }
  return `Student ${Math.floor(10 + Math.random() * 89)}`;
}

export function savePeerName(name: string): string {
  const clean = name.trim().slice(0, 32) || "Student";
  try {
    localStorage.setItem(peerNameKey, clean);
  } catch {
    // The current session can still use the name.
  }
  return clean;
}

export function loadHistory(): SharedHistoryEntry[] {
  return readEntries<SharedHistoryEntry>(historyKey).slice(0, 12);
}

export function saveHistory(entries: SharedHistoryEntry[]): void {
  writeEntries(historyKey, entries.slice(0, 12));
}

export function loadRequests(): LectureRequest[] {
  return readEntries<LectureRequest>(requestsKey).filter((request) =>
    typeof request?.id === "string" && Number.isFinite(new Date(request.sentAt).getTime()),
  );
}

export function saveRequests(requests: LectureRequest[]): void {
  writeEntries(requestsKey, requests);
}

function readEntries<T>(key: string): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeEntries(key: string, entries: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(entries));
  } catch {
    // Keep the current session usable if storage is unavailable.
  }
}
