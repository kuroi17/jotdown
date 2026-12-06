import type { Lecture, ShareScope } from "../domain/lecture.ts";
import { copyLectureForSharing, getLectureShareItems } from "../domain/lectureSharing.ts";
import type { PeerTransferPort } from "../ports/PeerTransferPort.ts";

export class ShareLectureUseCases {
  private readonly peerPort: PeerTransferPort;
  private readonly createSharedId: () => string;

  constructor(peerPort: PeerTransferPort, createSharedId: () => string) {
    this.peerPort = peerPort;
    this.createSharedId = createSharedId;
  }

  async sendLectureToPeer(params: {
    peerId: string;
    lecture: Lecture;
    scope: ShareScope;
    requestId?: string;
    note?: string;
  }): Promise<{ ok: boolean; totalBytes: number; durationMs: number; error?: string; scopedLecture: Lecture }> {
    const scopedLecture = copyLectureForSharing(params.lecture, params.scope, this.createSharedId());
    const sent = await this.peerPort.sendScopedLecture({
      peerId: params.peerId,
      lecture: scopedLecture,
      scope: params.scope,
      includedItems: getLectureShareItems(params.scope),
      requestId: params.requestId,
      note: params.note,
    });
    return { ...sent, scopedLecture };
  }
}
