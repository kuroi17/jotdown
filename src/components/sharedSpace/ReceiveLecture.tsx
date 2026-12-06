import type { FormEvent } from "react";
import type { ReceivedLectureTransfer } from "../../core/ports/PeerTransferPort";
import { Card } from "./Card";
import { muted, primary, secondary, stack, tint, transferPage } from "./styles";

type ReceiveLectureProps = {
  code: string;
  ready: boolean;
  busy: boolean;
  feedback: string;
  preview: ReceivedLectureTransfer | null;
  receipt: ReceivedLectureTransfer | null;
  onCodeChange: (code: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onSave: () => void;
  onOpenLecture: (lectureId: string) => void;
};

export function ReceiveLecture({
  code,
  ready,
  busy,
  feedback,
  preview,
  receipt,
  onCodeChange,
  onSubmit,
  onSave,
  onOpenLecture,
}: ReceiveLectureProps) {
  return (
    <div className={transferPage}>
      <Card title="Receive a Lecture">
        <form className="space-y-4" onSubmit={onSubmit}>
          <div className="grid gap-3">
            <label className="block font-semibold">
              Six-digit passcode
              <input
                type="text"
                placeholder="123456"
                inputMode="numeric"
                maxLength={6}
                disabled={busy || Boolean(preview)}
                className="mt-2 block min-h-20 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-4 text-center font-mono text-3xl tracking-[0.25em] text-[var(--navy)]"
                value={code}
                onChange={(event) => onCodeChange(event.target.value)}
              />
            </label>
            <button
              type="submit"
              disabled={
                busy ||
                code.length !== 6 ||
                Boolean(preview) ||
                !ready
              }
              className={primary + " w-full"}
            >
              {busy ? "Loading lecture…" : "Check passcode"}
            </button>
          </div>
          {feedback && (
            <p role="alert" className="text-sm text-red-600">
              {feedback}
            </p>
          )}
          <p className={muted}>
            Keep JotDown open on both devices while the lecture transfers.
          </p>
        </form>
      </Card>

      <Card title="Lecture details">
        {preview ? (
          <div className={stack}>
            <div>
              <h4 className="break-words text-xl font-bold">{preview.lecture.title}</h4>
              <p className={muted}>
                From {preview.fromName} · {preview.lecture.slides.length}{" "}
                {preview.lecture.slides.length === 1 ? "slide" : "slides"}
              </p>
            </div>
            <div>
              <h4 className="font-semibold">Included materials</h4>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
                {preview.includedItems.map((item) => (
                  <li key={item} className="rounded-lg border border-[var(--line)] px-4 py-3">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            {preview.note && <p className={muted}>{preview.note}</p>}
            <div>
              <button
                type="button"
                className={primary + " w-full"}
                onClick={onSave}
              >
                Save to My Library
              </button>
            </div>
          </div>
        ) : receipt ? (
          <div className={stack}>
            <p role="status" className={muted}>
              {receipt.lecture.title} was saved to My Library.
            </p>
            <div>
              <button
                type="button"
                className={secondary}
                onClick={() => onOpenLecture(receipt.lecture.id)}
              >
                Open lecture
              </button>
            </div>
          </div>
        ) : (
          <p role="status" className={muted + " " + tint + " rounded-xl px-4 py-5"}>
            {busy
              ? "Waiting for the lecture from the sender."
              : "Enter a passcode to see what the sender shared."}
          </p>
        )}
      </Card>
    </div>
  );
}
