# MAI-Transcribe-2.5

Speech-to-text model from Microsoft AI, released in **public preview on 2026-12-03**. It replaces MAI-Transcribe-2 as the newest model in the family; MAI-Transcribe-2 is still available.

Sources (fetched 2026-12-03):
- Microsoft Learn: <https://learn.microsoft.com/en-us/azure/ai-services/speech-service/mai-transcribe?pivots=programming-language-rest>
- Launch blog: <https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/mai-transcribe-2-5-1-on-multilingual-accuracy-and-speed-at-0-10-per-hour-of-audi/4578746>
- Streaming overview: <https://learn.microsoft.com/en-us/azure/ai-services/speech-service/mai-transcribe-2-streaming>
- REST reference: <https://learn.microsoft.com/en-us/rest/api/speechtotext/transcriptions/transcribe>

## Summary

| | MAI-Transcribe-2.5 | MAI-Transcribe-2 |
| --- | --- | --- |
| Languages | 65 | 60 |
| Keyword biasing (`phraseList`) | up to 10,000 words | up to 200 keywords |
| Speed | ~2x faster and ~2x lower latency than v2; 1 hour of audio in under 6 s | — |
| Diarization | 66% lower word diarization error rate in complex meetings than v2 | — |
| Price | $0.10 per audio hour (third-party sources say this is a promotional price until 2026-12-31) | — |

The model is available through Azure Speech in Microsoft Foundry, through OpenRouter and through Vercel AI Gateway (`microsoft/mai-transcribe-2.5`).

### Benchmarks (from the launch blog; Microsoft's own claims)
- FLEURS: #1, with 4.5% average WER over 64 languages (Serbian excluded). Ahead of ElevenLabs Scribe v3, Gemini-3.5-Transcribe, GPT-Transcribe and Whisper v3 Large.
- DavidAI multilingual leaderboard (unscripted conversations, 21 languages): #1. DavidAI diarization leaderboard: #3.
- cpWER: #1 on Chinese meetings, #2 on English meetings (behind NVIDIA Nemotron).
- WildASR (noise, accents, demographics): lowest error rate of the models tested.
- Speed (Artificial Analysis): ~4x faster than Gemini-3.5-Transcribe, 7.6x faster than Scribe v3 and ~9x faster than GPT-Transcribe.

## Use it through the Azure Fast Transcription API (REST)

This is the API `index.html` already calls. **To switch from v2, change `enhancedMode.model` from `"MAI-Transcribe-2"` to `"MAI-Transcribe-2.5"`.** No other change is needed.

- Endpoint: `POST https://<resource>.cognitiveservices.azure.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15`
- Auth header: `Ocp-Apim-Subscription-Key: <key>`
- Body: `multipart/form-data` with two parts:
  - `audio`: the audio file (WAV, MP3, FLAC or Ogg-Opus). See the REST reference for the maximum size and duration.
  - `definition`: JSON with the options below.

```bash
curl --location 'https://YourResourceName.cognitiveservices.azure.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15' \
--header 'Content-Type: multipart/form-data' \
--header 'Ocp-Apim-Subscription-Key: <YourSpeechResourceKey>' \
--form 'audio=@"YourAudioFile.wav"' \
--form 'definition={
  "enhancedMode": {
    "enabled": true,
    "model": "MAI-Transcribe-2.5"
  }
}'
```

### Parameters (in `definition`)

| Feature | Parameter | Values | Default | Notes |
| --- | --- | --- | --- | --- |
| Enhanced mode (required) | `enhancedMode.enabled` | `true` / `false` | `false` | Must be `true` to use MAI-Transcribe. |
| Model (required) | `enhancedMode.model` | `"MAI-Transcribe-2.5"` / `"MAI-Transcribe-2"` | none | |
| Transcription style | `enhancedMode.modelOptions.transcribeStyle` | `"verbatim"` / `"clean"` | `"verbatim"` | `verbatim` keeps fillers, false starts and self-corrections. `clean` removes fillers and formats common speech patterns for readability. |
| Timestamps | `enhancedMode.modelOptions.timestamps` | `"word"` / `"segment"` / `"none"` | `"none"` | `word` returns `offsetMilliseconds` and `durationMilliseconds` for every word. `segment` splits the output by language, and also by speaker when diarization is on. |
| Speaker diarization | `diarization.enabled` | `true` / `false` | `false` | Returns segments labelled with `speaker`, `offsetMilliseconds` and `durationMilliseconds`. Supports shorter recordings than plain transcription (see Known issues). |
| Keyword biasing | `phraseList.phrases` | string[] | `[]` | Up to 10,000 words on 2.5. The phrases are hints, not forced output. Use them for jargon, product names and proper nouns. |
| Language | `locales` | `["<code>"]` (one language only) | auto-detect | A very strong hint. Set it only when you are sure of the language and auto-detection is failing. |
| Code switching | automatic | — | — | Handles mixed-language speech such as Hinglish and Spanglish. |
| Noise robustness | inherent | — | — | Handles background noise, overlapping speech and poor microphones. |

Example with every option set:

```json
{
  "locales": ["en"],
  "enhancedMode": {
    "enabled": true,
    "model": "MAI-Transcribe-2.5",
    "modelOptions": {
      "transcribeStyle": "clean",
      "timestamps": "word"
    }
  },
  "diarization": { "enabled": true },
  "phraseList": { "phrases": ["phrase 1", "phrase 2"] }
}
```

The SDKs (Python, C#, JS, Java) don't yet have dedicated docs. Use the Fast Transcription `enhancedMode` quickstart and set the model name. The full parameter guide is only on the REST tab.

## Regions (Fast Transcription)

MAI-Transcribe-2.5 and MAI-Transcribe-2 are both available in:
`centralindia`, `centralus`, `eastus`, `northeurope`, `southeastasia`, `swedencentral`, `westeurope`, `westus`, `westus2`.

## Quotas (Standard S0)

| Quota | Default |
| --- | --- |
| Requests per minute | 600 |
| Audio hours per day | 100 |

To raise these limits, use the Foundry Tools quota increase form at <https://aka.ms/foundry-tools-quota-increase> and choose "Maximum requests per minute for fast transcription". Include "MAI-Transcribe: maximum requests per minute and hours per day" in the justification.

## Known issues (preview)

- Requests with diarization on fail for recordings of about 15 minutes or longer. They return HTTP 408 (Timeout), 500 or 503.

## Languages

All of MAI-Transcribe-2's 60 languages, plus 5 new ones on 2.5 (marked **new**):

`af` Afrikaans, `ar` Arabic, `as` Assamese, `az` Azerbaijani, `bg` Bulgarian, `bn` Bengali, `bs` Bosnian, `ca` Catalan, `cs` Czech, `cy` Welsh **new**, `da` Danish, `de` German, `el` Greek, `en` English, `es` Spanish, `et` Estonian, `fa` Persian, `fi` Finnish, `fil` Filipino, `fr` French, `gl` Galician, `gu` Gujarati, `he` Hebrew, `hi` Hindi, `hr` Croatian **new**, `hu` Hungarian, `hy` Armenian, `id` Indonesian, `is` Icelandic, `it` Italian, `ja` Japanese, `jv` Javanese **new**, `kk` Kazakh, `kn` Kannada, `ko` Korean, `lt` Lithuanian, `lv` Latvian, `mk` Macedonian, `ml` Malayalam, `mr` Marathi, `ms` Malay, `my` Burmese **new**, `nb` Norwegian Bokmål, `ne` Nepali, `nl` Dutch, `or` Odia, `pa` Punjabi (Gurmukhi), `pl` Polish, `pt` Portuguese, `ro` Romanian, `ru` Russian, `sk` Slovak, `sl` Slovenian, `sr` Serbian **new**, `sv` Swedish, `sw` Swahili, `ta` Tamil, `te` Telugu, `th` Thai, `tr` Turkish, `uk` Ukrainian, `ur` Urdu, `vi` Vietnamese, `yue` Cantonese, `zh` Chinese (Simplified).
## Other ways to use it

- **Voice Live API**: set `model` in the `input_audio_transcription` session config. See <https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-how-to-customize>.
- **Streaming / real-time**: this is a separate model, `MAI-Transcribe-2-Streaming`, which works over the OpenAI Realtime-compatible WebSocket API or the Azure Speech SDK. It is served from `swedencentral`, `centralus`, `eastus2` and `southeastasia`. Its docs share the 2.5 language table, but **no 2.5 streaming model has been announced**.
