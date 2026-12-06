import { PeerJsTransferAdapter } from "../adapters/driven/PeerJsTransferAdapter";
import type { SharedSpaceConnectionPort } from "../core/ports/PeerTransferPort";
import { ShareLectureUseCases } from "../core/usecases/ShareLectureUseCases";
import { SharedSpacePeerManager } from "../p2p/sharedSpacePeer";

export {
  loadHistory,
  loadOrCreateSpaceCode,
  loadRequests,
  loadSavedPeerName,
  saveHistory,
  savePeerName,
  saveRequests,
  type SharedHistoryEntry,
} from "../adapters/driven/BrowserSharedSpaceStorage";

export function createSharedSpaceSession(...args: ConstructorParameters<typeof SharedSpacePeerManager>): {
  manager: SharedSpaceConnectionPort;
  sharing: ShareLectureUseCases;
} {
  const manager = new SharedSpacePeerManager(...args);
  const sharing = new ShareLectureUseCases(new PeerJsTransferAdapter(manager), () => `shared-${crypto.randomUUID()}`);
  return { manager, sharing };
}
