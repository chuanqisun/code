# ElevenLabs Scribe v3 & Scribe v3 Live

Speech-to-text models from ElevenLabs: **`scribe_v3`** for recorded/REST audio (succeeds `scribe_v2`) and **`scribe_v3_live`** for real-time WebSocket streaming (succeeds `scribe_v2_realtime`).

Sources (fetched 2026-12-18):
- Models overview: <https://elevenlabs.io/docs/overview/models#scribe-v3> and <https://elevenlabs.io/docs/overview/models#scribe-v3-live>
- Speech-to-Text overview: <https://elevenlabs.io/docs/overview/capabilities/speech-to-text>
- Batch REST reference (`POST /v1/speech-to-text`): <https://elevenlabs.io/docs/api-reference/speech-to-text/convert>
- Realtime WebSocket reference (`GET /v1/speech-to-text/realtime`): <https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime>
- Single-use tokens (`POST /v1/single-use-token/{token_type}`): <https://elevenlabs.io/docs/api-reference/tokens/create>
- Guides: [commit strategies & turn prediction](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies), [realtime language options](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/language-options), [realtime diarization](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/diarization), [batch number & language options](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/batch/number-and-language-options), [keyterm prompting & library](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/batch/keyterm-prompting), [realtime event reference](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/event-reference).

## Summary

| | Scribe v3 (`scribe_v3`) | Scribe v3 Live (`scribe_v3_live`) |
| --- | --- | --- |
| Transport | REST `POST /v1/speech-to-text` (`multipart/form-data`) | WebSocket `wss://api.elevenlabs.io/v1/speech-to-text/realtime` |
| Succeeds | `scribe_v2` | `scribe_v2_realtime` |
| Languages | 90+ (auto-detect, `language_code`, `secondary_language_codes`) | 90+ (auto-detect, `language_code`, `secondary_languages`, `multilang_mode`) |
| Accuracy vs v2 | 27% fewer word errors on FLEURS (102 langs: 16.94% → 12.38% per-clip avg WER) | 44% lower semantic WER on FLEURS (73 langs); Earnings-22 5.99% → 3.91%; VoxPopuli 2.13% → 1.71% |
| Speaker diarization | Up to 32 speakers (`diarize=true`), `infer_speaker_names`, `detect_speaker_roles` | Realtime `diarize=true` (`diarized_transcript`, `speakers_merged`) + `infer_speaker_names` (`speaker_names`) |
| Keyterms | Up to 1,000 terms (max 50 chars, 5 words each) | Up to 100 terms (1,000 chars total) + `keyterm_library` up to 10,000 terms (2 MB) |
| New v3-only params | `numbers_format` (`digits`/`words`), `secondary_language_codes` | `commit_strategy=turn_prediction`, `multilang_mode`, `diarize`, `infer_speaker_names`, `keyterm_library` |
| Audio input | Any major audio/video format (≤ 5 GB, ≤ 15 h), or raw `file_format=pcm_s16le_16` | `pcm_8000`..`pcm_48000` (16-bit LE PCM) or `ulaw_8000` |
| Billing note | Metered per second of audio sent (silence is billed) | Metered per second of audio sent (silence is billed) |

### Servers

Default global endpoint is `api.elevenlabs.io` (`https://` / `wss://`). Regional endpoints:
- US: `api.us.elevenlabs.io`
- EU residency: `api.eu.residency.elevenlabs.io`
- India residency: `api.in.residency.elevenlabs.io`
- Singapore residency: `api.sg.residency.elevenlabs.io`

---

## Scribe v3 — REST API (Half-Duplex Streaming)

- **Endpoint**: `POST https://api.elevenlabs.io/v1/speech-to-text`
- **Auth**: `xi-api-key: <key>` header (CORS allows `*` origins and `*` headers over HTTP/2 & HTTP/3), or `?token=<single_use_token>` from `POST /v1/single-use-token/batch_scribe` (15-minute expiry, consumed on use).
- **Body**: `multipart/form-data`.

### Half-duplex streaming note

`index.html` streams raw 16 kHz mono signed 16-bit little-endian PCM directly into the `file` multipart field with `file_format=pcm_s16le_16` and `fetch(..., { duplex: "half" })`. Putting all form fields before the `file` part lets the server read metadata before the audio stream ends, and raw `pcm_s16le_16` avoids container header finalization while giving lower latency than encoded formats.

### Multipart Parameters

| Parameter | Values / Type | Notes |
| --- | --- | --- |
| `model_id` (required) | `"scribe_v3"` | Upgrading from `scribe_v2` only requires changing `model_id`. |
| `file` | binary file | Audio or video, ≥ 100 ms, ≤ 5 GB, ≤ 15 hours (or use `source_url`). |
| `file_format` | `"pcm_s16le_16"` \| `"other"` | Use `"pcm_s16le_16"` for raw 16 kHz mono 16-bit LE PCM (lowest latency). |
| `language_code` | ISO-639-1 or ISO-639-3 | Optional hint; auto-detected when omitted. |
| `secondary_language_codes` | repeated form fields | **Scribe v3 only.** Repeat the field once per code (not a JSON array string). Unrecognized codes are silently skipped. |
| `numbers_format` | `"digits"` \| `"words"` | **Scribe v3 only.** Omit to let the model decide. Sending with non-v3 models returns `invalid_parameters`. |
| `no_verbatim` | `"true"` \| `"false"` | Removes filler words, false starts, and non-speech sounds. |
| `diarize` | `"true"` \| `"false"` | Annotates each word with `speaker_id` (`speaker_0`, `speaker_1`, ...). |
| `infer_speaker_names` | `"true"` \| `"false"` | Requires `diarize=true`. Cannot be combined with `detect_speaker_roles`, `use_speaker_library`, or `entity_redaction`. Not available in data-residency regions. Returns `speaker_names` map. |
| `num_speakers` | integer (≤ 32) | Optional upper bound on speakers. |
| `diarization_threshold` | float (default ~0.22) | Only valid when `diarize=true` and `num_speakers` is unset. |
| `tag_audio_events` | `"true"` \| `"false"` | Tags non-speech events like `(laughter)`. |
| `timestamps_granularity` | `"none"` \| `"word"` \| `"character"` | Word-level or character-level timestamps. |
| `keyterms` | repeated form fields | Up to 1,000 terms (≤ 50 chars, ≤ 5 words each; no `< > { } [ ] \`). +20% surcharge; >100 terms incurs 20 s minimum billing. |
| `transcript_edit` | string (≤ 2,000 chars) | Natural-language post-edit instruction; returned in `edited_transcript`. +30% surcharge. |
| `entity_detection` / `entity_redaction` | string / list | Categories: `all`, `pii`, `phi`, `pci`, `other`, `offensive_language`. |

### Response (`SpeechToTextChunkResponseModel`)

```json
{
  "language_code": "eng",
  "language_probability": 0.98,
  "text": "Hello world!",
  "speaker_names": { "speaker_0": "Dana Kim" },
  "words": [
    { "text": "Hello", "start": 0.0, "end": 0.4, "type": "word", "speaker_id": "speaker_0", "logprob": -0.12 },
    { "text": " ", "start": 0.4, "end": 0.45, "type": "spacing", "speaker_id": "speaker_0", "logprob": 0 },
    { "text": "world!", "start": 0.45, "end": 0.9, "type": "word", "speaker_id": "speaker_0", "logprob": -0.08 }
  ]
}
```

Note that `words` includes `type: "spacing"` whitespace tokens alongside `word` and `audio_event` tokens.

---

## Scribe v3 Live — Realtime WebSocket API

- **Endpoint**: `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v3_live&...`
- **Browser Authentication**: Browsers cannot set custom headers on `WebSocket`. Exchange the API key for a single-use token (valid 15 minutes, consumed on connect), then pass it in `?token=`:

```bash
curl -X POST https://api.elevenlabs.io/v1/single-use-token/realtime_scribe \
  -H "xi-api-key: $ELEVENLABS_API_KEY"
# => { "token": "sutkn_..." }
```

### Query Parameters

| Parameter | Values / Type | Default | Notes |
| --- | --- | --- | --- |
| `model_id` | `"scribe_v3_live"` | `"scribe_v2_realtime"` | Upgrading from v2 realtime only requires changing `model_id`. |
| `token` | string | — | Single-use token (client-side auth alternative to `xi-api-key` header). |
| `audio_format` | `pcm_8000`..`pcm_48000`, `ulaw_8000` | `pcm_16000` | Must match `sample_rate` sent in `input_audio_chunk`. |
| `commit_strategy` | `"manual"` \| `"vad"` \| `"turn_prediction"` | `"manual"` | `turn_prediction` is **Scribe v3 Live only** (commits when `turn_probability >= 0.9` or VAD silence threshold is reached). |
| `end_of_turn_threshold` | `0.7`–`0.95` | `0.9` | Only valid with `commit_strategy=turn_prediction` (otherwise `invalid_request`). |
| `eager_end_of_turn_threshold` | `0.3`–`0.95` | off | Only valid with `commit_strategy=turn_prediction`; emits `eager_end_of_turn` / `turn_resumed`. |
| `vad_threshold`, `vad_silence_threshold_secs`, `min_speech_duration_ms`, `min_silence_duration_ms` | numbers | server defaults | Silence segmentation thresholds for `vad` and `turn_prediction`. |
| `language_code` | ISO-639-1 / 639-3 | auto | Primary language hint. |
| `secondary_languages` | repeated query params | — | Limits language detection to expected languages alongside `language_code`. |
| `multilang_mode` | `true` \| `false` | `false` | **Scribe v3 Live only.** Transcribes mid-sentence language switches in each language's native script. |
| `diarize` | `true` \| `false` | `false` | **Scribe v3 Live only.** Adds draft speaker labels to `partial_transcript`, adds `segment_index` to `committed_transcript`, and emits `diarized_transcript` + `speakers_merged`. |
| `infer_speaker_names` | `true` \| `false` | `false` | Requires `diarize=true`; emits `speaker_names` map as names are discovered. |
| `no_verbatim` | `true` \| `false` | `false` | Removes fillers and false starts. |
| `include_timestamps` | `true` \| `false` | `false` | Emits `committed_transcript_with_timestamps`. |
| `include_language_detection` | `true` \| `false` | `false` | Adds `language_code` to partials and committed transcripts. |
| `keyterms` | repeated query params | — | Up to 100 terms, 1,000 chars total. Can be replaced mid-session via `update_keyterms`. |
| `filter_background_audio` | `true` \| `false` | `false` | **Cannot be combined with `diarize=true`.** |
| `keepalive_interval_ms` | `500`–`10000` | off | Periodic keepalive `partial_transcript` frames during silence. |

### Client → Server Messages

1. **`input_audio_chunk`**:
   ```json
   {
     "message_type": "input_audio_chunk",
     "audio_base_64": "<base64 PCM16>",
     "commit": false,
     "sample_rate": 16000
   }
   ```
   Optional fields accepted **only on the first chunk** (sending later triggers `input_error` and closes the socket):
   - `previous_text`: prior text context.
   - `keyterm_library`: **Scribe v3 Live only**, up to 10,000 non-empty terms (≤ 50 chars each, ≤ 2 MB total).
   In `manual` commit mode, the server still auto-commits after ~36 seconds of audio if no manual commit is sent.

2. **`update_keyterms`**:
   ```json
   { "message_type": "update_keyterms", "keyterms": ["ElevenLabs", "Scribe"] }
   ```
   Answered with `keyterms_updated` or `keyterms_update_rejected` (does not close the socket). Applies from the next commit onward.

### Server → Client Messages

- `session_started`: sent immediately after connect with `session_id` and active `config`.
- `partial_transcript`: live interim text (`text`, plus draft `words` with `speaker_id` when `diarize=true`, and `turn_probability` on `scribe_v3_live`).
- `eager_end_of_turn` / `turn_resumed`: turn-prediction early signals when `eager_end_of_turn_threshold` is set.
- `committed_transcript`: stable final text for a segment (`text`, plus zero-based `segment_index` when `diarize=true`). Not delayed by diarization.
- `diarized_transcript`: emitted after every `committed_transcript` (in commit order) when `diarize=true`, with matching `segment_index`, `text`, and `words[]`.
- `speakers_merged`: `{ from_speaker_id, to_speaker_id }` — replace all prior occurrences of `from_speaker_id` with `to_speaker_id` in receive order (merges can chain).
- `speaker_names`: `{ speaker_names: { "speaker_0": "Dana Kim" } }` — full map resent whenever names change (`infer_speaker_names=true`).
- `committed_transcript_with_timestamps`, `committed_transcript_entities`, `redacted_transcript`, `edited_transcript`, `keyterms_updated`, `keyterms_update_rejected`, `warning`.
- **Errors** (all include `error` string and close the socket): `error`, `auth_error`, `quota_exceeded`, `transcriber_error`, `input_error`, `invalid_request`, `commit_throttled`, `unaccepted_terms`, `rate_limited`, `queue_overflow`, `resource_exhausted`, `session_time_limit_exceeded`, `chunk_size_exceeded`, `insufficient_audio_activity`.

### Constraints & Gotchas

- `diarize=true` cannot be combined with `filter_background_audio=true` (returns `invalid_request` and closes the socket).
- `infer_speaker_names=true` requires `diarize=true` and cannot be combined with `entity_redaction`.
- Official ElevenLabs SDKs do not yet expose `turn_prediction`, `multilang_mode`, `update_keyterms`, or `keyterm_library`; connect directly over WebSocket to use them.
- On `POST /v1/speech-to-text`, `secondary_language_codes` and `keyterms` must be repeated form fields, not JSON-encoded array strings.
