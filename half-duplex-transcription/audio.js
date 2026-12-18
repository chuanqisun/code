// Pure audio capability probes, PCM/WAV encoders, and browser mic recorders.

export const SAMPLE_RATE = 16000;
const PCM_BUFFER_FRAMES = 4096;
const OPUS_BITRATE = 24000;
const WEBM_TIMESLICE_MS = 250;

export function supportsWebmOpus() {
  return typeof MediaRecorder === "function" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus");
}

export async function detectRawOpusSupport(sampleRates = [SAMPLE_RATE, 48000]) {
  if (typeof AudioEncoder !== "function" || typeof AudioData !== "function") return null;
  for (const sampleRate of sampleRates) {
    try {
      const { supported } = await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate, numberOfChannels: 1, bitrate: OPUS_BITRATE });
      if (supported) return sampleRate;
    } catch {}
  }
  return null;
}

export function createRecorder(format, { sampleRate = SAMPLE_RATE, opusSampleRate = null } = {}) {
  if (format === "webm") return createWebmRecorder();
  if (format === "opus") return createOpusRecorder(opusSampleRate);
  return createPcmRecorder(format === "wav", sampleRate);
}

// Shared AudioContext + ScriptProcessor capture wrapper used by WAV, raw PCM, and WebCodecs raw Opus recorders.
function createAudioNodeRecorder({ ext, mimeType, sampleRate, onStart, onAudio, onStop, finalizeChunks = (c) => c }) {
  let context, source, processor;
  const rec = {
    ext,
    mimeType,
    state: "inactive",
    onData: null,
    onStop: null,
    finalizeChunks,
    async start(stream) {
      rec.state = "recording";
      context = new AudioContext({ sampleRate });
      source = context.createMediaStreamSource(stream);
      processor = context.createScriptProcessor(PCM_BUFFER_FRAMES, 1, 1);

      const emit = (bytes) => rec.onData?.(bytes);
      await onStart?.(emit, context.sampleRate);
      processor.onaudioprocess = ({ inputBuffer }) => {
        if (rec.state === "recording") onAudio(inputBuffer.getChannelData(0), emit, context.sampleRate);
      };
      source.connect(processor);
      processor.connect(context.destination);
    },
    async stop() {
      if (rec.state === "inactive") return;
      rec.state = "inactive";
      processor?.disconnect();
      source?.disconnect();
      await onStop?.();
      if (context?.state !== "closed") await context?.close();
      rec.onStop?.();
    },
  };
  return rec;
}

function createPcmRecorder(withWavHeader, sampleRate) {
  return createAudioNodeRecorder({
    ext: withWavHeader ? "wav" : "pcm",
    mimeType: withWavHeader ? "audio/wav" : "application/octet-stream",
    sampleRate,
    onStart: withWavHeader ? (emit) => emit(createWavHeader(sampleRate)) : null,
    onAudio: (samples, emit) => emit(float32To16BitPCM(samples)),
    ...(withWavHeader && {
      finalizeChunks: ([, ...pcm]) => [createWavHeader(sampleRate, 1, pcm.reduce((sum, c) => sum + c.byteLength, 0)), ...pcm],
    }),
  });
}

function createOpusRecorder(opusSampleRate) {
  if (!opusSampleRate) throw new Error("Raw Opus encoding is not supported in this browser");
  let encoder, timestampUs;
  return createAudioNodeRecorder({
    ext: "opus",
    mimeType: "audio/opus",
    sampleRate: opusSampleRate,
    onStart: (emit, sr) => {
      timestampUs = 0;
      encoder = new AudioEncoder({
        output: (chunk) => {
          const bytes = new Uint8Array(chunk.byteLength);
          chunk.copyTo(bytes);
          emit(bytes); // exactly one raw Opus packet per chunk
        },
        error: (err) => console.error("Opus encoder error:", err),
      });
      encoder.configure({ codec: "opus", sampleRate: sr, numberOfChannels: 1, bitrate: OPUS_BITRATE });
    },
    onAudio: (channelData, _, sr) => {
      const samples = new Float32Array(channelData);
      const audioData = new AudioData({ format: "f32", sampleRate: sr, numberOfFrames: samples.length, numberOfChannels: 1, timestamp: timestampUs, data: samples });
      timestampUs += Math.round((samples.length / sr) * 1e6);
      encoder.encode(audioData);
      audioData.close();
    },
    onStop: async () => {
      if (encoder?.state === "configured") {
        await encoder.flush();
        encoder.close();
      }
    },
  });
}

function createWebmRecorder() {
  let mediaRecorder, pending;
  const rec = {
    ext: "webm",
    mimeType: "audio/webm",
    state: "inactive",
    onData: null,
    onStop: null,
    finalizeChunks: (c) => c,
    start(stream) {
      rec.state = "recording";
      pending = Promise.resolve();
      const mimeType = ["audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorder.ondataavailable = ({ data }) => {
        if (data?.size > 0) pending = pending.then(() => data.arrayBuffer()).then((buf) => rec.onData?.(new Uint8Array(buf)));
      };
      mediaRecorder.onstop = () => pending.then(() => rec.onStop?.());
      mediaRecorder.start(WEBM_TIMESLICE_MS);
    },
    stop() {
      if (rec.state === "inactive") return;
      rec.state = "inactive";
      mediaRecorder.stop();
    },
  };
  return rec;
}

export function createWavHeader(sampleRate = SAMPLE_RATE, numChannels = 1, dataLength = 0x7fffffff) {
  const view = new DataView(new ArrayBuffer(44));
  const isStreaming = dataLength === 0x7fffffff;
  view.setUint32(0, 0x52494646, false); // "RIFF"
  view.setUint32(4, isStreaming ? 0x7fffffff : dataLength + 36, true);
  view.setUint32(8, 0x57415645, false); // "WAVE"
  view.setUint32(12, 0x666d7420, false); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461, false); // "data"
  view.setUint32(40, dataLength, true);
  return new Uint8Array(view.buffer);
}

export function float32To16BitPCM(samples) {
  const pcm16 = Int16Array.from(samples, (s) => {
    const clamped = Math.max(-1, Math.min(1, s));
    return clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  });
  return new Uint8Array(pcm16.buffer);
}
