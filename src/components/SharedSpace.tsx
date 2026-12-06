import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Lecture, LibraryFolder } from "../data";
import {
  createSharedSpaceSession,
  loadHistory,
  loadOrCreateSpaceCode,
  loadRequests,
  loadSavedPeerName,
  saveHistory,
  savePeerName,
  saveRequests,
  type SharedHistoryEntry,
} from "../composition/sharedSpace";
import type { ShareScope } from "../core/domain/lecture";
import {
  estimateLectureShareSize,
  getLectureShareItems,
  matchRequestedLecture,
  normalizeSpaceCode,
  summarizeLectureForCatalog,
  type LectureRequest,
} from "../core/domain/lectureSharing";
import type {
  ConnectedPeer,
  IncomingLectureRequest,
  ReceivedLectureTransfer,
  TransferProgress,
} from "../core/ports/PeerTransferPort";
import BackButton from "./BackButton";
import { ConfirmationDialog } from "./DeleteConfirmation";
import MyLectureRequests from "./MyLectureRequests";
import type { Toast } from "./feedback";

type RequestConfirmation =
  | { kind: "decline"; request: IncomingLectureRequest }
  | { kind: "cancel"; request: LectureRequest };

type Props = {
  lectures: Lecture[];
  folders: LibraryFolder[];
  onLibrary: () => void;
  onOpenLecture: (lectureId: string) => void;
  onReceiveLecture: (lecture: Lecture, fromName: string) => Promise<void>;
  toast: (toast: Toast) => void;
};

const incomingRequestPageSize = 5;
const defaultMessage = "I missed part of today's lecture. Could you share it?";

const panel = "rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 lg:p-7";
const tint = "bg-[color-mix(in_srgb,var(--violet)_7%,var(--surface))]";
const inset = panel + " " + tint;
const muted = "text-sm leading-relaxed text-[var(--muted)]";
const row = "flex flex-wrap items-center justify-between gap-2";
const stack = "flex flex-col gap-4";
const transferPage = "mt-4 grid w-full gap-4 md:grid-cols-2";
const secondary =
  "min-h-12 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold hover:border-[var(--violet)] disabled:opacity-50";
const primary =
  "min-h-12 rounded-lg bg-[var(--violet)] px-6 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-[var(--violet-dark)] disabled:opacity-50";
const link = "text-xs font-semibold text-[var(--violet)] hover:underline disabled:opacity-50";
const field =
  "mt-2 block min-h-12 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--navy)]";
const badge =
  "rounded-full bg-[color-mix(in_srgb,var(--teal)_9%,white)] px-3 py-1 text-xs font-semibold text-[var(--teal)]";
function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Card({
  title,
  extra,
  children,
  className = "",
}: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={panel + " " + className}>
      <header className={row + " mb-3"}>
        <h3 className="text-xl font-bold">{title}</h3>
        {extra}
      </header>
      {children}
    </section>
  );
}

export default function SharedSpace({
  lectures,
  folders,
  onLibrary,
  onOpenLecture,
  onReceiveLecture,
  toast,
}: Props) {
  const [peerName, setPeerName] = useState<string>(() => loadSavedPeerName());
  const [spaceCode, setSpaceCode] = useState<string>(() => loadOrCreateSpaceCode());
  const [connStatus, setConnStatus] = useState<"connecting" | "ready" | "error">("connecting");
  const [statusNotice, setStatusNotice] = useState("");
  const [connectedPeers, setConnectedPeers] = useState<ConnectedPeer[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<IncomingLectureRequest[]>([]);
  const [requestConfirmation, setRequestConfirmation] = useState<RequestConfirmation | null>(null);
  const [incomingRequestLimit, setIncomingRequestLimit] = useState(incomingRequestPageSize);
  const [transferProgress, setTransferProgress] = useState<TransferProgress | null>(null);
  const [history, setHistory] = useState<SharedHistoryEntry[]>(() => loadHistory());

  const [mode, setMode] = useState<"request" | "send" | "receive">("request");
  const [requests, setRequests] = useState<LectureRequest[]>(loadRequests);
  const [selectedPeerId, setSelectedPeerId] = useState<string>("");
  const [reqLectureId, setReqLectureId] = useState<string>("");
  const [reqCustomTitle, setReqCustomTitle] = useState<string>("");
  const [message, setMessage] = useState(defaultMessage);

  const [activeIncomingReqId, setActiveIncomingReqId] = useState<string | null>(null);
  const [sendLectureId, setSendLectureId] = useState<string>("");
  const [full, setFull] = useState(false);
  const [sendNote, setSendNote] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [offer, setOffer] = useState<{ code: string; expiresAt: number } | null>(null);
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerSentCount, setOfferSentCount] = useState(0);
  const [expiresIn, setExpiresIn] = useState(300);
  const [sendReceipt, setSendReceipt] = useState<{
    peerName: string;
    lectureTitle: string;
    note: string;
    items: string[];
    totalBytes: number;
    durationMs: number;
  } | null>(null);

  const [receiverCodeInput, setReceiverCodeInput] = useState("");
  const [receivePreview, setReceivePreview] = useState<ReceivedLectureTransfer | null>(null);
  const [receiveReceipt, setReceiveReceipt] = useState<ReceivedLectureTransfer | null>(null);
  const [receiverCodeBusy, setReceiverCodeBusy] = useState(false);
  const [receiverCodeFeedback, setReceiverCodeFeedback] = useState("");

  const [detail, setDetail] = useState<"pair" | "history" | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const sessionRef = useRef<ReturnType<typeof createSharedSpaceSession> | null>(null);
  const onReceiveLectureRef = useRef(onReceiveLecture);
  const lastClaimRef = useRef("");
  const shareScroll = useRef(0);
  const pendingScroll = useRef<number | null>(null);
  const sendWorkspace = useRef<HTMLDivElement>(null);
  const sendColumn = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (pendingScroll.current === null) return;
    sendWorkspace.current?.scrollTo({ top: pendingScroll.current, behavior: "instant" });
    sendColumn.current?.scrollTo({ top: pendingScroll.current, behavior: "instant" });
    pendingScroll.current = null;
  }, [offer]);

  useEffect(() => {
    saveRequests(requests);
  }, [requests]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  useEffect(() => {
    onReceiveLectureRef.current = onReceiveLecture;
  }, [onReceiveLecture]);

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) map.set(f.id, f.name);
    return map;
  }, [folders]);

  const localCatalog = useMemo(
    () =>
      lectures.map((lec) =>
        summarizeLectureForCatalog(
          lec,
          lec.folderId ? folderNameById.get(lec.folderId) : undefined,
        ),
      ),
    [lectures, folderNameById],
  );

  useEffect(() => {
    const session = createSharedSpaceSession(peerName, spaceCode, localCatalog, {
      onStatusChange: (status, msg) => {
        setConnStatus(status);
        if (msg) setStatusNotice(msg);
      },
      onCodeChange: (nextCode) => setSpaceCode(nextCode),
      onPeersChange: (peers) => setConnectedPeers(peers),
      onClaimRejected: (code) => {
        if (lastClaimRef.current === code) {
          setReceiverCodeBusy(false);
          setReceiverCodeFeedback(
            "Could not receive this lecture. Check the current code with the sender.",
          );
        }
      },
      onIncomingRequest: (req) => {
        setIncomingRequests((prev) => [req, ...prev.filter((r) => r.requestId !== req.requestId)]);
        setStatusNotice(`${req.fromName} requested "${req.lectureTitle}".`);
      },
      onRequestCanceled: (requestId) => {
        setIncomingRequests((prev) => prev.filter((r) => r.requestId !== requestId));
        setActiveIncomingReqId((cur) => (cur === requestId ? null : cur));
      },
      onRequestNudged: (requestId) => {
        setIncomingRequests((prev) =>
          prev.map((r) => (r.requestId === requestId ? { ...r, nudged: true } : r)),
        );
      },
      onRequestDeclined: (requestId, lectureTitle, fromName) => {
        updatePendingRequest(requestId, { status: "Declined" });
        setStatusNotice(`${fromName} declined the request for "${lectureTitle}".`);
      },
      onTransferProgress: (progress) => setTransferProgress(progress),
      onLectureReceived: (transfer) => {
        if (!transfer.requestId) {
          lastClaimRef.current = "";
          setReceiverCodeFeedback("");
          setReceiverCodeBusy(false);
          setReceivePreview(transfer);
          return;
        }
        const requestId = transfer.requestId;
        void saveReceivedTransfer(transfer).then((saved) => {
          if (!saved) return;
          updatePendingRequest(requestId, { status: "Approved", lectureId: transfer.lecture.id });
          setStatusNotice("");
        });
      },
      onTransferAck: () => {
      },
    });
    sessionRef.current = session;
    return () => {
      session.manager.destroy();
      sessionRef.current = null;
    };
  }, []);

  useEffect(() => {
    sessionRef.current?.manager.updateLocalIdentity(peerName, localCatalog);
  }, [peerName, localCatalog]);

  useEffect(() => {
    if (detail) dialog.current?.showModal();
  }, [detail]);

  useEffect(() => {
    if (!offer) return;
    const tick = () => setExpiresIn(Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [offer]);

  const receivingPercent =
    transferProgress?.direction === "receiving" ? transferProgress.percent : null;
  useEffect(() => {
    if (!receiverCodeBusy) return;
    const timer = window.setTimeout(() => {
      lastClaimRef.current = "";
      setReceiverCodeBusy(false);
      setReceiverCodeFeedback("The transfer did not finish. Enter the code again to retry.");
    }, 60_000);
    return () => window.clearTimeout(timer);
  }, [receiverCodeBusy, receivingPercent]);

  useEffect(() => {
    if (connectedPeers.length > 0) {
      if (!selectedPeerId || !connectedPeers.some((p) => p.peerId === selectedPeerId)) {
        setSelectedPeerId(connectedPeers[0].peerId);
      }
    } else {
      setSelectedPeerId("");
    }
  }, [connectedPeers, selectedPeerId]);

  useEffect(() => {
    if (lectures.length > 0 && (!sendLectureId || !lectures.some((l) => l.id === sendLectureId))) {
      setSendLectureId(lectures[0].id);
    }
  }, [lectures, sendLectureId]);

  const selectedPeer = connectedPeers.find((p) => p.peerId === selectedPeerId) || null;
  const selectedPeerLectures = selectedPeer?.lectures || [];

  useEffect(() => {
    if (selectedPeerLectures.length > 0) {
      if (!reqLectureId || !selectedPeerLectures.some((l) => l.id === reqLectureId)) {
        setReqLectureId(selectedPeerLectures[0].id);
      }
    } else {
      setReqLectureId("");
    }
  }, [selectedPeerId, selectedPeerLectures, reqLectureId]);

  const selectedRequest = incomingRequests.find((req) => req.requestId === activeIncomingReqId);
  const shownIncomingRequests = incomingRequests.slice(0, incomingRequestLimit);
  const requester = connectedPeers.find((peer) => peer.peerId === selectedRequest?.fromPeerId);
  const selectedSendLecture = selectedRequest
    ? matchRequestedLecture(lectures, selectedRequest)
    : lectures.find((lecture) => lecture.id === sendLectureId) ?? lectures[0];

  const shareScope: ShareScope = full ? "full" : "raw";
  const items = getLectureShareItems(shareScope);

  const rawSizeStats = useMemo(
    () => (selectedSendLecture ? estimateLectureShareSize(selectedSendLecture, "raw") : null),
    [selectedSendLecture],
  );
  const fullSizeStats = useMemo(
    () => (selectedSendLecture ? estimateLectureShareSize(selectedSendLecture, "full") : null),
    [selectedSendLecture],
  );
  const sizeStats = full ? fullSizeStats : rawSizeStats;

  async function copyCode(code: string, message: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast({ message, tone: "success" });
    } catch {
      toast({ message: "Could not copy the code. You can select and copy it manually." });
    }
  }

  async function handleConnectByCode(e?: React.FormEvent) {
    e?.preventDefault();
    const cleaned = normalizeSpaceCode(joinCodeInput);
    if (!cleaned) {
      setJoinFeedback("Enter a classmate's pairing code (e.g. JOT-4826).");
      return;
    }
    setJoinBusy(true);
    setJoinFeedback("");
    const res = await sessionRef.current?.manager.connectToCode(cleaned);
    setJoinBusy(false);
    if (res?.ok && res.peerId) {
      setSelectedPeerId(res.peerId);
      setJoinCodeInput("");
      setJoinFeedback("");
      setStatusNotice("");
      if (detail === "pair") dialog.current?.close();
    } else {
      setJoinFeedback(res?.error || "Could not connect to that pairing code.");
    }
  }

  async function saveReceivedTransfer(transfer: ReceivedLectureTransfer) {
    try {
      await onReceiveLectureRef.current(transfer.lecture, transfer.fromName);
    } catch {
      toast({ message: "Could not save the received lecture." });
      return false;
    }
    const entry: SharedHistoryEntry = {
      id: transfer.transferId,
      direction: "received",
      title: transfer.lecture.title,
      peerName: transfer.fromName,
      lectureId: transfer.lecture.id,
      timestamp: Date.now(),
      sizeLabel: formatBytes(transfer.totalBytes),
    };
    setHistory((prev) => [entry, ...prev.filter(({ id }) => id !== entry.id)].slice(0, 12));
    return true;
  }

  async function saveReceivePreview() {
    if (!receivePreview) return;
    if (!await saveReceivedTransfer(receivePreview)) return;
    setReceiveReceipt(receivePreview);
    setReceivePreview((current) => current?.transferId === receivePreview.transferId ? null : current);
    setReceiverCodeInput("");
  }

  async function handleReceiverPasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = receiverCodeInput;
    if (!/^\d{6}$/.test(code) || receiverCodeBusy || receivePreview) return;
    lastClaimRef.current = code;
    setReceiveReceipt(null);
    setReceiverCodeFeedback("");
    setReceiverCodeBusy(true);
    const res = await sessionRef.current?.manager.claimLecture(code);
    if (!res?.ok) {
      lastClaimRef.current = "";
      setReceiverCodeBusy(false);
      setReceiverCodeFeedback(
        res?.error || "Could not connect. Make sure the sender has JotDown open.",
      );
    }
  }

  async function handleSendSubmit(e: React.FormEvent) {
    e.preventDefault();
    const manager = sessionRef.current?.manager;
    if (!selectedSendLecture || !manager || isSending || offerBusy) return;
    if (selectedRequest) {
      if (requester) await executeSendLecture(requester, selectedRequest.requestId);
      return;
    }
    if (!offer) shareScroll.current = Math.max(sendWorkspace.current?.scrollTop ?? 0, sendColumn.current?.scrollTop ?? 0);
    setOfferBusy(true);
    setStatusNotice("");
    const nextOffer = await manager
      .offerLecture(async (recipient) => {
        const sent = await executeSendLecture(recipient);
        if (sent) setOfferSentCount((count) => count + 1);
        return sent;
      })
      .catch(() => null);
    setOfferBusy(false);
    if (nextOffer) {
      pendingScroll.current = 0;
      setExpiresIn(300);
      setOfferSentCount(0);
    } else {
      setStatusNotice("Could not generate a passcode. Try again.");
    }
    setOffer(nextOffer);
  }

  function cancelOffer() {
    sessionRef.current?.manager.cancelOffer();
    setOffer(null);
  }

  async function executeSendLecture(recipient: ConnectedPeer, requestId?: string) {
    const sharing = sessionRef.current?.sharing;
    if (!selectedSendLecture || !sharing) return false;
    setIsSending(true);
    setStatusNotice("");
    const res = await sharing
      .sendLectureToPeer({
        peerId: recipient.peerId,
        lecture: selectedSendLecture,
        scope: shareScope,
        requestId,
        note: sendNote.trim() || undefined,
      })
      .catch(() => ({
        ok: false,
        totalBytes: 0,
        durationMs: 0,
        error: "Transfer interrupted. Generate another code to retry.",
      }));
    setIsSending(false);
    if (res.ok) {
      if (requestId) {
        setIncomingRequests((prev) => prev.filter((req) => req.requestId !== requestId));
        setActiveIncomingReqId(null);
        setSendReceipt({
          peerName: recipient.name,
          lectureTitle: selectedSendLecture.title,
          note: sendNote.trim(),
          items,
          totalBytes: res.totalBytes,
          durationMs: res.durationMs,
        });
      }
      const entry: SharedHistoryEntry = {
        id: crypto.randomUUID(),
        direction: "sent",
        title: selectedSendLecture.title,
        peerName: recipient.name,
        lectureId: selectedSendLecture.id,
        timestamp: Date.now(),
        sizeLabel: formatBytes(res.totalBytes),
      };
      setHistory((prev) => [entry, ...prev].slice(0, 12));
    } else {
      setTransferProgress(null);
      setStatusNotice(res.error || "Failed to send lecture over WebRTC.");
    }
    return res.ok;
  }

  function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    const manager = sessionRef.current?.manager;
    if (!selectedPeer || !manager) return;
    const chosenSummary = selectedPeerLectures.find((l) => l.id === reqLectureId);
    const title = chosenSummary?.title || reqCustomTitle.trim();
    if (!title) return;
    const reqId = manager.sendLectureRequest(
      selectedPeer.peerId,
      chosenSummary?.id || "",
      title,
      message.trim(),
    );
    if (reqId) {
      const request: LectureRequest = {
        id: reqId,
        peerId: selectedPeer.peerId,
        peerName: selectedPeer.name,
        title,
        sentAt: Date.now(),
        status: "Pending",
      };
      setRequests(previous => [request, ...previous]);
      setReqCustomTitle("");
      setMessage(defaultMessage);
      setStatusNotice("");
    } else {
      setStatusNotice("Connection closed. Reconnect with your classmate's pairing code.");
    }
  }

  function updatePendingRequest(id: string, changes: Partial<LectureRequest>) {
    setRequests(previous => previous.map(request =>
      request.id === id && request.status === "Pending" ? { ...request, ...changes } : request
    ));
  }

  function remindRequest(request: LectureRequest) {
    if (sessionRef.current?.manager.nudgeLectureRequest(request.peerId, request.id)) {
      updatePendingRequest(request.id, { reminded: true });
      setStatusNotice(`Reminder sent to ${request.peerName}.`);
    } else {
      setStatusNotice(`Reconnect with ${request.peerName} to send a reminder.`);
    }
  }

  function cancelRequest(request: LectureRequest) {
    if (sessionRef.current?.manager.cancelLectureRequest(request.peerId, request.id)) {
      setRequests(previous => previous.filter(item => item.id !== request.id));
      setStatusNotice("Request canceled.");
    } else {
      setStatusNotice(`Reconnect with ${request.peerName} to cancel the request.`);
    }
  }

  function declineIncomingRequest(request: IncomingLectureRequest) {
    if (!sessionRef.current?.manager.declineLectureRequest(request.fromPeerId, request.requestId, request.lectureTitle)) {
      setStatusNotice(`Reconnect with ${request.fromName} to decline the request.`);
      return;
    }
    setIncomingRequests(previous => previous.filter(item => item.requestId !== request.requestId));
    setActiveIncomingReqId(current => current === request.requestId ? null : current);
    setStatusNotice("");
  }

  function confirmRequestAction(action: RequestConfirmation) {
    if (action.kind === "decline") {
      const request = incomingRequests.find(item => item.requestId === action.request.requestId);
      if (request) declineIncomingRequest(request);
    } else {
      const request = requests.find(item => item.id === action.request.id && item.status === "Pending");
      if (request) cancelRequest(request);
    }
  }

  const historyList = (
    <>
      {history.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">
          Shared lectures transferred directly between devices will appear here.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {history.map((entry) => (
            <div
              key={entry.id}
              className="border-b border-[var(--line)] pb-2.5 last:border-0 last:pb-0"
            >
              <strong className="block truncate text-xs">{entry.title}</strong>
              <div className="my-0.5 text-[11px] text-[var(--teal)]">
                {entry.direction === "received" ? `From ${entry.peerName}` : `To ${entry.peerName}`}{" "}
                · {entry.sizeLabel} · {formatShortTime(entry.timestamp)}
              </div>
              {entry.lectureId ? (
                <button
                  className={link}
                  onClick={() => {
                    dialog.current?.close();
                    onOpenLecture(entry.lectureId!);
                  }}
                >
                  Open in Library →
                </button>
              ) : (
                <button
                  className={link}
                  onClick={() => {
                    dialog.current?.close();
                    onLibrary();
                  }}
                >
                  Open in Library →
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );

  return (
    <section
      aria-label="Shared Space"
      data-mode={mode}
      className="shared-space flex min-h-0 min-w-0 flex-1 flex-col text-sm text-[var(--navy)]"
    >
      <h1 className="sr-only">Shared Space</h1>
      <div className={row + " shrink-0"}>
        <div
          role="tablist"
          aria-label="Shared Space mode"
          className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[var(--line)] bg-[var(--lavender)] p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "request"}
            disabled={isSending || offerBusy}
            onClick={() => {
              cancelOffer();
              setMode("request");
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition sm:px-5 ${
              mode === "request"
                ? "bg-[var(--violet)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--navy)]"
            }`}
          >
            Request a Lecture
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "send"}
            disabled={isSending || offerBusy}
            onClick={() => {
              setMode("send");
              setSendReceipt(null);
              cancelOffer();
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition sm:px-5 ${
              mode === "send"
                ? "bg-[var(--violet)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--navy)]"
            }`}
          >
            Send a Lecture
            {incomingRequests.length > 0 && (
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">
                {incomingRequests.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "receive"}
            disabled={isSending || offerBusy}
            onClick={() => {
              cancelOffer();
              setMode("receive");
            }}
            className={`rounded-xl px-3 py-2.5 text-sm font-bold transition sm:px-5 ${
              mode === "receive"
                ? "bg-[var(--violet)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--navy)]"
            }`}
          >
            Receive a Lecture
          </button>
        </div>
        <button type="button" className={secondary + " px-3"} onClick={() => setDetail("history")}>
          History
        </button>
      </div>

      {transferProgress && (
        <div className={inset + " mt-5"} role="status" aria-live="polite">
          <div className={row}>
            <strong>
              {transferProgress.direction === "sending" ? "Sending" : "Receiving"} “
              {transferProgress.lectureTitle}”{" "}
              {transferProgress.direction === "sending" ? "to" : "from"} {transferProgress.peerName}
              …
            </strong>
            <span className="font-bold text-[var(--violet)]">{transferProgress.percent}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--line)]">
            <div
              className="h-full bg-[var(--violet)] transition-all"
              style={{ width: `${Math.max(4, transferProgress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {mode === "send" ? (
        <div ref={sendWorkspace} className="shared-send-workspace mt-3 grid min-h-0 flex-1 items-start gap-3">
          <div ref={sendColumn} className={stack + " shared-send-form-column"}>
            {sendReceipt ? (
              <section className={panel + " space-y-4"}>
                <div>
                  <h2 className="text-2xl font-bold">Lecture sent to {sendReceipt.peerName}</h2>
                  <p className={muted}>
                    Direct WebRTC P2P transfer complete ({formatBytes(sendReceipt.totalBytes)} in{" "}
                    {(sendReceipt.durationMs / 1000).toFixed(1)}s).
                  </p>
                </div>
                <div className={inset}>
                  <h3 className="text-lg font-bold">{sendReceipt.lectureTitle}</h3>
                  {sendReceipt.note && <p className={muted + " mt-2"}>“{sendReceipt.note}”</p>}
                  <ul className="mt-4 font-semibold">
                    {sendReceipt.items.map((f) => (
                      <li key={f}>✓ &nbsp;{f}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  className={primary}
                  onClick={() => {
                    setSendReceipt(null);
                    cancelOffer();
                    setSendNote("");
                  }}
                >
                  Send another lecture
                </button>
              </section>
            ) : offer ? (
              <section className={panel + " space-y-4"}>
                <div className={row}>
                  <div>
                    <BackButton
                      destination="Share Lecture"
                      disabled={isSending || offerBusy}
                      onBack={() => {
                        pendingScroll.current = shareScroll.current;
                        cancelOffer();
                      }}
                    />
                    <h2 className="text-2xl font-bold">Share Passcode</h2>
                    <p className={muted}>
                      Share the same code with each classmate. Both devices must stay open on
                      JotDown.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    Expires in {formatCountdown(expiresIn)}
                  </span>
                </div>

                <div className={inset + " space-y-4"}>
                  <span className="block text-xs font-bold tracking-wider text-[var(--violet)]">
                    LECTURE CODE
                  </span>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-5 py-5">
                    <strong className="text-4xl font-extrabold tracking-[0.2em] text-[var(--navy)]">
                      {offer.code}
                    </strong>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => {
                          void copyCode(offer.code, "Lecture code copied.");
                        }}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className={secondary}
                        disabled={isSending || offerBusy}
                        onClick={handleSendSubmit}
                      >
                        Generate new code
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--muted)]">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--violet)]" />
                    {isSending
                      ? "Receiver connected! Sending lecture…"
                      : expiresIn === 0
                        ? "Code expired. Generate a new code."
                        : "Waiting for receiver to enter code…"}
                  </div>
                </div>

                {offerSentCount > 0 && (
                  <p role="status" className={muted}>
                    Sent to {offerSentCount} {offerSentCount === 1 ? "classmate" : "classmates"}.
                  </p>
                )}

                <div className={panel + " space-y-1.5"}>
                  <div className={row}>
                    <strong>{selectedSendLecture?.title}</strong>
                    <span className={muted}>{items.length} items selected</span>
                  </div>
                  {sendNote && <p className={muted}>“{sendNote}”</p>}
                </div>
              </section>
            ) : (
              <form
                className={panel + " shared-send-form"}
                onSubmit={handleSendSubmit}
              >
                <div>
                  <h2 className="text-2xl leading-tight font-bold">Share Lecture</h2>
                  <p className="shared-send-description mt-1 leading-normal text-[var(--muted)]">
                    Choose what to share, then send it to the requester or generate a passcode for
                    classmates.
                  </p>
                </div>

                {selectedRequest && (
                  <div className={row}>
                    <strong>Send to {selectedRequest.fromName}</strong>
                    <button
                      type="button"
                      className={link}
                      disabled={isSending}
                      onClick={() => setActiveIncomingReqId(null)}
                    >
                      Clear requester
                    </button>
                    {!requester && <p className={muted}>The requester is disconnected.</p>}
                  </div>
                )}
                <label className="block font-semibold">
                  Select lecture
                  <select
                    className={field + " shared-send-field font-normal"}
                    value={selectedSendLecture?.id ?? ""}
                    disabled={Boolean(selectedRequest) || isSending || offerBusy}
                    onChange={(e) => setSendLectureId(e.target.value)}
                  >
                    {!selectedSendLecture && (
                      <option value="">
                        {selectedRequest ? "No matching lecture" : "No lectures in your library yet"}
                      </option>
                    )}
                    {lectures.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} ({item.slides.length} slides)
                      </option>
                    ))}
                  </select>
                </label>

                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 font-semibold">Choose what to share</legend>
                  {[false, true].map((all) => {
                    const stats = all ? fullSizeStats : rawSizeStats;
                    return (
                      <label
                        key={String(all)}
                        className={
                          "flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 " +
                          (all === full ? "border-[var(--violet)] " + tint : "border-[var(--line)]")
                        }
                      >
                        <input
                          type="radio"
                          name="send-scope"
                          className="mt-1 accent-[var(--violet)]"
                          checked={all === full}
                          onChange={() => setFull(all)}
                        />
                        <span className="flex-1">
                          <span className={row}>
                            <strong className="block">
                              {all ? "Full lecture" : "Lecture + raw transcript only"}
                            </strong>
                            {stats && (
                              <span className="rounded-full bg-[var(--lavender)] px-2.5 py-0.5 text-xs font-semibold text-[var(--violet)]">
                                {all ? 4 : 2} items · {formatBytes(stats.totalBytes)}
                              </span>
                            )}
                          </span>
                          {!all && (
                            <small className="block font-bold text-[var(--violet)]">
                              PRIVACY-FIRST DEFAULT
                            </small>
                          )}
                          <span className="shared-send-description leading-normal text-[var(--muted)]">
                            {all
                              ? "Includes slides, raw transcript, personal notes, and AI-polished notes."
                              : "Share slides and raw transcript only. Personal and AI-polished notes stay on this device."}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>

                <label className="block font-semibold">
                  Note (optional)
                  <textarea
                    className={field + " shared-send-field shared-send-note font-normal"}
                    placeholder="Add a short note for your classmate..."
                    value={sendNote}
                    onChange={(e) => setSendNote(e.target.value)}
                  />
                </label>

                <div className={row}>
                  <span className="shared-send-description text-[var(--muted)]">
                    {selectedSendLecture && sizeStats
                      ? `${selectedSendLecture.title} · ${items.length} items (${formatBytes(sizeStats.totalBytes)})`
                      : "Select a lecture to share"}
                  </span>
                  <div className="ml-auto flex flex-wrap justify-end gap-2">
                    {selectedRequest && (
                      <button type="button" className={secondary}
                        disabled={!requester || isSending || offerBusy}
                        onClick={() => setRequestConfirmation({ kind: "decline", request: selectedRequest })}>
                        Decline request
                      </button>
                    )}
                    <button type="submit"
                      disabled={!selectedSendLecture || isSending || offerBusy || Boolean(selectedRequest && !requester)}
                      className={primary}>
                      {selectedRequest ? "Send lecture" : offerBusy ? "Generating..." : "Generate Passcode"}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          <aside className={stack + " shared-send-requests-column"}>
            {incomingRequests.length > 0 && (
              <Card title="Pending requests" className="shared-send-requests">
                <ul aria-label="Pending requests" tabIndex={0} className={stack + " max-h-[28rem] overflow-y-auto overscroll-contain pr-1"}>
                  {shownIncomingRequests.map((request) => {
                    const lecture = matchRequestedLecture(lectures, request);
                    const connected = connectedPeers.some(
                      (peer) => peer.peerId === request.fromPeerId,
                    );
                    return (
                      <li key={request.requestId}>
                        <button type="button" aria-pressed={selectedRequest?.requestId === request.requestId}
                          disabled={isSending || offerBusy || Boolean(offer)}
                          className={`block w-full rounded-xl border p-3 text-left [overflow-wrap:anywhere] hover:border-[var(--violet)] disabled:opacity-60 ${
                            selectedRequest?.requestId === request.requestId ? "border-[var(--violet)] " + tint : "border-[var(--line)]"
                          }`}
                          onClick={() => {
                            setActiveIncomingReqId(request.requestId);
                            setSendReceipt(null);
                            setFull(false);
                            setSendNote("");
                            setStatusNotice("");
                          }}>
                          <strong>{request.lectureTitle}</strong>
                          <span className={muted + " block"}>
                            From {request.fromName}
                            {request.nudged ? " (reminder sent)" : ""}
                          </span>
                          {request.message && <span className={muted + " block"}>{request.message}</span>}
                          {!lecture && <span className={muted + " block"}>No unique lecture match.</span>}
                          {!connected && <span className={muted + " block"}>Requester disconnected.</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p role="status" className="text-[var(--muted)]">
                    Showing {shownIncomingRequests.length} out of {incomingRequests.length}
                  </p>
                  {shownIncomingRequests.length < incomingRequests.length && (
                    <button type="button" className={link}
                      onClick={() => setIncomingRequestLimit(limit => limit + incomingRequestPageSize)}>
                      Show more
                    </button>
                  )}
                </div>
              </Card>
            )}
          </aside>
        </div>
      ) : mode === "receive" ? (
        <div className={transferPage}>
          <Card title="Receive a Lecture">
            <form className="space-y-4" onSubmit={handleReceiverPasscodeSubmit}>
              <div className="grid gap-3">
                <label className="block font-semibold">
                  Six-digit passcode
                  <input
                    type="text"
                    placeholder="123456"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={receiverCodeBusy || Boolean(receivePreview)}
                    className="mt-2 block min-h-20 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-4 text-center font-mono text-3xl tracking-[0.25em] text-[var(--navy)]"
                    value={receiverCodeInput}
                    onChange={(e) => {
                      setReceiverCodeInput(e.target.value.replace(/\D/g, ""));
                      setReceiverCodeFeedback("");
                    }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={
                    receiverCodeBusy ||
                    receiverCodeInput.length !== 6 ||
                    Boolean(receivePreview) ||
                    connStatus !== "ready"
                  }
                  className={primary + " w-full"}
                >
                  {receiverCodeBusy ? "Loading lecture…" : "Check passcode"}
                </button>
              </div>
              {receiverCodeFeedback && (
                <p role="alert" className="text-sm text-red-600">
                  {receiverCodeFeedback}
                </p>
              )}
              <p className={muted}>
                Keep JotDown open on both devices while the lecture transfers.
              </p>
            </form>
          </Card>

          <Card title="Lecture details">
            {receivePreview ? (
              <div className={stack}>
                <div>
                  <h4 className="break-words text-xl font-bold">{receivePreview.lecture.title}</h4>
                  <p className={muted}>
                    From {receivePreview.fromName} · {receivePreview.lecture.slides.length}{" "}
                    {receivePreview.lecture.slides.length === 1 ? "slide" : "slides"}
                  </p>
                </div>
                <div>
                  <h4 className="font-semibold">Included materials</h4>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
                    {receivePreview.includedItems.map((item) => (
                      <li key={item} className="rounded-lg border border-[var(--line)] px-4 py-3">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                {receivePreview.note && <p className={muted}>{receivePreview.note}</p>}
                <div>
                  <button
                    type="button"
                    className={primary + " w-full"}
                    onClick={saveReceivePreview}
                  >
                    Save to My Library
                  </button>
                </div>
              </div>
            ) : receiveReceipt ? (
              <div className={stack}>
                <p role="status" className={muted}>
                  {receiveReceipt.lecture.title} was saved to My Library.
                </p>
                <div>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => onOpenLecture(receiveReceipt.lecture.id)}
                  >
                    Open lecture
                  </button>
                </div>
              </div>
            ) : (
              <p role="status" className={muted + " " + tint + " rounded-xl px-4 py-5"}>
                {receiverCodeBusy
                  ? "Waiting for the lecture from the sender."
                  : "Enter a passcode to see what the sender shared."}
              </p>
            )}
          </Card>
        </div>
      ) : (
        <div className={transferPage + " items-start lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"}>
          <Card title="Request a Lecture">
            <form onSubmit={handleRequestSubmit}>
              <div className={stack}>
                <div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="min-w-40 flex-1 font-semibold">
                      Classmate
                      <select
                        className={field + " font-normal disabled:appearance-none"}
                        value={selectedPeerId}
                        disabled={connectedPeers.length === 0}
                        onChange={(e) => setSelectedPeerId(e.target.value)}
                      >
                        {connectedPeers.length === 0 && (
                          <option value="">No classmates connected</option>
                        )}
                        {connectedPeers.map((peer) => (
                          <option key={peer.peerId} value={peer.peerId}>
                            {peer.name} ({peer.code})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className={secondary + " shrink-0"}
                      onClick={() => {
                        setJoinFeedback("");
                        setDetail("pair");
                      }}
                    >
                      {selectedPeer ? "Pair another" : "Connect by code"}
                    </button>
                  </div>
                </div>
                {selectedPeerLectures.length > 0 ? (
                  <label className="block font-semibold">
                    Lecture
                    <select
                      className={field + " font-normal"}
                      value={reqLectureId}
                      onChange={(e) => setReqLectureId(e.target.value)}
                    >
                      {selectedPeerLectures.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title} ({item.slideCount} slides)
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="block font-semibold">
                    Lecture title
                    <input
                      className={field + " font-normal"}
                      value={reqCustomTitle}
                      disabled={!selectedPeer}
                      onChange={(e) => setReqCustomTitle(e.target.value)}
                    />
                  </label>
                )}
                <label className="block font-semibold">
                  Message (optional)
                  <textarea
                    className={field + " min-h-32 font-normal lg:min-h-40"}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </label>
              </div>
              <div className="mt-4 flex justify-end">
                <button type="submit" className={primary}
                  disabled={!selectedPeer || (selectedPeerLectures.length > 0 ? !reqLectureId : !reqCustomTitle.trim())}>
                  Send request
                </button>
              </div>
            </form>
          </Card>
          <Card title="My Requests">
            <MyLectureRequests requests={requests} onRemind={remindRequest}
              onCancel={request => setRequestConfirmation({ kind: "cancel", request })}
              onOpenLecture={onOpenLecture} />
          </Card>
        </div>
      )}

      {statusNotice && (
        <p role="status" className={muted + " mt-4"}>
          {statusNotice}
        </p>
      )}

      {requestConfirmation && (
        <ConfirmationDialog
          destructive
          title={requestConfirmation.kind === "decline" ? "Decline this request?" : "Cancel this request?"}
          description={requestConfirmation.kind === "decline"
            ? `${requestConfirmation.request.fromName} will be notified that you declined their request for “${requestConfirmation.request.lectureTitle}”.`
            : `${requestConfirmation.request.peerName} will be notified that you canceled your request for “${requestConfirmation.request.title}”.`}
          confirmLabel={requestConfirmation.kind === "decline" ? "Decline request" : "Cancel request"}
          cancelLabel="Keep request"
          onConfirm={() => confirmRequestAction(requestConfirmation)}
          onClose={() => setRequestConfirmation(null)}
        />
      )}

      <dialog
        ref={dialog}
        onClose={() => setDetail(null)}
        aria-labelledby="shared-dialog-title"
        className={
          panel +
          " fixed inset-0 m-auto w-[min(92vw,34rem)] max-h-[85vh] overflow-y-auto p-5 backdrop:bg-black/40"
        }
      >
        {detail === "pair" ? (
          <div className="space-y-3.5">
            <div className="text-center">
              <h2 id="shared-dialog-title" className="text-lg font-bold">
                Pair a classmate&apos;s device
              </h2>
              <p className={muted + " mt-0.5 text-xs"}>
                Share your code below, or enter your classmate&apos;s code to connect directly.
              </p>
            </div>

            <div className={inset + " flex flex-col items-center gap-1.5 py-3.5 text-center"}>
              <span className={badge}>YOUR PAIRING CODE</span>
              <strong className="text-2xl font-extrabold tracking-widest text-[var(--navy)]">
                {spaceCode}
              </strong>
              <button
                type="button"
                className={link}
                onClick={() => {
                  void copyCode(spaceCode, "Pairing code copied.");
                }}
              >
                Copy code
              </button>
              <small className={muted + " text-xs"}>
                Direct WebRTC P2P · No lecture data stored on servers
              </small>
            </div>

            <label className="block text-sm font-semibold">
              Your display name
              <input
                type="text"
                className="mt-1.5 block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-normal text-[var(--navy)]"
                value={peerName}
                onChange={(e) => setPeerName(savePeerName(e.target.value))}
                placeholder="e.g. Jyvhan"
              />
            </label>

            <form
              className="space-y-2 border-t border-[var(--line)] pt-3"
              onSubmit={handleConnectByCode}
            >
              <label className="block text-sm font-semibold">
                Connect using classmate&apos;s code
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    className="block w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm uppercase tracking-wider text-[var(--navy)] placeholder:normal-case"
                    placeholder="ex. JOT-123"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={joinBusy || !joinCodeInput.trim()}
                    className={primary}
                  >
                    {joinBusy ? "Connecting…" : "Connect"}
                  </button>
                </div>
              </label>
              {joinFeedback && <p className="text-xs font-medium text-red-600">{joinFeedback}</p>}
            </form>

            <div className="flex justify-end pt-1">
              <button type="button" className={secondary} onClick={() => dialog.current?.close()}>
                Done
              </button>
            </div>
          </div>
        ) : detail === "history" ? (
          <>
            <h2 id="shared-dialog-title" className="mb-3 text-xl font-bold">
              History
            </h2>
            {historyList}
            <button
              autoFocus
              type="button"
              className={secondary + " mt-5"}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </>
        ) : null}
      </dialog>
    </section>
  );
}
