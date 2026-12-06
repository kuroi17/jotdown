import type { Lecture, ShareScope } from "../domain/lecture.ts";
import type { PeerLectureSummary } from "../domain/lectureSharing.ts";

export type ConnectedPeer = {
  peerId: string;
  code: string;
  name: string;
  lectures: PeerLectureSummary[];
  connectedAt: number;
};

export type IncomingLectureRequest = {
  requestId: string;
  fromPeerId: string;
  fromName: string;
  fromCode: string;
  lectureId: string;
  lectureTitle: string;
  message: string;
  receivedAt: number;
  nudged?: boolean;
};

export type ReceivedLectureTransfer = {
  transferId: string;
  requestId?: string;
  fromPeerId: string;
  fromName: string;
  scope: ShareScope;
  includedItems: string[];
  totalBytes: number;
  durationMs: number;
  note?: string;
  lecture: Lecture;
};

export type TransferProgress = {
  direction: "sending" | "receiving";
  transferId: string;
  lectureTitle: string;
  peerName: string;
  percent: number;
};

export type SharedSpaceCallbacks = {
  onStatusChange: (status: "connecting" | "ready" | "error", detail?: string) => void;
  onCodeChange: (code: string) => void;
  onPeersChange: (peers: ConnectedPeer[]) => void;
  onClaimRejected?: (code: string) => void;
  onIncomingRequest: (req: IncomingLectureRequest) => void;
  onRequestCanceled: (requestId: string) => void;
  onRequestNudged: (requestId: string, fromName: string) => void;
  onRequestDeclined: (requestId: string, lectureTitle: string, fromName: string) => void;
  onTransferProgress: (progress: TransferProgress | null) => void;
  onLectureReceived: (transfer: ReceivedLectureTransfer) => void;
  onTransferAck: (ack: {
    transferId: string;
    requestId?: string;
    lectureTitle: string;
    totalBytes: number;
    durationMs: number;
  }) => void;
};

type ConnectionResult = { ok: boolean; error?: string; peerId?: string };

export interface SharedSpaceConnectionPort {
  updateLocalIdentity(name: string, catalog: PeerLectureSummary[]): void;
  connectToCode(code: string): Promise<ConnectionResult>;
  claimLecture(code: string): Promise<ConnectionResult>;
  offerLecture(send: (peer: ConnectedPeer) => Promise<boolean>): Promise<{ code: string; expiresAt: number } | null>;
  cancelOffer(): void;
  sendLectureRequest(peerId: string, lectureId: string, lectureTitle: string, message: string): string | null;
  cancelLectureRequest(peerId: string, requestId: string): boolean;
  nudgeLectureRequest(peerId: string, requestId: string): boolean;
  declineLectureRequest(peerId: string, requestId: string, lectureTitle: string): boolean;
  destroy(): void;
}

export type ScopedLectureTransfer = {
  peerId: string;
  lecture: Lecture;
  scope: ShareScope;
  includedItems: string[];
  requestId?: string;
  note?: string;
};

export interface PeerTransferPort {
  sendScopedLecture(params: ScopedLectureTransfer): Promise<{ ok: boolean; totalBytes: number; durationMs: number; error?: string }>;
}
