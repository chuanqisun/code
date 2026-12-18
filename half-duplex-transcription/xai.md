# xAI Speech-to-Text (`grok-voice-transcribe-2.0`)

Speech-to-text model from xAI (**`grok-voice-transcribe-2.0`**), available over both a streamable REST endpoint (`POST https://api.grok.com/v1/stt`) and a real-time binary WebSocket endpoint (`wss://api.grok.com/v1/stt`).

Sources (fetched 2026-12-18):
- Speech to Text guide: <https://docs.grok.com/developers/model-capabilities/audio/speech-to-text>
- Voice API reference (client secrets, REST STT, Streaming STT): <https://docs.grok.com/developers/rest-api-reference/inference/voice>
- Ephemeral tokens (browser WebSocket auth): <https://docs.grok.com/developers/model-capabilities/audio/ephemeral-tokens>
- Streaming WebSocket schema: <https://docs.grok.com/stt-streaming.ws.json>

## Summary

| | REST (`POST /v1/stt`) | Live WebSocket (`wss://api.grok.com/v1/stt`) |
| --- | --- | --- |
| Model ID | `grok-voice-transcribe-2.0` (default) | `grok-voice-transcribe-2.0` (default) |
| Auth (server) | `Authorization: Bearer $XAI_API_KEY` | `Authorization: Bearer $XAI_API_KEY` |
| Auth (browser) | `Authorization: Bearer <key>` (CORS `*`, HTTP/2) | Mint ephemeral token via `POST /v1/realtime/client_secrets`, pass subprotocol `xai-client-secret.<token>` |
| Audio input | 12 auto-detected container formats (≤ 500 MB) or raw `pcm`/`mulaw`/`alaw` + `sample_rate` | Raw binary frames (no base64): `pcm`, `mulaw`, `alaw`, or mono raw `opus` packets |
| Languages | 38+ languages with auto-detect & mid-recording code switching | 38+ languages with auto-detect & mid-recording code switching |
| Text formatting (ITN) | `format=true` (requires `language`; 11 supported languages) | `format=true` (requires `language`; 11 supported languages) |
| Diarization | `diarize=true` → integer `words[].speaker` (0-based) | `diarize=true` → integer `words[].speaker` on `transcript.partial` & `transcript.done` |
| Keyterms | Repeated `keyterm` fields (max 100 terms, ≤ 50 chars each) | Repeated `keyterm` query params (max 100 terms, ≤ 50 chars each) |
| Filler words | Removed by default (`filler_words=false`); set `true` to keep | Removed by default (`filler_words=false`); set `true` to keep |
| Turn detection | N/A | VAD `endpointing` (0–5000 ms, default 400 ms) + ML `smart_turn` (0.0–1.0) + `smart_turn_timeout` (1–5000 ms) |
| Redaction | `redact` (`pii`, `pci`, `phi`, or specific types) + `show_redacted_text` (+$0.05/hr) | `redact` (disables interim results; finalized events arrive redacted) |

---

## REST API (Half-Duplex Streaming & Batch)

- **Endpoint**: `POST https://api.grok.com/v1/stt`
- **Auth**: `Authorization: Bearer <XAI_API_KEY>`
- **CORS & HTTP/2**: `access-control-allow-origin: *`, `access-control-allow-headers: *`, HTTP/2 — supports direct browser `fetch(..., { duplex: "half" })` streaming.
- **Body**: `multipart/form-data`. **All option fields must precede `file`** — for streamable uploads, fields sent after `file` may be ignored.

### Half-duplex streaming note

`index.html` supports both raw `pcm` (`audio_format=pcm`, `sample_rate=16000`) and browser-supported `webm` (`MediaRecorder` `audio/webm;codecs=opus`, omitting `audio_format` and `sample_rate` for container auto-detection) streamed directly into `file` over `fetch(..., { duplex: "half" })`. Raw `pcm` at 16 kHz avoids server-side resampling and container header finalization, while `webm` reduces upload bandwidth to ~4–6 KB/s.

### Multipart Parameters

| Parameter | Values / Type | Default | Notes |
| --- | --- | --- | --- |
| `model` | `"grok-voice-transcribe-2.0"` | `"grok-voice-transcribe-2.0"` | |
| `file` | binary file | required (or `url`) | Max 500 MB. Must be the **last** multipart field. |
| `url` | string | — | Server-side download alternative to `file`. |
| `audio_format` | `"pcm"` \| `"mulaw"` \| `"alaw"` | auto-detect | **Only set for raw/headerless audio.** Do not set for WAV, MP3, WebM, etc. |
| `sample_rate` | `8000`, `16000`, `22050`, `24000`, `44100`, `48000` | — | **Required for raw formats** (`pcm`, `mulaw`, `alaw`). Also accepts `sample_rate_hertz`. |
| `language` | BCP-47 / ISO code (e.g. `en`, `es-ES`, `pt-PT`, `ar-SA`) | auto | Biases language detection and selects rules for `format=true`. |
| `format` | `"true"` \| `"false"` | `"false"` | Inverse Text Normalization (numbers, currency, units). **Requires `language`** (HTTP 400 otherwise). Supported: `ar`, `de`, `en`, `es`, `fr`, `ja`, `pt`, `ru`, `sv`, `vi`, `zh`. |
| `diarize` | `"true"` \| `"false"` | `"false"` | Adds 0-based integer `speaker` to each entry in `words`. |
| `filler_words` | `"true"` \| `"false"` | `"false"` | Keeps fillers (`uh`, `um`, `er`) when `true`; strips them when `false`. |
| `keyterm` | repeated form fields | — | Up to 100 terms, ≤ 50 chars each. |
| `multichannel` | `"true"` \| `"false"` | `"false"` | Independent per-channel transcription (2–8 channels); requires `channels` for raw audio. |
| `vad_threshold` | `0.0`–`1.0` | `0` | Voice-activity gate threshold (`0` disables filtering). |
| `redact` | repeated form fields | — | Groups `pii`, `pci`, `phi`, or individual entity types (`ssn`, `bank_account`, etc.). |
| `show_redacted_text` | `"true"` \| `"false"` | `"false"` | Includes original text as `words[].redacted_text` (REST only). |

### Supported Container Formats (Auto-Detected)

`wav`, `mp3`, `ogg`, `opus`, `flac`, `aac`, `mp4`, `m4a`, `mkv` (MP3/AAC/FLAC codecs), `webm`, `avi`, `mov`.

### Response Body

```json
{
  "text": "The balance is $167,983.15.",
  "language": "en",
  "duration": 8.4,
  "words": [
    { "text": "The", "start": 0, "end": 0.24, "speaker": 0 },
    { "text": "balance", "start": 0.24, "end": 0.64, "speaker": 0 }
  ]
}
```

When `multichannel=true`, an additional `channels` array (`[{ index, language, text, words }]`) is included and top-level `text` merges all channels by timestamp. Unlike ElevenLabs, `words` contains word tokens without separate `spacing` items.

---

## Live WebSocket API (`wss://api.grok.com/v1/stt`)

- **Endpoint**: `wss://api.grok.com/v1/stt?model=grok-voice-transcribe-2.0&...`
- **Configuration**: Passed entirely via URL query parameters (no JSON setup message required).
- **Audio frames**: Sent as **raw binary WebSocket frames** (no base64). Recommended chunk size: ~100 ms (3,200 bytes for 16 kHz mono PCM16).

### Browser WebSocket Authentication (Ephemeral Client Secret)

Browsers cannot send `Authorization` headers on `WebSocket`. First exchange the API key for a short-lived client secret (CORS `*` enabled):

```bash
curl -s https://api.grok.com/v1/realtime/client_secrets \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $XAI_API_KEY" \
  -d '{ "expires_after": { "seconds": 300 } }'
# => { "value": "xai-realtime-client-secret-...", "expires_at": 1750000000 }
```

Then connect in the browser passing `xai-client-secret.<value>` as the WebSocket subprotocol:

```js
const ws = new WebSocket(
  "wss://api.grok.com/v1/stt?model=grok-voice-transcribe-2.0&sample_rate=16000&encoding=pcm&interim_results=true",
  [`xai-client-secret.${secret.value}`],
);
```

### Query Parameters

| Parameter | Type | Default | Notes |
| --- | --- | --- | --- |
| `model` | string | `grok-voice-transcribe-2.0` | |
| `encoding` | `"pcm"` \| `"mulaw"` \| `"alaw"` \| `"opus"` | `"pcm"` | `opus` takes one raw Opus packet per binary frame (mono only, ignores `sample_rate`). |
| `sample_rate` | integer | `16000` | `8000`, `16000`, `22050`, `24000`, `44100`, `48000` Hz (16 kHz is native). |
| `interim_results` | boolean | `false` | Emits `is_final=false` partial transcripts roughly every ~500 ms. |
| `endpointing` | integer (`0`–`5000`) | `400` | Silence duration (ms) before firing `speech_final=true`. |
| `language` | string | auto | Language hint and formatting locale. |
| `format` | boolean | `false` | Inverse Text Normalization (requires `language`). |
| `diarize` | boolean | `false` | Adds 0-based integer `speaker` to `words` in `transcript.partial` and `transcript.done`. |
| `filler_words` | boolean | `false` | Keeps filler words (`uh`, `um`, `er`) when `true`. |
| `keyterm` | repeatable string | — | Up to 100 terms, ≤ 50 chars each. |
| `smart_turn` | number (`0.0`–`1.0`) | off | ML end-of-turn confidence threshold (`0.5` balanced, `0.7` conservative, `0.9` strict); adds `end_of_turn_confidence` to partials. |
| `smart_turn_timeout` | integer (`1`–`5000`) | off | Max silence (ms) before forcing `speech_final=true` when `smart_turn` is enabled. |
| `vad_threshold` | number (`0.0`–`1.0`) | `0` | Speech-probability gate (`0` disables filtering). |
| `multichannel` / `channels` | boolean / int (2–8) | `false` / `1` | Interleaved multichannel PCM; adds `channel_index` to events. |
| `redact` | repeatable string | — | Replaces sensitive values with `[TYPE_N]`; suppresses interim results. |

### Client → Server Messages

- **Binary frame**: Raw audio bytes in the configured `encoding`. **Wait for `transcript.created` before sending the first frame.**
  - For **`encoding=opus`**, each binary WebSocket frame must contain **exactly one raw Opus packet** (never concatenated or wrapped in Ogg/WebM) and `sample_rate` should be omitted. In `index.html`, when the browser supports WebCodecs `AudioEncoder` with `codec: "opus"` (feature-detected via `AudioEncoder.isConfigSupported`), `OpusRecorder` encodes mono 24 kbps raw Opus packets (~2.5–4 KB/s) and emits one packet per binary WebSocket frame.
- `{"type": "finalize"}` (or `{"type": "Finalize"}`, optional `"channel": N`): Forces current utterance to finalize as `speech_final=true` while keeping the session open (push-to-talk).
- `{"type": "audio.done"}`: Signals end of audio; server flushes remaining audio, emits `transcript.done`, and closes the socket.

### Server → Client Messages

- `transcript.created`: `{ type, id }` — ASR backend initialized and ready for binary audio frames.
- `transcript.partial`: `{ type, text, words, is_final, speech_final, start, duration, end_of_turn_confidence? }`:
  - `is_final: false, speech_final: false` — **Interim** (may change; only when `interim_results=true`).
  - `is_final: true, speech_final: false` — **Chunk final** (~3 s locked chunk, or demoted by Smart Turn).
  - `is_final: true, speech_final: true` — **Utterance final** (complete stitched utterance).
- `transcript.done`: `{ type, text, words, duration }` — final event after `audio.done`, after which the server closes the socket. (`text` may be empty if all audio was already finalized in earlier events.)
- `error`: `{ type: "error", message }` — closes the connection for most errors (except client JSON parse errors).

### Error Codes (REST)

`400` bad request (e.g. `format=true` without `language`, missing `sample_rate` for raw audio), `401` unauthorized, `413` > 500 MB, `429` rate limited, `502` URL fetch failed, `503` backend/redaction unavailable.
