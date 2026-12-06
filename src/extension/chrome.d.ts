import type { RuntimeAction, RuntimeMessage, RuntimeResponse, TabMessage } from "./messages";

type StorageAreaName = "local" | "session" | "sync" | "managed";

export type CaptureStorage = {
  isCapturing: boolean;
  isPaused: boolean;
  capturingTabId: number | null;
  capturedMeetRoomCode: string;
  activeLectureId: string | null;
  activeSlideId: string | null;
  slideCount: number;
  wordCount: number;
  subject: string;
  audioFallbackActive: boolean;
  whisperMode: string;
  captureWhisperMode: string | null;
  lastCompletedLectureId: string | null;
  lastDiscardedLectureId: string;
  lastSyncAt: number;
  lastEntrySyncAt: number;
};

type StorageValues = CaptureStorage & { failedCaptureTabId: number };
export type StorageChanges = {
  [Key in keyof StorageValues]?: { oldValue?: StorageValues[Key]; newValue?: StorageValues[Key] };
};

interface ExtensionEvent<Listener> {
  addListener(listener: Listener): void;
  removeListener(listener: Listener): void;
}

interface StorageArea {
  get<Key extends keyof StorageValues>(
    keys: Key | readonly Key[],
  ): Promise<Partial<Pick<StorageValues, Key>>>;
  get<Key extends keyof StorageValues>(
    keys: Key | readonly Key[],
    callback: (items: Partial<Pick<StorageValues, Key>>) => void,
  ): void;
  set(items: Partial<StorageValues>): Promise<void>;
}

export type ChromeTab = { id?: number; title?: string; url?: string };
type MessageSender = { tab?: ChromeTab; url?: string; id?: string };
type MessageListener = (
  message: RuntimeMessage,
  sender: MessageSender,
  sendResponse: (response?: RuntimeResponse) => void,
) => boolean | void;

interface ExtensionChrome {
  runtime: {
    id?: string;
    lastError?: { message?: string };
    getURL(path: string): string;
    sendMessage<Action extends RuntimeAction>(
      message: { action: Action } & RuntimeMessage<Action>,
    ): Promise<RuntimeResponse<Action> | undefined>;
    sendMessage<Action extends RuntimeAction>(
      message: { action: Action } & RuntimeMessage<Action>,
      callback: (response?: RuntimeResponse<Action>) => void,
    ): void;
    onMessage: ExtensionEvent<MessageListener>;
  };
  storage: {
    local: StorageArea;
    session: StorageArea;
    onChanged: ExtensionEvent<(changes: StorageChanges, area: StorageAreaName) => void>;
  };
  tabs: {
    onUpdated: ExtensionEvent<(tabId: number, changes: Partial<ChromeTab>, tab: ChromeTab) => void>;
    query(query: { active?: boolean; currentWindow?: boolean }): Promise<ChromeTab[]>;
    get(tabId: number): Promise<ChromeTab>;
    sendMessage(tabId: number, message: TabMessage): Promise<unknown>;
    create(options: { url: string }): Promise<ChromeTab>;
  };
}

declare global {
  const chrome: ExtensionChrome;
}
