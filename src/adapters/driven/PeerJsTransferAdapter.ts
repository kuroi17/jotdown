import type { PeerTransferPort, ScopedLectureTransfer } from "../../core/ports/PeerTransferPort";
import type { SharedSpacePeerManager } from "../../p2p/sharedSpacePeer";

export class PeerJsTransferAdapter implements PeerTransferPort {
  private readonly manager: Pick<SharedSpacePeerManager, "sendLecture">;

  constructor(manager: Pick<SharedSpacePeerManager, "sendLecture">) {
    this.manager = manager;
  }

  sendScopedLecture({ peerId, lecture, ...metadata }: ScopedLectureTransfer) {
    return this.manager.sendLecture(peerId, lecture, metadata);
  }
}
