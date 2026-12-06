import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { jotdownApp } from "../composition/container";
import type { Toast } from "../components/feedback";
import {
  getSlideRawTranscriptText,
  isPlaceholderPolished,
  type Lecture,
  type LocalAiModelId,
  type Slide,
} from "../core/domain/lecture";

type Mode = "slide" | "lecture" | "whisper" | "auto";
type Job = {
  mode: Mode;
  model: LocalAiModelId;
  initialized: boolean;
  verify: string[];
  polish: string[];
  verified: Map<string, Slide["transcript"]>;
  completed: number;
};
type Run = { job: Job; controller: AbortController; stopping: boolean };
type Progress = { message: string; progress: number; stopping?: boolean };

function rawText(slide: Slide) {
  return getSlideRawTranscriptText(slide);
}

export function useLecturePolishing(options: {
  lecture: Lecture;
  aiModel: LocalAiModelId;
  autoFinish: boolean;
  liveStatus: "active" | "paused" | null;
  onAutoFinishConsumed: () => void;
  onPolished: () => void;
  toast: (toast: Toast) => void;
}) {
  const latest = useRef(options);
  useLayoutEffect(() => { latest.current = options; });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Run | null>(null);
  const active = useRef<Run | null>(null);
  const undo = useRef<Job | null>(null);

  useLayoutEffect(() => () => {
    const run = active.current;
    active.current = null;
    undo.current = null;
    run?.controller.abort();
  }, []);

  const start = useCallback(function start(job: Job) {
    if (active.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const run = { job, controller, stopping: false };
    active.current = run;
    undo.current = null;
    const automatic = job.mode === "auto";
    const lectureId = latest.current.lecture.id;
    let phase: "whisper" | "polish" = job.mode === "whisper" ? "whisper" : "polish";

    function report(message: string, progress: number) {
      if (active.current === run && !signal.aborted) setProgress({ message, progress });
    }

    async function process() {
      if (!job.initialized) {
        job.verify = await jotdownApp.audio.getSlidesPendingVerification(latest.current.lecture);
        signal.throwIfAborted();
        const queuedForVerification = new Set(job.verify);
        job.polish = jotdownApp.polish.getUnpolishedSlideIds(latest.current.lecture, queuedForVerification);
        job.initialized = true;
      }

      const verifyTotal = job.verify.length;
      while (job.verify.length) {
        signal.throwIfAborted();
        phase = "whisper";
        const target = latest.current.lecture.slides.find(({ id }) => id === job.verify[0]);
        if (target && (!automatic || !target.whisperCompared)) {
          const index = verifyTotal - job.verify.length;
          report(automatic
            ? `Auto-verifying Taglish audio (Slide ${target.number} · ${index + 1}/${verifyTotal})…`
            : `Preparing Whisper Base for Slide ${target.number}…`, automatic ? Math.round(index / verifyTotal * 100) : 4);
          try {
            const { transcript } = await jotdownApp.audio.verifySlideAudio({
              lectureId,
              slide: target,
              onProgress: (update) => report(update.message, update.progress),
              signal,
            });
            if (transcript) job.verified.set(target.id, transcript);
          } catch (error) {
            if (signal.aborted || !automatic) throw error;
            if (!/silent|no clear speech/i.test(String(error))) {
              latest.current.toast({ message: `Local transcription failed for Slide ${target.number}.` });
            }
          }
        }
        job.verify.shift();
      }

      phase = "polish";
      const total = job.completed + job.polish.length;
      while (job.polish.length) {
        signal.throwIfAborted();
        const target = latest.current.lecture.slides.find(({ id }) => id === job.polish[0]);
        const verified = target && job.verified.get(target.id);
        const transcript = target && rawText(verified ? { ...target, transcript: verified } : target);
        if (!target || !transcript || (automatic && !isPlaceholderPolished(target.polished))) {
          job.polish.shift();
          continue;
        }

        const label = automatic
          ? `Auto-polishing Slide ${target.number} (${job.completed + 1}/${total})`
          : `Polishing Slide ${target.number} of ${latest.current.lecture.slides.length}`;
        report(job.mode === "slide" ? `Starting ${job.model}…` : `${label}…`, Math.round(job.completed / total * 100));
        const result = await jotdownApp.polish.polishAndPersistSlide({
          lectureId,
          lectureTitle: latest.current.lecture.title,
          slide: target,
          modelId: job.model,
          rawTranscriptOverride: transcript,
          onProgress: (update) => {
            if (job.mode === "slide" || update.stage === "loading") report(update.message, update.progress);
            else report(`${label} (${update.device.toUpperCase()})…`, Math.max(10, Math.round((job.completed + 0.5) / total * 100)));
          },
          signal,
        });
        signal.throwIfAborted();
        job.polish.shift();
        job.completed++;
        if (active.current !== run) return;
        if (job.mode === "slide") {
          latest.current.onPolished();
          latest.current.toast({ tone: "success", message: `Slide ${target.number} polished locally (${result.modelId} · ${result.device.toUpperCase()}).` });
        }
      }
      if (job.mode === "lecture" && !signal.aborted) {
        latest.current.onPolished();
        latest.current.toast({ tone: "success", message: `Polished ${job.completed} slides locally with ${job.model}.` });
      }
    }

    report("Preparing AI polishing…", 4);
    // A second dashboard for the same lecture should not start another processing queue.
    const task = navigator.locks
      ? navigator.locks.request(`jotdown-polishing:${lectureId}`, { ifAvailable: true }, (lock) => {
        signal.throwIfAborted();
        if (lock) return process();
        latest.current.toast({ message: "AI polishing is already running for this lecture." });
      })
      : process();
    void task.catch((error) => {
      if (signal.aborted || active.current !== run || automatic) return;
      const message = error instanceof Error ? error.message : String(error);
      latest.current.toast({ message: phase === "whisper"
        ? `Whisper verification failed (${message}).`
        : job.mode === "lecture"
          ? `Polishing paused after ${job.completed} slide(s): ${message}. Raw captions remain preserved.`
          : `Local AI polishing unavailable (${message}). Raw captions remain preserved.` });
    }).finally(() => {
      if (active.current !== run) return;
      active.current = null;
      setProgress(null);
      setCancelTarget((current) => current === run ? null : current);
      if (automatic) latest.current.onAutoFinishConsumed();
      if (run.stopping && (!job.initialized || job.verify.length || job.polish.length)) {
        undo.current = job;
        latest.current.toast({
          message: "AI polishing cancelled.",
          action: "Undo",
          onAction: () => {
            if (undo.current === job && !active.current) start(job);
          },
        });
      }
    });
  }, []);

  const { autoFinish, liveStatus } = options;
  const hasSlides = options.lecture.slides.length > 0;
  const isRunning = progress !== null;
  useEffect(() => {
    if (!autoFinish || liveStatus || !hasSlides || isRunning) return;
    const timer = window.setTimeout(() => {
      start({ mode: "auto", model: latest.current.aiModel, initialized: false, verify: [], polish: [], verified: new Map(), completed: 0 });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [autoFinish, liveStatus, hasSlides, isRunning, start]);

  function startManual(mode: Exclude<Mode, "auto">, slide: Slide) {
    if (active.current || (autoFinish && !liveStatus)) return;
    const polish = mode === "whisper" ? [] : (mode === "slide" ? [slide] : options.lecture.slides)
      .filter(rawText).map(({ id }) => id);
    if (mode !== "whisper" && !polish.length) {
      options.toast({ message: mode === "slide"
        ? "No raw captions on this slide to polish." : "No raw captions found in this lecture to polish." });
      return;
    }
    start({
      mode, model: options.aiModel, initialized: true, verify: mode === "whisper" ? [slide.id] : [],
      polish, verified: new Map(), completed: 0,
    });
  }

  return {
    progress,
    busy: Boolean(progress) || (autoFinish && !liveStatus),
    cancelTarget,
    startManual,
    requestCancel: () => {
      if (active.current && !active.current.stopping) setCancelTarget(active.current);
    },
    dismissCancel: () => setCancelTarget(null),
    confirmCancel: () => {
      const run = active.current;
      if (!run || run !== cancelTarget || run.stopping) return;
      run.stopping = true;
      if (run.job.mode === "auto") options.onAutoFinishConsumed();
      setProgress((current) => current && { ...current, message: "Stopping AI polishing…", stopping: true });
      run.controller.abort();
    },
  };
}
