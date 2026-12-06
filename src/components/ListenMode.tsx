import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Settings, Play, Pause, Mic, Volume2 } from "lucide-react";
import { jotdownApp } from "../composition/container";
import { isPlaceholderPolished } from "../core/domain/lecture";
import type { Lecture, Slide } from "../data";
import { timestampSeconds } from "../lectureAnnotations";
import { decodeSlideRecording, playSlideRecording } from "./listenAudio";
import "./listen-mode.css";

const names = { raw: "Raw Transcript", polished: "AI-polished notes" };
type Source = keyof typeof names;
type Section = { slide: Slide; cues: { text: string; time?: string }[] };
type Position = { section: number; chunk: number };
type RecordingPosition = { slideId: string; time: number };

const voiceChoices = [
  { name: "Google US English", locale: "en-US" },
  { name: "Google Bahasa Indonesia", locale: "id-ID" },
  { name: "Microsoft Zira - English (United States)", locale: "en-US" },
  { name: "Microsoft David - English (United States)", locale: "en-US" },
  { name: "Microsoft Mark - English (United States)", locale: "en-US" },
  { name: "Google UK English Female", locale: "en-GB" },
  { name: "Google UK English Male", locale: "en-GB" },
];

function plain(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html.replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, "\n");
  return (template.content.textContent || "").trim();
}

function sectionsFor(lecture: Lecture, source: Source) {
  return lecture.slides.flatMap<Section>(slide => {
    if (source === "raw") {
      const cues = slide.transcript.flatMap(segment => {
        const text = (segment.correctedText || segment.text).trim();
        return text ? [{ text, time: segment.time }] : [];
      });
      return cues.length ? [{ slide, cues }] : [];
    }
    const text = isPlaceholderPolished(slide.polished || "") ? "" : plain(slide.polished);
    const chunks = text.match(/\S(?:[^\n]{0,179}(?=\s|$)|[^\n]{0,179})/g)?.map(s => s.trim()).filter(Boolean) || [];
    if (chunks.length > 1 && chunks[0] === slide.title) chunks.shift();
    return chunks.length ? [{ slide, cues: chunks.map(text => ({ text })) }] : [];
  });
}

function seconds(text: string) {
  return Math.max(1, text.trim().split(/\s+/).length / 2.5);
}
function clock(value: number) {
  const n = Math.floor(value);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

export default function ListenMode({ lecture, slideId, onSlideChange }: {
  lecture: Lecture;
  slideId: string;
  onSlideChange: (id: string) => void;
}) {
  const sets = useMemo(() => ({ raw: sectionsFor(lecture, "raw"), polished: sectionsFor(lecture, "polished") }), [lecture]);
  const [source, setSource] = useState<Source>(sets.raw.length || !sets.polished.length ? "raw" : "polished");
  const sections = sets[source];
  const [position, setPosition] = useState(() => ({ section: Math.max(0, sections.findIndex(item => item.slide.id === slideId)), chunk: 0 }));
  const section = sections[position.section];
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [settings, setSettings] = useState(false);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(0.75);
  const [original, setOriginal] = useState(false);
  const slideTimes = useMemo(() => new Map(lecture.slides.map(slide => [slide.id, timestampSeconds(slide.time) ?? 0])), [lecture.slides]);
  const cueTimes = useMemo(() => sections.map(({ slide, cues }) => {
    const slideStart = slideTimes.get(slide.id) ?? 0;
    const nextSlide = lecture.slides.find(item => (slideTimes.get(item.id) ?? 0) > slideStart);
    const duration = cues.reduce((total, cue) => total + seconds(cue.text), 0);
    const scale = nextSlide ? Math.min(1, ((slideTimes.get(nextSlide.id) ?? 0) - slideStart) / duration) : 1;
    let estimate = slideStart;
    return cues.map(({ text, time }) => {
      const start = timestampSeconds(time) ?? estimate;
      estimate = start + seconds(text) * scale;
      return start;
    });
  }), [lecture.slides, sections, slideTimes]);
  const timeline = useMemo(() => cueTimes.flatMap((times, section) =>
    times.map((time, chunk) => ({ time, section, chunk }))
  ).sort((a, b) => b.time - a.time), [cueTimes]);
  const [voice, setVoice] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const voiceOptions = useMemo(() => voiceChoices.map(({ name, locale }) => ({
    name,
    label: `${name} (${locale})`,
    voice: voices.find(candidate => {
      const lang = candidate.lang.toLowerCase().replace(/_/g, "-");
      const matchesLocale = lang === locale.toLowerCase();
      return matchesLocale && candidate.name.trim().toLowerCase() === name.toLowerCase();
    }),
  })), [voices]);
  const voiceOption = voiceOptions.find(option => option.name === voice);
  const selectedVoice = voiceOption?.voice;
  const [scroll, setScroll] = useState(true);
  const [error, setError] = useState("");
  const reader = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const settingsBox = useRef<HTMLElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const offset = useRef(0);
  const viewerSlide = useRef(slideId);
  const synth = window.speechSynthesis;
  const [audioIds, setAudioIds] = useState<string[]>([]);
  const audioContext = useRef<AudioContext | null>(null);
  const recording = useRef<ReturnType<typeof playSlideRecording> | null>(null);
  const decoded = useRef<{ slideId: string; buffer: AudioBuffer } | null>(null);
  const recordingPosition = useRef<RecordingPosition | null>(null);
  const recordingRequest = useRef(0);
  const frame = useRef(0);
  const audioSettings = useRef({ rate, volume });
  useEffect(() => {
    if (!synth) return;
    const load = () => setVoices(synth.getVoices());
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, [synth]);
  useEffect(() => {
    let active = true;
    const refresh = () => void jotdownApp.library.getAudioSlideIds(lecture.id).then(ids => {
      if (active) setAudioIds(ids);
    });
    refresh();
    const unsubscribe = jotdownApp.library.subscribeSync(reason => {
      if (reason === "slide-audio-saved") {
        decoded.current = null;
        refresh();
      }
    });
    return () => { active = false; unsubscribe(); };
  }, [lecture.id]);
  useEffect(() => () => {
    stopRecording();
    void audioContext.current?.close().catch(() => {});
    audioContext.current = null;
  }, []);
  useEffect(() => {
    audioSettings.current = { rate, volume };
    recording.current?.configure(rate, volume);
  }, [rate, volume]);
  useEffect(() => {
    if (viewerSlide.current === slideId) return;
    viewerSlide.current = slideId;
    const next = sections.findIndex(item => item.slide.id === slideId);
    stopRecording();
    recordingPosition.current = null;
    offset.current = 0;
    setPlaying(false);
    setPaused(false);
    if (next >= 0) setPosition({ section: next, chunk: 0 });
  }, [slideId, sections]);
  useLayoutEffect(() => {
    const box = reader.current;
    const active = current.current;
    if (!scroll || !box || !active) return;
    const bounds = box.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top || row.height > box.clientHeight) box.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) box.scrollTop += row.bottom - bounds.bottom;
  }, [position, source, scroll, playing]);
  useEffect(() => {
    if (!settings) return;
    settingsBox.current?.focus({ preventScroll: true });
    const outside = (event: MouseEvent) => {
      if (!gear.current?.contains(event.target as Node) && !settingsBox.current?.contains(event.target as Node)) setSettings(false);
    };
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [settings]);
  useEffect(() => {
    const cue = section?.cues[position.chunk];
    if (original || !playing || !section || !cue || !synth) return;
    const advance = () => {
      offset.current = 0;
      if (position.chunk + 1 < section.cues.length) setPosition({ ...position, chunk: position.chunk + 1 });
      else if (position.section + 1 < sections.length) {
        const next = position.section + 1;
        setPosition({ section: next, chunk: 0 });
        followSlide(sections[next].slide.id);
      } else setPlaying(false);
    };
    const start = offset.current;
    const utterance = new SpeechSynthesisUtterance(cue.text.slice(start));
    utterance.rate = rate;
    utterance.volume = volume;
    if (selectedVoice) {
      utterance.voice = selectedVoice;
      utterance.lang = selectedVoice.lang;
    }
    let active = true;
    utterance.onboundary = e => { if (active) { offset.current = start + e.charIndex; } };
    utterance.onend = () => {
      if (!active) return;
      advance();
    };
    utterance.onerror = () => {
      if (!active) return;
      setPlaying(false);
      setError("Narration could not play. Choose another voice in Playback settings or check your device’s speech voices.");
    };
    synth.speak(utterance);
    return () => { active = false; synth.cancel(); };
  }, [original, playing, position, section, sections, synth, rate, volume, selectedVoice, onSlideChange]);
  function followSlide(id: string) {
    if (viewerSlide.current === id) return;
    viewerSlide.current = id;
    onSlideChange(id);
  }

  function showPassage(passage: Position, force = false) {
    setPosition(previous => !force && previous.section === passage.section && previous.chunk === passage.chunk
      ? previous : { section: passage.section, chunk: passage.chunk });
    followSlide(sections[passage.section].slide.id);
  }

  function stopRecording() {
    recordingRequest.current++;
    cancelAnimationFrame(frame.current);
    recording.current?.stop();
    recording.current = null;
  }

  function syncRecording(cursor: RecordingPosition, force = false, preferred?: Position) {
    recordingPosition.current = cursor;
    const cue = timeline.find(item => item.time <= cursor.time);
    if (cue) {
      const onClip = timeline.find(item => item.time === cue.time && sections[item.section].slide.id === cursor.slideId);
      const sameTime = preferred && cueTimes[preferred.section]?.[preferred.chunk] === cue.time;
      showPassage(sameTime ? preferred : onClip ?? cue, force);
    } else followSlide(cursor.slideId);
  }

  async function startRecording(cursor: RecordingPosition, preferred?: Position) {
    stopRecording();
    const request = recordingRequest.current;
    setError("");
    setPaused(false);
    syncRecording(cursor, true, preferred);
    if (!audioIds.includes(cursor.slideId)) {
      setPlaying(false);
      setError("No original recording is saved for this slide.");
      return;
    }

    setPlaying(true);
    try {
      const context = audioContext.current ??= new AudioContext();
      await context.resume();
      let clip = decoded.current;
      if (clip?.slideId !== cursor.slideId) {
        const saved = await jotdownApp.library.getSlideRecording(cursor.slideId);
        if (!saved) throw new Error("Recording unavailable.");
        const buffer = await decodeSlideRecording(context, saved);
        if (recordingRequest.current !== request) return;
        decoded.current = clip = { slideId: cursor.slideId, buffer };
      }
      if (recordingRequest.current !== request) return;
      const slideStart = slideTimes.get(cursor.slideId) ?? 0;
      const start = Math.max(0, cursor.time - slideStart);
      if (start >= clip.buffer.duration) {
        setPlaying(false);
        setError("The saved recording does not reach this timestamp.");
        return;
      }
      const player = playSlideRecording(context, clip.buffer, start, () => {
        if (recordingRequest.current !== request) return;
        recording.current = null;
        cancelAnimationFrame(frame.current);
        const index = lecture.slides.findIndex(slide => slide.id === cursor.slideId);
        const next = lecture.slides.slice(index + 1).find(slide => audioIds.includes(slide.id));
        if (next) {
          void startRecording({ slideId: next.id, time: slideTimes.get(next.id) ?? 0 });
        } else {
          recordingPosition.current = null;
          setPlaying(false);
        }
      });
      recording.current = player;
      player.configure(audioSettings.current.rate, audioSettings.current.volume);
      const tick = () => {
        const time = slideStart + player.time();
        syncRecording({ slideId: cursor.slideId, time }, false, preferred);
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    } catch {
      if (recordingRequest.current !== request) return;
      setPlaying(false);
      setError("Could not play the saved recording for this slide.");
    }
  }

  function startAt(passage: Position) {
    const id = sections[passage.section].slide.id;
    const time = cueTimes[passage.section][passage.chunk];
    if (original) void startRecording({ slideId: id, time }, passage);
    else {
      showPassage(passage, true);
      setPlaying(Boolean(synth));
    }
  }

  function togglePlayback() {
    setError("");
    if (playing) {
      const cursor = recordingPosition.current;
      if (original && cursor && recording.current) {
        const time = (slideTimes.get(cursor.slideId) ?? 0) + recording.current.time();
        syncRecording({ ...cursor, time }, true, position);
      }
      stopRecording();
      setPlaying(false);
      setPaused(true);
      return;
    }

    setPaused(false);
    if (original && recordingPosition.current) void startRecording(recordingPosition.current, position);
    else if (section?.cues[position.chunk]) startAt(position);
    else if (original) void startRecording({ slideId, time: slideTimes.get(slideId) ?? 0 });
  }
  return <section className="listen-inline" aria-label="Listen Mode" onKeyDown={e => {
    if (settings && e.key === "Escape") { setSettings(false); gear.current?.focus(); }
  }}>
    <div className="listen-sources">{(["raw", "polished"] as const).map(s =>
      <button key={s} aria-pressed={s === source} onClick={() => {
        if (s === source) return;
        stopRecording();
        recordingPosition.current = null;
        setPlaying(false); setPaused(false); setError(""); setSource(s);
        offset.current = 0;
        setPosition({ section: Math.max(0, sets[s].findIndex(item => item.slide.id === slideId)), chunk: 0 });
      }}>{names[s]} <small title="Estimated reading time">{clock(sets[s].reduce((sum, item) => sum + item.cues.reduce((total, cue) => total + seconds(cue.text), 0), 0) / rate)}</small></button>)}</div>
    <div className="listen-text" ref={reader}>{sections.length ? sections.map((item, i) => <section key={item.slide.id}>
        {i > 0 && <h4>{item.slide.title}</h4>}
        {item.cues.map(({ text, time }, j) => {
          const selected = i === position.section && j === position.chunk;
          return <button key={j} ref={selected ? current : undefined}
            aria-current={selected || undefined} onClick={() => {
              offset.current = 0;
              setError("");
              setPaused(false);
              startAt({ section: i, chunk: j });
            }}>
            <span className="listen-cue" title={time === undefined ? "Estimated timestamp" : "Transcript timestamp"}>{time ?? clock(cueTimes[i][j])}</span>
            <span>{text}</span>
          </button>;
        })}
      </section>) : <p className="listen-sub">This lecture has no {source === "raw" ? "raw transcript" : "AI-polished notes"} to read.</p>}</div>
    {!original && !synth && <p role="status">Speech playback is unavailable in this browser.</p>}
    {error && <p role="status">{error}</p>}
    <div className="listen-controls">
      <button className="listen-original-toggle" disabled={!audioIds.length} aria-pressed={original}
        title={audioIds.length ? undefined : "No original audio saved for this lecture"} onClick={() => {
          stopRecording();
          recordingPosition.current = null;
          offset.current = 0;
          setPlaying(false);
          setPaused(false);
          setError("");
          setOriginal(!original);
        }}>
        <Mic size={15} /> Original Audio
      </button>
      <button className="listen-toggle" aria-label={`${playing ? "Pause" : paused ? "Resume" : "Play"} ${original ? "original audio" : "narration"}`}
        disabled={original ? !audioIds.length : !synth || !section?.cues[position.chunk]} onClick={togglePlayback}>
        {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? "Pause" : paused ? "Resume" : "Play"}
      </button>
      <button ref={gear} className="listen-settings-button" aria-haspopup="dialog" aria-expanded={settings}
        onClick={() => setSettings(!settings)}><Settings size={16} /> Playback Settings</button>
      {settings && <section className="listen-options" role="dialog" aria-label="Playback Settings" ref={settingsBox} tabIndex={-1}>
        <h3>Playback Settings</h3>
        <label>Voice<select value={selectedVoice ? voice : ""} disabled={!synth} onChange={e => setVoice(e.target.value)}>
          <option value="">System voice</option>
          {voiceOptions.map(option => (
            <option key={option.name} value={option.name} disabled={!option.voice}>{option.label}</option>
          ))}
        </select></label>
        <fieldset><legend>Speed</legend><div>{[1, 1.25, 1.5, 2].map(n => (
          <button key={n} aria-pressed={rate === n} onClick={() => setRate(n)}>{n}×</button>
        ))}</div></fieldset>
        <label>Volume <b>{Math.round(volume * 100)}%</b><span><Volume2 size={16} /><input type="range" min="0" max="1" step=".01" value={volume} onChange={e => setVolume(Number(e.target.value))} /></span></label>
        <label className="listen-autoscroll"><input type="checkbox" checked={scroll} onChange={e => setScroll(e.target.checked)} /> Auto-scroll</label>
      </section>}
    </div>
  </section>;
}
