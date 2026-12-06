import type { SlideRecording } from "../core/ports/LectureRepositoryPort";

export async function decodeSlideRecording(context: AudioContext, record: SlideRecording) {
  // Recording can stop and restart on the same slide. Each stored blob is a complete recording.
  const parts = await Promise.all(record.chunks.filter(chunk => chunk.size > 0).map(async chunk =>
    context.decodeAudioData(await chunk.arrayBuffer())
  ));
  if (!parts.length) throw new Error("The saved recording is empty.");
  if (parts.length === 1) return parts[0];

  const combined = context.createBuffer(
    Math.max(...parts.map(part => part.numberOfChannels)),
    parts.reduce((length, part) => length + part.length, 0),
    context.sampleRate,
  );
  let offset = 0;
  for (const part of parts) {
    for (let channel = 0; channel < combined.numberOfChannels; channel++) {
      combined.getChannelData(channel).set(part.getChannelData(Math.min(channel, part.numberOfChannels - 1)), offset);
    }
    offset += part.length;
  }
  return combined;
}

export function playSlideRecording(context: AudioContext, buffer: AudioBuffer, offset: number, onEnd: () => void) {
  const node = context.createBufferSource();
  const gain = context.createGain();
  node.buffer = buffer;
  node.connect(gain).connect(context.destination);
  let startedAt = context.currentTime;
  let position = offset;
  const time = () => Math.min(buffer.duration, position + (context.currentTime - startedAt) * node.playbackRate.value);
  const disconnect = () => {
    node.disconnect();
    gain.disconnect();
  };
  node.onended = () => {
    disconnect();
    onEnd();
  };
  node.start(startedAt, position);
  return {
    time,
    configure(rate: number, volume: number) {
      if (node.playbackRate.value !== rate) {
        position = time();
        startedAt = context.currentTime;
        node.playbackRate.value = rate;
      }
      gain.gain.value = volume;
    },
    stop() {
      node.onended = null;
      node.stop();
      disconnect();
    },
  };
}
