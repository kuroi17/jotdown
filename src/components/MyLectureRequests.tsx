import { useId, useLayoutEffect, useRef, useState } from "react";
import type { LectureRequest } from "../core/domain/lectureSharing";
import JotMascot from "./JotMascot";

const statuses = ["Pending", "Approved", "Declined"] as const;
type RequestStatus = LectureRequest["status"];

const pageSize = 5;
const sentTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function MyLectureRequests({ requests, onRemind, onCancel, onOpenLecture }: {
  requests: LectureRequest[];
  onRemind: (request: LectureRequest) => void;
  onCancel: (request: LectureRequest) => void;
  onOpenLecture: (id: string) => void;
}) {
  const id = useId();
  const [status, setStatus] = useState<RequestStatus>("Pending");
  const [limits, setLimits] = useState({ Pending: pageSize, Approved: pageSize, Declined: pageSize });
  const [menu, setMenu] = useState<string | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const active = requests.filter(request => request.status === status);
  const limit = limits[status];
  const shown = Math.min(limit, active.length);

  function select(next: RequestStatus) {
    setStatus(next);
    setMenu(null);
  }

  useLayoutEffect(() => { list.current?.scrollTo(0, 0); }, [status]);

  return <>
    <div ref={tabs} role="tablist" aria-label="Request status" className="mb-3 flex flex-wrap gap-1"
      onKeyDown={event => {
        const index = statuses.indexOf(status);
        const next = {
          ArrowLeft: (index + statuses.length - 1) % statuses.length,
          ArrowRight: (index + 1) % statuses.length,
          Home: 0,
          End: statuses.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(statuses[next]);
        tabs.current?.querySelectorAll("button")[next]?.focus();
      }}>
      {statuses.map((item, index) => (
        <button key={item} id={`${id}-tab-${index}`} type="button" role="tab" aria-selected={item === status}
          aria-controls={`${id}-list`} tabIndex={item === status ? 0 : -1} onClick={() => select(item)}
          className={`flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-xs font-semibold ${
            item === status ? "bg-[var(--violet)] text-white" : "bg-[var(--lavender)] text-[var(--navy)]"
          }`}>
          {item} <span className="rounded-full bg-black/10 px-1.5">{requests.filter(request => request.status === item).length}</span>
        </button>
      ))}
    </div>
    <div id={`${id}-list`} ref={list} role="tabpanel" aria-labelledby={`${id}-tab-${statuses.indexOf(status)}`}
      tabIndex={0} className="max-h-96 overflow-y-auto overscroll-contain pr-1">
      {active.length === 0 ? (
        <div className="lecture-requests-empty flex flex-col items-center gap-2 pt-5 pb-4 text-center">
          <JotMascot mood="idle" decorative />
          <p className="text-sm text-[var(--muted)]">No {status.toLowerCase()} requests.</p>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {active.slice(0, limit).map(request => (
            <li key={request.id} className="py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <p className="font-semibold">{request.title}</p>
                  <p className="text-xs leading-relaxed text-[var(--muted)]">
                    {request.peerName} · <time dateTime={new Date(request.sentAt).toISOString()}>{sentTime.format(request.sentAt)}</time>
                  </p>
                </div>
                {status === "Pending" && (
                  <button type="button" aria-label={`Actions for ${request.title}`} aria-expanded={menu === request.id}
                    onClick={() => setMenu(menu === request.id ? null : request.id)}
                    className="shrink-0 rounded-lg px-2 py-1 font-bold hover:bg-[var(--lavender)]">
                    <span aria-hidden="true">•••</span>
                  </button>
                )}
              </div>
              {status === "Pending" && menu === request.id && (
                <div className="mt-2 flex flex-wrap gap-2 rounded-lg bg-[var(--lavender)] p-2 text-xs font-semibold">
                  <button type="button" disabled={request.reminded} className="rounded px-2 py-1 hover:underline disabled:opacity-60"
                    onClick={() => onRemind(request)}>{request.reminded ? "Reminder sent" : "Send reminder"}</button>
                  <button type="button" className="rounded px-2 py-1 text-red-700 hover:underline"
                    onClick={() => onCancel(request)}>Cancel request</button>
                </div>
              )}
              {request.lectureId && <button type="button" className="mt-1 text-xs font-semibold text-[var(--violet)] hover:underline"
                onClick={() => onOpenLecture(request.lectureId!)}>Open lecture</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
      <p role="status" className="text-[var(--muted)]">Showing {shown} out of {active.length}</p>
      {shown < active.length && (
        <button type="button" className="font-semibold text-[var(--violet)] hover:underline"
          onClick={() => setLimits(previous => ({ ...previous, [status]: limit + pageSize }))}>Show more</button>
      )}
    </div>
  </>;
}
