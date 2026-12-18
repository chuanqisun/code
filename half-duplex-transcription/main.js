// ───────────────────────── Constants & Capabilities ─────────────────────────

const SAMPLE_RATE = 16000;
const PCM_BUFFER_FRAMES = 4096;
const OPUS_BITRATE = 24000;
const WEBM_TIMESLICE_MS = 250;
const METRICS_TICK_MS = 100;
const STORAGE_PREFIX = "stt_cfg_";
const PROVIDER_STORAGE_KEY = "stt_selected_provider";

const ELEVENLABS_API = "api.elevenlabs.io";
const ELEVENLABS_LIVE_MODEL = "scribe_v3_live";
const ELEVENLABS_BATCH_MODEL = "scribe_v3";
const GEMINI_API = "generativelanguage.googleapis.com";
const GEMINI_TRANSCRIBE_MODEL = "gemini-transcribe-1";
const GEMINI_TRANSCRIBE_LIVE_MODEL = "gemini-transcribe-live-1";
const GROQ_MODEL = "whisper-large-v3-turbo";
const MAI_LIVE_MODEL = "mai-transcribe-2-streaming";
const MAI_BATCH_MODEL = "MAI-Transcribe-2.5";
const XAI_API = "api.grok.com";
const XAI_STT_MODEL = "grok-voice-transcribe-2.0";
const SPEECH_SDK_URL = "https://esm.sh/microsoft-cognitiveservices-speech-sdk@1.52.0";

const PROVIDER_GROUPS = [
  ["live", "Live API"],
  ["rest", "REST API"],
];

const PASSWORD_MANAGER_IGNORE_ATTRS = [
  ["data-1p-ignore", ""],
  ["data-lpignore", "true"],
  ["data-bwignore", ""],
  ["data-form-type", "other"],
];

const UI_STATES = {
  idle: { record: true, stop: false, submit: false, indicator: false, editable: true },
  recording: { record: false, stop: true, submit: false, indicator: true, editable: false },
  recorded: { record: true, stop: false, submit: true, indicator: false, editable: true },
  uploading: { record: false, stop: false, submit: false, indicator: false, editable: false },
};

const supportsWebmOpus = typeof MediaRecorder === "function" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus");
let opusSampleRate = null; // populated asynchronously if WebCodecs AudioEncoder supports raw Opus

// ───────────────────────── Field & Provider Schema ─────────────────────────

const field = (id, label, props) => ({ id, label, ...props });
const keyField = (placeholder, width = "220px") => field("key", "API Key", { type: "password", placeholder, width, required: true });
const textField = (id, label, placeholder, width, extra) => field(id, label, { type: "text", placeholder, width, ...extra });
const selectField = (id, label, options) =>
  field(id, label, { type: "select", default: options[0][0], options: options.map(([value, text]) => ({ value, label: text })) });
const toggleField = (id, label, off = "Disabled", on = "Enabled") => selectField(id, label, [["false", off], ["true", on]]);

const AZURE_ENDPOINT_FIELD = textField("endpoint", "Endpoint URL", "https://<resource>.cognitiveservices.azure.com", "240px", { required: true });
const ELEVENLABS_DIARIZE_FIELD = selectField("diarize", "Diarization", [["false", "Disabled"], ["true", "Enabled"], ["names", "Enabled + Names"]]);
const ELEVENLABS_STYLE_FIELD = toggleField("noVerbatim", "Style", "Verbatim", "No verbatim");
const ELEVENLABS_LANG_FIELD = textField("language", "Language", "Auto (e.g. en or en, es)", "140px");
const KEYTERMS_FIELD = textField("keyterms", "Keyterms", "Comma-separated terms...", "180px");

const xaiLiveEncodingField = selectField("encoding", "Encoding", [["pcm", "PCM 16kHz"]]);
const xaiRestEncodingField = selectField("encoding", "Encoding", [["pcm", "PCM 16kHz"], ...(supportsWebmOpus ? [["webm", "WebM (Opus)"]] : [])]);
const XAI_COMMON_FIELDS = [
  keyField("xai-..."),
  toggleField("format", "Format (ITN)", "Disabled", "Enabled (needs lang)"),
  toggleField("diarize", "Diarization"),
  toggleField("fillerWords", "Fillers", "Remove", "Keep"),
  textField("language", "Language", "Auto (e.g. en)", "110px"),
  KEYTERMS_FIELD,
];
const validateXaiConfig = ({ format, language }) =>
  format === "true" && !language?.trim() ? "Language is required when Format (ITN) is enabled." : null;

const providers = Object.fromEntries(
  Object.entries({
    // Gemini Live API over raw WebSocket with manual VAD commit (activityStart / activityEnd).
    // Docs: https://aistudio.google.com/docs/live-api/live-transcribe?codelanguage=rest
    gemini_transcribe_live_1: {
      group: "live",
      name: `google/${GEMINI_TRANSCRIBE_LIVE_MODEL}`,
      audioFormat: "pcm",
      fields: [
        keyField("AIza..."),
        selectField("mode", "Mode", [["VERBATIM", "Verbatim"], ["SMART", "Smart"]]),
        textField("language", "Language", "Auto (e.g. en-US)", "120px"),
        textField("vocabulary", "Custom vocab", "Comma-separated terms...", "180px"),
      ],
      transcribe: geminiLiveTranscribe,
    },

    // ElevenLabs Scribe v3 Live over raw WebSocket (single-use token auth for browsers).
    // Docs: ./eleven-labs.md
    elevenlabs_scribe_v3_live: {
      group: "live",
      name: `elevenlabs/${ELEVENLABS_LIVE_MODEL}`,
      audioFormat: "pcm",
      fields: [
        keyField("xi-api-key..."),
        selectField("commitStrategy", "Commit", [["manual", "Manual"], ["turn_prediction", "Turn prediction"], ["vad", "VAD"]]),
        toggleField("multilang", "Multilang"),
        ELEVENLABS_DIARIZE_FIELD,
        ELEVENLABS_STYLE_FIELD,
        ELEVENLABS_LANG_FIELD,
        KEYTERMS_FIELD,
      ],
      transcribe: elevenLabsLiveTranscribe,
    },

    // Azure Speech SDK streaming. Region must serve the model (swedencentral, centralus, eastus2, southeastasia).
    mai_transcribe_2_streaming: {
      group: "live",
      name: `mai/${MAI_LIVE_MODEL}`,
      audioFormat: "pcm",
      fields: [
        keyField("Speech / Foundry Key...", "200px"),
        textField("region", "Region", "e.g. eastus2", "100px", { required: true }),
      ],
      transcribe: maiStreamingSdkTranscribe,
    },

    // xAI STT Live over raw binary WebSocket (ephemeral client secret in Sec-WebSocket-Protocol).
    // Docs: ./xai.md
    xai_stt_live: {
      group: "live",
      name: `xai/${XAI_STT_MODEL}`,
      audioFormat: ({ encoding }) => (encoding === "opus" && opusSampleRate ? "opus" : "pcm"),
      fields: [
        XAI_COMMON_FIELDS[0],
        xaiLiveEncodingField,
        selectField("smartTurn", "Smart Turn", [["", "Off (VAD)"], ["0.5", "0.5 (Balanced)"], ["0.7", "0.7 (Conservative)"], ["0.9", "0.9 (Strict)"]]),
        ...XAI_COMMON_FIELDS.slice(1),
      ],
      validate: validateXaiConfig,
      transcribe: xaiLiveTranscribe,
    },

    // ElevenLabs Scribe v3 REST half-duplex multipart streaming (raw 16 kHz PCM16, file_format=pcm_s16le_16).
    // Docs: ./eleven-labs.md
    elevenlabs_scribe_v3: {
      group: "rest",
      name: `elevenlabs/${ELEVENLABS_BATCH_MODEL}`,
      audioFormat: "pcm",
      fields: [
        keyField("xi-api-key..."),
        ELEVENLABS_STYLE_FIELD,
        selectField("numbersFormat", "Numbers", [["", "Auto"], ["digits", "Digits (42)"], ["words", "Words (forty-two)"]]),
        ELEVENLABS_DIARIZE_FIELD,
        ELEVENLABS_LANG_FIELD,
        KEYTERMS_FIELD,
      ],
      url: () => `https://${ELEVENLABS_API}/v1/speech-to-text`,
      headers: ({ key }) => ({ "xi-api-key": key.trim() }),
      formFields: buildElevenLabsScribeFields,
      fileFieldName: "file",
      parseResponse: parseElevenLabsScribeResponse,
    },

    // Gemini Interactions REST API with HTTP half-duplex streaming JSON (inline base64 WebM audio).
    // Docs: https://aistudio.google.com/docs/transcribe?codelanguage=rest
    gemini_transcribe_1: {
      group: "rest",
      name: `google/${GEMINI_TRANSCRIBE_MODEL}`,
      audioFormat: "webm",
      fields: [
        keyField("AIza..."),
        selectField("mode", "Mode", [["verbatim", "Verbatim"], ["smart", "Smart"]]),
        toggleField("diarization", "Diarization"),
        toggleField("timestamps", "Timestamps", "Disabled", "Word"),
        textField("language", "Language", "Auto (e.g. en-US)", "120px"),
        textField("vocabulary", "Custom vocab", "Comma-separated terms...", "180px"),
      ],
      buildRequest: buildGeminiTranscribeRequest,
      parseResponse: parseGeminiTranscribeResponse,
    },

    llm_speech: azureSpeechProvider({
      name: "azure/llm-speech",
      audioFormat: "wav",
      apiVersion: "2025-10-15",
      fields: [
        AZURE_ENDPOINT_FIELD,
        keyField("Foundry / Speech Key...", "200px"),
        selectField("task", "Task", [["transcribe", "Transcribe"], ["translate", "Translate"]]),
        selectField("targetLanguage", "Target lang", [
          ["en", "English"], ["de", "German"], ["es", "Spanish"], ["fr", "French"],
          ["it", "Italian"], ["ja", "Japanese"], ["ko", "Korean"], ["pt", "Portuguese"], ["zh", "Chinese"],
        ]),
        toggleField("diarization", "Diarization"),
        textField("locale", "Locale", "Auto (or e.g. en-us)", "110px"),
        field("prompt", "Prompt (optional)", {
          type: "textarea",
          placeholder: "e.g. Output must be in lexical format. Pay attention to Kenichi Kumatani, John McDonough.",
          fullWidth: true,
        }),
      ],
      definition: ({ task, targetLanguage, diarization, locale, prompt }) => ({
        enhancedMode: {
          enabled: true,
          task: task || "transcribe",
          ...(task === "translate" && targetLanguage && { targetLanguage }),
          ...(prompt?.trim() && { prompt: [prompt.trim()] }),
        },
        ...(diarization === "true" && task !== "translate" && { diarization: { enabled: true } }),
        ...(locale?.trim() && { locales: [locale.trim()] }),
      }),
    }),

    mai_transcribe_2: azureSpeechProvider({
      name: `mai/${MAI_BATCH_MODEL.toLowerCase()}`,
      audioFormat: "wav",
      apiVersion: "2025-10-15",
      fields: [
        AZURE_ENDPOINT_FIELD,
        keyField("Foundry / Speech Key...", "200px"),
        selectField("style", "Style", [["verbatim", "Verbatim"], ["clean", "Clean"]]),
        toggleField("diarization", "Diarization"),
        textField("locale", "Locale", "Auto (or e.g. en)", "80px"),
      ],
      definition: ({ style, diarization, locale }) => ({
        enhancedMode: { enabled: true, model: MAI_BATCH_MODEL, modelOptions: { transcribeStyle: style || "verbatim" } },
        ...(diarization === "true" && { diarization: { enabled: true } }),
        ...(locale?.trim() && { locales: [locale.trim()] }),
      }),
    }),

    azure: azureSpeechProvider({
      name: "azure/fast-transcription",
      audioFormat: "webm",
      apiVersion: "2024-11-15",
      fields: [AZURE_ENDPOINT_FIELD, keyField("Azure Speech Key...", "200px")],
      definition: () => ({ locales: ["en-US"] }),
    }),

    groq: {
      group: "rest",
      name: `groq/${GROQ_MODEL}`,
      audioFormat: "webm",
      fields: [keyField("gsk_...", "260px")],
      url: () => "https://api.groq.com/openai/v1/audio/transcriptions",
      headers: ({ key }) => ({ Authorization: `Bearer ${key.trim()}` }),
      formFields: () => [
        { name: "model", value: GROQ_MODEL },
        { name: "response_format", value: "verbose_json" },
        { name: "temperature", value: "0" },
      ],
      fileFieldName: "file",
      parseResponse: (data) => data.text || JSON.stringify(data, null, 2),
    },

    // xAI STT REST with HTTP half-duplex multipart streaming (raw 16 kHz PCM16 or WebM/Opus).
    // Docs: ./xai.md
    xai_stt: {
      group: "rest",
      name: `xai/${XAI_STT_MODEL}`,
      audioFormat: ({ encoding }) => (encoding === "webm" && supportsWebmOpus ? "webm" : "pcm"),
      fields: [XAI_COMMON_FIELDS[0], xaiRestEncodingField, ...XAI_COMMON_FIELDS.slice(1)],
      validate: validateXaiConfig,
      url: () => `https://${XAI_API}/v1/stt`,
      headers: ({ key }) => ({ Authorization: `Bearer ${key.trim()}` }),
      formFields: buildXaiSttFields,
      fileFieldName: "file",
      parseResponse: parseXaiSttResponse,
    },
  }).map(([id, def]) => [id, { id, ...def }]),
);

// ───────────────────────── State & DOM Wiring ─────────────────────────

const $ = (id) => document.getElementById(id);

const providerSelect = $("provider-select");
const credentials = $("credentials");
const recordBtn = $("recordBtn");
const stopBtn = $("stopBtn");
const submitBtn = $("submitBtn");
const recordingIndicator = $("recording-indicator");
const status = $("status");
const output = $("output");
const metricEls = Object.fromEntries(["chunks", "queued", "transmitted", "elapsed", "rate", "latency", "state"].map((k) => [k, $(`m-${k}`)]));

renderProviderSelect();
let currentProvider = providers[localStorage.getItem(PROVIDER_STORAGE_KEY)] ?? providers[providerSelect.value];
let recorder = null;
let micStream = null;
let recordedChunks = [];
let metrics = createMetrics();
let metricsInterval = null;

providerSelect.value = currentProvider.id;
renderCredentials();
detectRawOpusSupport().then((rate) => {
  if (!rate) return;
  opusSampleRate = rate;
  xaiLiveEncodingField.options.push({ value: "opus", label: "Opus (raw)" });
  if (currentProvider.id === "xai_stt_live") renderCredentials();
});

providerSelect.onchange = ({ target }) => {
  currentProvider = providers[target.value];
  localStorage.setItem(PROVIDER_STORAGE_KEY, currentProvider.id);
  renderCredentials();
};

document.querySelectorAll('input[name="mode"]').forEach((radio) => {
  radio.onchange = () => {
    const isRest = getMode() === "rest";
    submitBtn.hidden = !isRest;
    submitBtn.disabled = true;
    recordBtn.textContent = isRest ? "⏺ Record" : "⏺ Record & Stream";
    recordedChunks = [];
  };
});

recordBtn.onclick = async () => {
  const config = getProviderConfig();
  const error = validateConfig(currentProvider, config);
  if (error) return setStatus(error);

  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const format = typeof currentProvider.audioFormat === "function" ? currentProvider.audioFormat(config) : currentProvider.audioFormat;
    recorder = createRecorder(format);
    recordedChunks = [];
    metrics = createMetrics("recording");
    startMetricsInterval();
    setUI("recording");

    const startConsumer = getMode() === "stream" ? prepareStreaming(config) : prepareLocalRecording();
    await recorder.start(micStream);
    startConsumer?.();
  } catch (err) {
    releaseMic();
    stopMetricsInterval();
    setUI("idle", "Mic error: " + err.message);
  }
};

stopBtn.onclick = () => {
  if (recorder?.state !== "recording") return;
  recorder.stop();
  if (getMode() === "stream") setStatus("Stopping... flushing upload & waiting for response...");
};

submitBtn.onclick = async () => {
  const config = getProviderConfig();
  const error = validateConfig(currentProvider, config);
  if (error) return setStatus(error);
  if (!recordedChunks.length) return setStatus("Record audio first");

  setUI("uploading", `Uploading to ${currentProvider.name}...`);
  Object.assign(metrics, { transmitted: 0, stopTime: Date.now(), resultTime: null });
  startMetricsInterval();

  recordedChunks = recorder.finalizeChunks(recordedChunks);
  await runTranscription(config, streamFromChunks(recordedChunks));

  setUI("recorded");
  stopMetricsInterval();
};

// ───────────────────────── Controller ─────────────────────────

function prepareStreaming(config) {
  const { stream, push, close } = createPushStream();

  recorder.onData = (chunk) => {
    trackChunk(chunk);
    push(chunk);
  };
  recorder.onStop = () => {
    Object.assign(metrics, { stopTime: Date.now(), state: "flushing upload" });
    close();
  };

  return () => {
    setStatus(`Recording & streaming to ${currentProvider.name}...`);
    runTranscription(config, stream).finally(() => {
      releaseMic();
      setUI("idle");
      stopMetricsInterval();
    });
  };
}

function prepareLocalRecording() {
  recorder.onData = (chunk) => {
    trackChunk(chunk);
    recordedChunks.push(chunk);
  };
  recorder.onStop = () => {
    releaseMic();
    metrics.state = "recorded, ready to submit";
    setUI("recorded", `Recorded ${fmtKB(metrics.queued)} (${recorder.ext.toUpperCase()}). Click Transcribe.`);
    stopMetricsInterval();
  };
  return () => setStatus("Recording locally...");
}

async function runTranscription(config, audioStream) {
  Object.assign(metrics, { transmitStartTime: Date.now(), state: "uploading" });
  const baseText = output.value;
  const setOutput = (text) => {
    output.value = baseText && text ? `${baseText} ${text}` : baseText || text;
  };

  try {
    let text;
    if (currentProvider.transcribe) {
      text = await currentProvider.transcribe(config, audioStream, setOutput, recorder);
    } else {
      const { url, headers, body } = buildRequest(currentProvider, config, audioStream, recorder);
      const resp = await fetch(url, { method: "POST", headers, body: body.pipeThrough(meterStream()), duplex: "half" });
      metrics.state = "reading response";
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
      text = currentProvider.parseResponse(await resp.json(), config);
    }
    // Realtime providers stamp resultTime when the final message arrives; HTTP ones stamp it here.
    Object.assign(metrics, { resultTime: metrics.resultTime ?? Date.now(), state: "done" });
    setOutput(text);
    setStatus(`Done. ${text.length} chars. Latency: ${metrics.resultTime - metrics.stopTime}ms`);
  } catch (err) {
    metrics.state = "error";
    output.value = baseText;
    setStatus("Error: " + err.message);
  }
}

function trackChunk(chunk) {
  metrics.chunks++;
  metrics.queued += chunk.byteLength;
}

function releaseMic() {
  micStream?.getTracks().forEach((track) => track.stop());
}

// ───────────────────────── UI & Metrics ─────────────────────────

function setUI(state, message) {
  const { record, stop, submit, indicator, editable } = UI_STATES[state];
  recordBtn.disabled = !record;
  stopBtn.disabled = !stop;
  submitBtn.disabled = !submit;
  recordingIndicator.hidden = !indicator;
  output.readOnly = !editable;
  if (message != null) setStatus(message);
}

function setStatus(message) { status.textContent = message; }
function getMode() { return document.querySelector('input[name="mode"]:checked').value; }
function storageKey(fieldId) { return `${STORAGE_PREFIX}${currentProvider.id}_${fieldId}`; }

function renderProviderSelect() {
  providerSelect.replaceChildren(
    ...PROVIDER_GROUPS.map(([groupId, label]) => {
      const group = document.createElement("optgroup");
      group.label = label;
      const items = Object.values(providers)
        .filter((p) => p.group === groupId)
        .sort((a, b) => a.name.localeCompare(b.name));
      group.append(...items.map((p) => new Option(p.name, p.id)));
      return group;
    }),
  );
}

function renderCredentials() {
  credentials.replaceChildren(
    ...currentProvider.fields.map((f) => {
      const input = createField(f);
      input.dataset.fieldId = f.id;
      if (f.width) input.style.width = f.width;
      input.value = localStorage.getItem(storageKey(f.id)) ?? f.default ?? "";
      if (f.type === "select" && input.selectedIndex === -1) input.value = f.default ?? "";
      input.oninput = input.onchange = () => localStorage.setItem(storageKey(f.id), input.value);

      const label = document.createElement("label");
      if (f.fullWidth) label.classList.add("full-width");
      label.append(`${f.label}: `, input);
      return label;
    }),
  );
}

function createField({ type = "text", placeholder = "", options = [] }) {
  if (type === "select") {
    const select = document.createElement("select");
    select.append(...options.map(({ value, label }) => new Option(label, value)));
    return select;
  }
  if (type === "textarea") return Object.assign(document.createElement("textarea"), { placeholder, rows: 1 });
  const input = Object.assign(document.createElement("input"), { type, placeholder });
  if (type === "password") {
    input.autocomplete = "new-password";
    for (const [attr, value] of PASSWORD_MANAGER_IGNORE_ATTRS) input.setAttribute(attr, value);
  }
  return input;
}

function getProviderConfig() {
  return Object.fromEntries([...credentials.querySelectorAll("input, select, textarea")].map((el) => [el.dataset.fieldId, el.value]));
}

function validateConfig({ fields, name, validate }, config) {
  const missing = fields.find((f) => f.required && !config[f.id]?.trim());
  if (missing) return `${missing.label} is required for ${name}.`;
  return validate?.(config) ?? null;
}

function createMetrics(state = "idle") {
  return { chunks: 0, queued: 0, transmitted: 0, startTime: Date.now(), transmitStartTime: null, stopTime: null, resultTime: null, state };
}

function updateMetricsUI() {
  const { chunks, queued, transmitted, startTime, transmitStartTime, stopTime, resultTime, state } = metrics;
  const now = Date.now();
  const elapsed = (now - startTime) / 1000;
  const txElapsed = transmitStartTime ? (now - transmitStartTime) / 1000 : elapsed;

  metricEls.chunks.textContent = chunks;
  metricEls.queued.textContent = fmtKB(queued);
  metricEls.transmitted.textContent = fmtKB(transmitted);
  metricEls.elapsed.textContent = elapsed.toFixed(1) + "s";
  metricEls.rate.textContent = txElapsed > 0 && transmitted > 0 ? fmtKB(transmitted / txElapsed) + "/s" : "0 KB/s";
  metricEls.state.textContent = state;
  metricEls.latency.textContent = !stopTime ? "—" : resultTime ? `${resultTime - stopTime} ms` : `${now - stopTime} ms …`;
}

function startMetricsInterval() {
  clearInterval(metricsInterval);
  metricsInterval = setInterval(updateMetricsUI, METRICS_TICK_MS);
  updateMetricsUI();
}

function stopMetricsInterval() {
  setTimeout(() => {
    updateMetricsUI();
    clearInterval(metricsInterval);
  }, 200);
}

function meterStream() {
  return new TransformStream({
    transform(chunk, ctrl) {
      metrics.transmitted += chunk.byteLength;
      ctrl.enqueue(chunk);
    },
    flush() {
      metrics.state = "upload complete, awaiting response";
    },
  });
}

function fmtKB(bytes) { return (bytes / 1024).toFixed(1) + " KB"; }

// ───────────────────────── Shared Protocol Utilities ─────────────────────────

async function fetchJson(url, options, label) {
  const resp = await fetch(url, options);
  if (!resp.ok) throw new Error(`${label} HTTP ${resp.status}: ${await resp.text()}`);
  return resp.json();
}

// Generic WebSocket session driver shared by Gemini Live, ElevenLabs Live, and xAI Live.
// Handles connection, ready-handshake, chunk streaming, transmitted byte metering, resultTime, and cleanup.
async function runWebSocketSession({ url, protocols, binaryType, audioStream, onOpen, onReady, onMessage, onChunk, onEnd, onCleanup }) {
  metrics.state = "connecting";
  const ws = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
  if (binaryType) ws.binaryType = binaryType;

  let markReady;
  const ready = new Promise((r) => (markReady = r));
  let settled = false;
  let ctx;

  const result = new Promise((resolve, reject) => {
    const finish = (text) => {
      if (settled) return;
      settled = true;
      metrics.resultTime = Date.now(); // Stop→Result ends here
      resolve(text);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    ctx = { ws, ready: () => markReady(), finish, fail };

    if (onOpen) ws.onopen = () => onOpen(ctx);
    ws.onmessage = (ev) => {
      try {
        onMessage(ev, ctx);
      } catch (err) {
        fail(err);
      }
    };
    ws.onerror = () => fail("WebSocket error");
    ws.onclose = (e) => fail(`WebSocket closed before result (${e.code}${e.reason ? " " + e.reason : ""})`);
  });
  result.catch(() => {}); // avoid unhandled-rejection noise; awaited below

  try {
    await Promise.race([ready, result]);
    if (settled) return await result;
    onReady?.(ctx);

    metrics.state = "streaming";
    let sent = 0;
    for await (const chunk of audioStream) {
      if (settled || ws.readyState !== WebSocket.OPEN) break;
      if (!chunk.byteLength) continue;
      const tx = onChunk(chunk, ctx);
      if (tx) metrics.transmitted += tx;
      sent += chunk.byteLength;
    }
    if (settled || ws.readyState !== WebSocket.OPEN) return await result;
    if (!sent) throw new Error("No audio recorded");

    const tail = onEnd(ctx);
    if (tail) metrics.transmitted += tail;
    metrics.state = "committed, awaiting transcript";
    return await result;
  } finally {
    onCleanup?.();
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
  }
}

// Groups consecutive word tokens by speaker into "[Speaker]: text" lines.
function formatSpeakerTurns(items, { getSpeaker, getText = (x) => x.text ?? "", isSpacing } = {}) {
  const hasSpacing = Boolean(isSpacing && items.some(isSpacing));
  const turns = [];
  for (const item of items) {
    if (isSpacing?.(item)) {
      if (turns.length) turns[turns.length - 1].text += getText(item);
      continue;
    }
    const token = getText(item);
    if (!token?.trim()) continue;
    const speaker = getSpeaker(item);
    const prev = turns[turns.length - 1];
    if (prev && prev.speaker === speaker) prev.text += hasSpacing ? token : ` ${token.trim()}`;
    else turns.push({ speaker, text: hasSpacing ? token : token.trim() });
  }
  return turns
    .map((t) => `[${t.speaker}]: ${t.text.trim()}`)
    .filter((line) => !line.endsWith(": "))
    .join("\n");
}

function parseCsvList(value = "") {
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function normalizeEndpoint(endpoint = "") {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ───────────────────────── Gemini ─────────────────────────

function geminiLiveTranscribe(config, audioStream, onPartial) {
  const isSmart = config.mode === "SMART";
  const customVocabulary = parseCsvList(config.vocabulary);
  const setupMessage = {
    setup: {
      model: `models/${GEMINI_TRANSCRIBE_LIVE_MODEL}`,
      generationConfig: { responseModalities: ["TEXT"] },
      realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
      inputAudioTranscription: {
        mode: isSmart ? "SMART" : "VERBATIM",
        languageCodes: parseCsvList(config.language),
        ...(customVocabulary.length && { customVocabulary }),
      },
    },
  };

  const decoder = new TextDecoder();
  const finals = [];
  let smartText = "";
  let partial = "";
  let commitSent = false;
  let gotFinal = false;
  let gotGenComplete = false;

  const currentFinal = () => (isSmart ? smartText : finals.join(" "));
  const show = () => onPartial((isSmart ? [smartText, partial] : [...finals, partial]).filter(Boolean).join(" "));

  return runWebSocketSession({
    url: `wss://${GEMINI_API}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(config.key.trim())}`,
    binaryType: "arraybuffer",
    audioStream,
    onOpen: ({ ws }) => {
      metrics.state = "configuring session";
      ws.send(JSON.stringify(setupMessage));
    },
    onReady: ({ ws }) => ws.send(JSON.stringify({ realtimeInput: { activityStart: {} } })),
    onMessage: ({ data }, { ready, finish, fail }) => {
      const msg = JSON.parse(typeof data === "string" ? data : decoder.decode(data));
      if (msg.error) return fail(msg.error.message ?? JSON.stringify(msg.error));
      if ("setupComplete" in msg) return ready();

      const sc = msg.serverContent;
      if (!sc) return;
      if (sc.interimInputTranscription) {
        partial = sc.interimInputTranscription.text ?? "";
        show();
      }
      if (sc.inputTranscription) {
        partial = "";
        if (isSmart) smartText = sc.inputTranscription.text ?? "";
        else if (sc.inputTranscription.text?.trim()) finals.push(sc.inputTranscription.text.trim());
        show();
        if (commitSent) gotFinal = true;
      }
      if (commitSent && sc.generationComplete) gotGenComplete = true;
      if (commitSent && (sc.turnComplete || (gotFinal && gotGenComplete))) return finish(currentFinal());
    },
    onChunk: (chunk, { ws }) => {
      ws.send(JSON.stringify({ realtimeInput: { audio: { data: bytesToBase64(chunk), mimeType: `audio/pcm;rate=${SAMPLE_RATE}` } } }));
      return chunk.byteLength;
    },
    onEnd: ({ ws }) => {
      commitSent = true;
      ws.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
    },
  });
}

function buildGeminiTranscribeRequest(config, audioStream, { mimeType }) {
  const languageCodes = parseCsvList(config.language);
  const customVocabulary = parseCsvList(config.vocabulary);
  const transcriptionConfig = {
    ...(languageCodes.length && { language_codes: languageCodes }),
    ...(customVocabulary.length && { custom_vocabulary: customVocabulary }),
  };

  if (config.mode === "smart") {
    transcriptionConfig.mode = "smart";
  } else if (config.diarization === "true" || config.timestamps === "true") {
    transcriptionConfig.mode = {
      type: "verbatim",
      ...(config.diarization === "true" && { diarization_mode: "speaker" }),
      ...(config.timestamps === "true" && { timestamp_granularities: ["word"] }),
    };
  }

  const generationConfig = Object.keys(transcriptionConfig).length ? { transcription_config: transcriptionConfig } : null;
  return {
    url: `https://${GEMINI_API}/v1beta/interactions`,
    headers: { "x-goog-api-key": config.key.trim(), "Content-Type": "application/json" },
    body: buildGeminiJsonStream({ model: GEMINI_TRANSCRIBE_MODEL, mimeType, generationConfig, audioStream }),
  };
}

function parseGeminiTranscribeResponse(data) {
  if (data?.status === "failed") throw new Error(data.error?.message || JSON.stringify(data));
  const blocks = data?.steps?.length ? data.steps.flatMap((s) => s.content ?? []) : (data?.outputs ?? []);
  const textParts = blocks.map((c) => c?.text).filter((t) => typeof t === "string");
  const wordInfos = blocks.flatMap((c) => c?.annotations ?? []).filter((a) => a?.type === "word_info");

  if (wordInfos.some((w) => w.start_offset && w.end_offset)) {
    return wordInfos.map((w) => `${w.speaker ? `[${w.speaker}] ` : ""}(${w.start_offset} -> ${w.end_offset}) ${w.text ?? ""}`).join("\n");
  }
  if (wordInfos.some((w) => w.speaker)) {
    const formatted = formatSpeakerTurns(wordInfos, { getSpeaker: (w) => w.speaker ?? "unknown" });
    if (formatted) return formatted;
  }
  return textParts.length ? textParts.join("\n") : JSON.stringify(data, null, 2);
}

// ───────────────────────── ElevenLabs ─────────────────────────

function isElevenLabsDiarized(config) { return config?.diarize === "true" || config?.diarize === "names"; }

async function elevenLabsLiveTranscribe(config, audioStream, onPartial) {
  const commitStrategy = config.commitStrategy || "manual";
  const diarizeEnabled = isElevenLabsDiarized(config);
  const languages = parseCsvList(config.language);

  metrics.state = "fetching token";
  const { token } = await fetchJson(
    `https://${ELEVENLABS_API}/v1/single-use-token/realtime_scribe`,
    { method: "POST", headers: { "xi-api-key": config.key.trim() } },
    "Token",
  );

  const params = new URLSearchParams({
    model_id: ELEVENLABS_LIVE_MODEL,
    audio_format: `pcm_${SAMPLE_RATE}`,
    commit_strategy: commitStrategy,
    token,
  });
  if (languages.length) {
    params.set("language_code", languages[0]);
    for (const code of languages.slice(1)) params.append("secondary_languages", code);
  }
  if (config.multilang === "true") params.set("multilang_mode", "true");
  if (diarizeEnabled) params.set("diarize", "true");
  if (config.diarize === "names") params.set("infer_speaker_names", "true");
  if (config.noVerbatim === "true") params.set("no_verbatim", "true");
  for (const term of parseCsvList(config.keyterms)) params.append("keyterms", term);

  const segments = []; // indexed by segment_index: { text, words }
  let speakerNames = {};
  let partialText = "";
  let partialWords = null;
  let commitSent = false;
  let awaitingDiarizeIndex = null;
  let held = null;
  let settleTimer = null;

  const render = (includePartial) => {
    const items = segments.filter(Boolean);
    if (!diarizeEnabled) return [...items.map((s) => s.text), includePartial ? partialText : ""].filter(Boolean).join(" ");
    if (includePartial) items.push({ text: partialText, words: partialWords });
    const blocks = [];
    let wordBuf = [];
    const flush = () => {
      if (!wordBuf.length) return;
      const formatted = formatElevenLabsWords(wordBuf, speakerNames);
      if (formatted) blocks.push(formatted);
      wordBuf = [];
    };
    for (const { text, words } of items) {
      if (words?.length) {
        wordBuf.push(...words);
      } else if (text) {
        flush();
        blocks.push(text);
      }
    }
    flush();
    return blocks.join("\n");
  };

  const show = () => onPartial(render(true));
  const sendChunk = (ws, bytes, commit) => {
    ws.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: bytesToBase64(bytes), commit, sample_rate: SAMPLE_RATE }));
    return bytes.byteLength;
  };

  return runWebSocketSession({
    url: `wss://${ELEVENLABS_API}/v1/speech-to-text/realtime?${params}`,
    audioStream,
    onMessage: ({ data }, { ready, finish, fail }) => {
      const msg = JSON.parse(data);
      switch (msg.message_type) {
        case "session_started":
          return ready();
        case "partial_transcript":
          partialText = msg.text ?? "";
          partialWords = Array.isArray(msg.words) ? msg.words : null;
          return show();
        case "committed_transcript": {
          partialText = "";
          partialWords = null;
          const idx = msg.segment_index ?? segments.length;
          const seg = (segments[idx] ??= { text: "", words: null });
          seg.text = msg.text?.trim() ?? "";
          if (!diarizeEnabled) return commitSent ? finish(render(false)) : show();
          show();
          if (commitSent) {
            if (seg.words) return finish(render(false));
            awaitingDiarizeIndex = idx;
          }
          return;
        }
        case "diarized_transcript": {
          const idx = msg.segment_index ?? segments.length;
          const seg = (segments[idx] ??= { text: "", words: null });
          seg.text = msg.text?.trim() ?? seg.text;
          seg.words = Array.isArray(msg.words) ? msg.words : [];
          show();
          if (commitSent && awaitingDiarizeIndex != null && idx >= awaitingDiarizeIndex) return finish(render(false));
          return;
        }
        case "speakers_merged":
          for (const words of [...segments.filter(Boolean).map((s) => s.words), partialWords]) {
            for (const w of words ?? []) if (w.speaker_id === msg.from_speaker_id) w.speaker_id = msg.to_speaker_id;
          }
          return show();
        case "speaker_names":
          speakerNames = msg.speaker_names ?? {};
          return show();
        case "eager_end_of_turn":
        case "turn_resumed":
        case "keyterms_updated":
        case "keyterms_update_rejected":
          return;
        case "warning":
          return console.warn("Scribe warning:", msg.warning ?? msg);
        default:
          if (msg.error || msg.message_type === "error" || msg.message_type?.endsWith("_error")) {
            fail(`${msg.message_type}: ${msg.error ?? JSON.stringify(msg)}`);
          }
      }
    },
    // Hold back one chunk so the final chunk carries commit:true directly when the stream ends.
    onChunk: (chunk, { ws }) => {
      const tx = held ? sendChunk(ws, held, false) : 0;
      held = chunk;
      return tx;
    },
    onEnd: ({ ws, finish }) => {
      commitSent = true;
      // In auto-commit modes (turn_prediction / vad), trailing silence may not emit another commit.
      if (commitStrategy !== "manual") {
        const pendingDiarize = diarizeEnabled && segments.some((s) => s.text && !s.words);
        const alreadyDone = !partialText.trim() && !pendingDiarize && segments.some(Boolean);
        settleTimer = setTimeout(() => finish(render(!alreadyDone)), alreadyDone ? 300 : 2000);
      }
      return sendChunk(ws, held, true);
    },
    onCleanup: () => clearTimeout(settleTimer),
  });
}

function buildElevenLabsScribeFields(config) {
  const fields = [
    { name: "model_id", value: ELEVENLABS_BATCH_MODEL },
    { name: "file_format", value: "pcm_s16le_16" },
  ];
  if (config.noVerbatim === "true") fields.push({ name: "no_verbatim", value: "true" });
  if (config.numbersFormat) fields.push({ name: "numbers_format", value: config.numbersFormat });
  if (isElevenLabsDiarized(config)) fields.push({ name: "diarize", value: "true" });
  if (config.diarize === "names") fields.push({ name: "infer_speaker_names", value: "true" });

  const languages = parseCsvList(config.language);
  if (languages.length) {
    fields.push({ name: "language_code", value: languages[0] });
    for (const code of languages.slice(1)) fields.push({ name: "secondary_language_codes", value: code });
  }
  for (const term of parseCsvList(config.keyterms)) fields.push({ name: "keyterms", value: term });
  return fields;
}

function parseElevenLabsScribeResponse(data, config) {
  if (isElevenLabsDiarized(config) && data?.words?.some((w) => w.speaker_id != null)) {
    const formatted = formatElevenLabsWords(data.words, data.speaker_names ?? {});
    if (formatted) return formatted;
  }
  return typeof data?.text === "string" ? data.text : JSON.stringify(data, null, 2);
}

function formatElevenLabsWords(words, speakerNames = {}) {
  return formatSpeakerTurns(words, {
    getSpeaker: (w) => speakerNames[w.speaker_id] ?? w.speaker_id ?? "unknown",
    isSpacing: (w) => w.type === "spacing",
  });
}

// ───────────────────────── xAI ─────────────────────────

function xaiCommonParams(config) {
  const lang = config.language?.trim();
  const params = [["model", XAI_STT_MODEL]];
  if (lang) params.push(["language", lang]);
  if (config.format === "true" && lang) params.push(["format", "true"]);
  if (config.diarize === "true") params.push(["diarize", "true"]);
  if (config.fillerWords === "true") params.push(["filler_words", "true"]);
  for (const term of parseCsvList(config.keyterms)) params.push(["keyterm", term]);
  return params;
}

async function xaiLiveTranscribe(config, audioStream, onPartial, recorderInfo) {
  const key = config.key.trim();
  const diarizeEnabled = config.diarize === "true";
  const isOpus = recorderInfo ? recorderInfo.ext === "opus" : config.encoding === "opus";

  let token = key;
  if (!key.startsWith("xai-realtime-client-secret-")) {
    metrics.state = "fetching token";
    const data = await fetchJson(
      `https://${XAI_API}/v1/realtime/client_secrets`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expires_after: { seconds: 300 } }),
      },
      "Token",
    );
    if (!data.value) throw new Error("Token response missing value");
    token = data.value;
  }

  const params = new URLSearchParams(xaiCommonParams(config));
  params.set("encoding", isOpus ? "opus" : "pcm");
  params.set("interim_results", "true");
  if (!isOpus) params.set("sample_rate", String(SAMPLE_RATE));
  if (config.smartTurn) {
    params.set("smart_turn", config.smartTurn);
    params.set("smart_turn_timeout", "3000");
  }

  const utterances = []; // completed speech_final=true utterances
  let currentChunks = []; // locked chunk-final (is_final=true, speech_final=false) chunks
  let interim = null;

  const render = (includeInterim) => {
    const parts = [...utterances, ...currentChunks, ...(includeInterim && interim ? [interim] : [])];
    const diarized = diarizeEnabled ? formatXaiWords(parts.flatMap((p) => p.words ?? [])) : "";
    return diarized || parts.map((p) => p.text?.trim()).filter(Boolean).join(" ");
  };

  return runWebSocketSession({
    url: `wss://${XAI_API}/v1/stt?${params}`,
    protocols: [`xai-client-secret.${token}`],
    audioStream,
    onMessage: ({ data }, { ready, finish, fail }) => {
      const msg = JSON.parse(data);
      switch (msg.type) {
        case "transcript.created":
          return ready();
        case "transcript.partial": {
          const entry = { text: msg.text ?? "", words: Array.isArray(msg.words) ? msg.words : [] };
          if (!msg.is_final) interim = entry;
          else if (msg.speech_final) {
            interim = null;
            currentChunks = [];
            if (entry.text.trim() || entry.words.length) utterances.push(entry);
          } else {
            interim = null;
            if (entry.text.trim() || entry.words.length) currentChunks.push(entry);
          }
          return onPartial(render(true));
        }
        case "transcript.done":
          return finish((diarizeEnabled && formatXaiWords(msg.words)) || msg.text?.trim() || render(false));
        case "error":
          return fail(msg.message ?? JSON.stringify(msg));
      }
    },
    onChunk: (chunk, { ws }) => {
      ws.send(chunk); // raw binary PCM16 or raw Opus packet (no base64)
      return chunk.byteLength;
    },
    onEnd: ({ ws }) => ws.send(JSON.stringify({ type: "audio.done" })),
  });
}

function buildXaiSttFields(config, recorderInfo) {
  const isRawPcm = recorderInfo ? recorderInfo.ext === "pcm" : config.encoding !== "webm";
  const params = xaiCommonParams(config);
  if (isRawPcm) params.push(["audio_format", "pcm"], ["sample_rate", String(SAMPLE_RATE)]);
  return params.map(([name, value]) => ({ name, value }));
}

function parseXaiSttResponse(data, config) {
  const diarized = config?.diarize === "true" ? formatXaiWords(data?.words) : "";
  return diarized || (typeof data?.text === "string" ? data.text : JSON.stringify(data, null, 2));
}

function formatXaiWords(words) {
  if (!words?.some((w) => w.speaker != null)) return "";
  return formatSpeakerTurns(words, { getSpeaker: (w) => (w.speaker != null ? `Speaker ${w.speaker}` : "Unknown") });
}

// ───────────────────────── Azure & MAI ─────────────────────────

async function maiStreamingSdkTranscribe(config, audioStream, onPartial) {
  metrics.state = "loading Speech SDK";
  const sdk = await import(SPEECH_SDK_URL);

  const speechConfig = sdk.SpeechConfig.fromSubscription(config.key.trim(), config.region.trim());
  speechConfig.setModel(MAI_LIVE_MODEL);
  const pushStream = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(SAMPLE_RATE, 16, 1));
  const recognizer = new sdk.SpeechRecognizer(speechConfig, sdk.AudioConfig.fromStreamInput(pushStream));

  const finals = [];
  let partial = "";
  const show = () => onPartial([...finals, partial].filter(Boolean).join(" "));

  const result = new Promise((resolve, reject) => {
    recognizer.recognizing = (_, e) => {
      partial = e.result.text;
      show();
    };
    recognizer.recognized = (_, e) => {
      partial = "";
      if (e.result.reason === sdk.ResultReason.RecognizedSpeech && e.result.text) finals.push(e.result.text);
      show();
    };
    recognizer.canceled = (_, e) => {
      if (e.reason === sdk.CancellationReason.Error) reject(new Error(`Canceled (${sdk.CancellationErrorCode[e.errorCode]}): ${e.errorDetails}`));
    };
    recognizer.sessionStopped = () => {
      metrics.resultTime = Date.now();
      resolve(finals.join(" "));
    };
  });
  result.catch(() => {});

  try {
    metrics.state = "connecting";
    await new Promise((res, rej) => recognizer.startContinuousRecognitionAsync(res, (err) => rej(new Error(err))));

    metrics.state = "streaming";
    let sent = 0;
    for await (const chunk of audioStream) {
      if (!chunk.byteLength) continue;
      pushStream.write(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength));
      metrics.transmitted += chunk.byteLength;
      sent += chunk.byteLength;
    }
    if (!sent) throw new Error("No audio recorded");
    pushStream.close(); // end of audio == commit
    metrics.state = "end of audio sent, awaiting transcript";
    return await result;
  } finally {
    await new Promise((res) => recognizer.stopContinuousRecognitionAsync(res, res));
    recognizer.close();
    speechConfig.close();
  }
}

function azureSpeechProvider({ name, audioFormat, apiVersion, fields, definition }) {
  return {
    group: "rest",
    name,
    audioFormat,
    fields,
    url: ({ endpoint }) => `${normalizeEndpoint(endpoint)}/speechtotext/transcriptions:transcribe?api-version=${apiVersion}`,
    headers: ({ key }) => ({ Accept: "application/json", "ocp-apim-subscription-key": key.trim() }),
    formFields: (config) => [{ name: "definition", value: JSON.stringify(definition(config)), contentType: "application/json" }],
    fileFieldName: "audio",
    parseResponse: parseAzureSpeechResponse,
  };
}

function parseAzureSpeechResponse(data) {
  const { phrases = [], combinedPhrases = [] } = data ?? {};
  if (phrases.some((p) => p.speaker != null)) {
    return phrases.map((p) => `${p.speaker != null ? `[Speaker ${p.speaker}]: ` : ""}${p.text || ""}`).filter(Boolean).join("\n");
  }
  const texts = (combinedPhrases.length ? combinedPhrases : phrases).map((p) => p.text).filter(Boolean);
  return texts.length ? texts.join(" ") : typeof data === "string" ? data : JSON.stringify(data, null, 2);
}

// ───────────────────────── Request & Stream Builders ─────────────────────────

function buildRequest(provider, config, audioStream, recorderInfo) {
  if (provider.buildRequest) return provider.buildRequest(config, audioStream, recorderInfo);
  const { ext, mimeType } = recorderInfo;
  const boundary = "----FormBoundary" + Math.random().toString(36).slice(2);
  return {
    url: provider.url(config),
    headers: { ...provider.headers(config), "Content-Type": `multipart/form-data; boundary=${boundary}` },
    body: buildMultipartStream({
      boundary,
      fields: provider.formFields(config, recorderInfo),
      file: { name: provider.fileFieldName, filename: `audio.${ext}`, contentType: mimeType },
      audioStream,
    }),
  };
}

// Streams a Gemini Interactions JSON payload with inline base64 audio chunks (aligned to 3-byte boundaries).
function buildGeminiJsonStream({ model, mimeType, generationConfig, audioStream }) {
  const encoder = new TextEncoder();
  const preamble = encoder.encode(`{"model":${JSON.stringify(model)},"input":[{"type":"audio","mime_type":${JSON.stringify(mimeType)},"data":"`);
  const epilogue = encoder.encode(generationConfig ? `"}],"generation_config":${JSON.stringify(generationConfig)}}` : `"}]}`);

  return new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(preamble);
      let carry = new Uint8Array(0);
      for await (const chunk of audioStream) {
        if (!chunk.byteLength) continue;
        let combined = chunk;
        if (carry.byteLength) {
          combined = new Uint8Array(carry.byteLength + chunk.byteLength);
          combined.set(carry);
          combined.set(chunk, carry.byteLength);
        }
        const aligned = combined.byteLength - (combined.byteLength % 3);
        if (aligned > 0) ctrl.enqueue(encoder.encode(bytesToBase64(combined.subarray(0, aligned))));
        carry = aligned < combined.byteLength ? combined.slice(aligned) : new Uint8Array(0);
      }
      if (carry.byteLength > 0) ctrl.enqueue(encoder.encode(bytesToBase64(carry)));
      ctrl.enqueue(epilogue);
      ctrl.close();
    },
  });
}

function buildMultipartStream({ boundary, fields, file, audioStream }) {
  const CRLF = "\r\n";
  const encoder = new TextEncoder();
  const fieldParts = fields
    .map(
      ({ name, value, contentType }) =>
        `--${boundary}${CRLF}Content-Disposition: form-data; name="${name}"${CRLF}` +
        (contentType ? `Content-Type: ${contentType}${CRLF}` : "") +
        `${CRLF}${value}${CRLF}`,
    )
    .join("");
  const filePart =
    `--${boundary}${CRLF}Content-Disposition: form-data; name="${file.name}"; filename="${file.filename}"${CRLF}` +
    `Content-Type: ${file.contentType}${CRLF}${CRLF}`;

  return new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(encoder.encode(fieldParts + filePart));
      for await (const chunk of audioStream) ctrl.enqueue(chunk);
      ctrl.enqueue(encoder.encode(`${CRLF}--${boundary}--${CRLF}`));
      ctrl.close();
    },
  });
}

function createPushStream() {
  let controller;
  const stream = new ReadableStream({ start: (ctrl) => (controller = ctrl) });
  return { stream, push: (chunk) => controller.enqueue(chunk), close: () => controller.close() };
}

function streamFromChunks(chunks) {
  return new ReadableStream({
    start(ctrl) {
      chunks.forEach((chunk) => ctrl.enqueue(chunk));
      ctrl.close();
    },
  });
}

// ───────────────────────── Audio Recorders ─────────────────────────

async function detectRawOpusSupport() {
  if (typeof AudioEncoder !== "function" || typeof AudioData !== "function") return null;
  for (const sampleRate of [SAMPLE_RATE, 48000]) {
    try {
      const { supported } = await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate, numberOfChannels: 1, bitrate: OPUS_BITRATE });
      if (supported) return sampleRate;
    } catch {}
  }
  return null;
}

function createRecorder(format) {
  if (format === "webm") return createWebmRecorder();
  if (format === "opus") return createOpusRecorder();
  return createPcmRecorder(format === "wav");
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
      const rate = typeof sampleRate === "function" ? sampleRate() : sampleRate;
      rec.state = "recording";
      context = new AudioContext({ sampleRate: rate });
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

function createPcmRecorder(withWavHeader) {
  return createAudioNodeRecorder({
    ext: withWavHeader ? "wav" : "pcm",
    mimeType: withWavHeader ? "audio/wav" : "application/octet-stream",
    sampleRate: SAMPLE_RATE,
    onStart: withWavHeader ? (emit) => emit(createWavHeader()) : null,
    onAudio: (samples, emit) => emit(float32To16BitPCM(samples)),
    finalizeChunks: (chunks) => {
      if (!withWavHeader) return chunks;
      const [, ...pcm] = chunks;
      const dataLength = pcm.reduce((sum, c) => sum + c.byteLength, 0);
      return [createWavHeader(SAMPLE_RATE, 1, dataLength), ...pcm];
    },
  });
}

function createOpusRecorder() {
  let encoder, timestampUs;
  return createAudioNodeRecorder({
    ext: "opus",
    mimeType: "audio/opus",
    sampleRate: () => {
      if (!opusSampleRate) throw new Error("Raw Opus encoding is not supported in this browser");
      return opusSampleRate;
    },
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

// ───────────────────────── WAV Encoding ─────────────────────────

function createWavHeader(sampleRate = SAMPLE_RATE, numChannels = 1, dataLength = 0x7fffffff) {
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

function float32To16BitPCM(samples) {
  const pcm16 = Int16Array.from(samples, (s) => {
    const clamped = Math.max(-1, Math.min(1, s));
    return clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  });
  return new Uint8Array(pcm16.buffer);
}
