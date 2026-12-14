# n8n-nodes-lokutor

n8n community node for [Lokutor](https://lokutor.com): text to speech and speech to text on Lokutor's own speech models, in English, Spanish, Catalan, Galician, Basque, Portuguese, French, Italian and German.

[Installation](#installation) | [Operations](#operations) | [Credentials](#credentials) | [Compatibility](#compatibility) | [Resources](#resources)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install `n8n-nodes-lokutor`.

## Operations

### Text to Speech

Turns text into an audio file (WAV 44.1 kHz by default) written to a binary field of the output item.

| Parameter | Description |
| - | - |
| Text | Up to 5,000 characters. |
| Voice | Ten slots: Claire (F1) to Isabella (F5), James (M1) to Noah (M5). Each language has its own native speaker per slot. |
| Language | `en es ca gl eu pt fr it de`. |
| Put Output in Field | Binary field name, default `data`. |
| Clone Voice ID (option) | A `clone_...` voice from your account; replaces Voice. Clones are created and listed in the dashboard, under **Voices**. |
| Output Format (option) | WAV 44.1/16/8 kHz, MP3, Opus (Ogg), raw PCM, μ-law or A-law 8 kHz. |
| Pronunciation Dictionaries (option) | Dictionaries from your account, applied on top of your default one (which always applies). |
| Pronunciations (option) | Term → respelling entries for this request only, in the request's language; they win over every dictionary. |
| Temperature (option) | 0.1–1.0, default 0.3: how varied the delivery is. |

### Speech to Text

Transcribes an audio file held in a binary field (for example from a Read Binary File or HTTP Request node).

| Parameter | Description |
| - | - |
| Input Binary Field | Binary field with the audio: FLAC, M4A, MP3, MP4, OGG, WAV or WebM, up to 25 MB and one hour. |
| Language (option) | Detected when empty. |
| Identify Speakers (option) | Labels who said each word. It runs on a CPU service, so it is not real time (about ten minutes for an hour of audio). |
| Number of Speakers (option) | 1-32, if known. |
| Include Word Timestamps (option) | Adds `words` with start and end seconds. |

| Custom Vocabulary (option) | Names, brands and terms, comma-separated (up to 100 of 40 characters), written your way when what is heard is close. |
| Dictionaries (option) | Dictionaries whose custom words apply. |

Output: `text`, `language`, `durationSeconds`, and with the options `words` and `speakers`.

With Custom Vocabulary or Dictionaries the node calls `POST /stt/transcribe`, which takes WAV up to 10 MB and returns no word timestamps or speaker labels, so those options cannot be combined. Your default dictionary's words are added there. Without them it calls `POST /v1/speech-to-text`, where no vocabulary applies.

## Credentials

Create an API key in the [Lokutor dashboard](https://app.lokutor.com) and paste it into a **Lokutor API** credential. The credential test calls a free, authenticated endpoint that any valid key may use, so a wrong key fails at once and a key narrowed to `tts` and `stt` passes. Listing dictionaries in the pickers needs the `dictionaries` permission; without it, type the IDs. Usage is paid from the prepaid balance of your account, see [pricing](https://docs.lokutor.com/pricing).

## Compatibility

Built with `@n8n/node-cli` and tested against the n8n community node linter. The package has no runtime dependencies.

## Resources

- [Lokutor documentation](https://docs.lokutor.com)
- [Speech to text reference](https://docs.lokutor.com/api-reference/speech-to-text)
- [Pronunciation dictionaries](https://docs.lokutor.com/api-reference/pronunciation)
- [Custom vocabulary](https://docs.lokutor.com/guides/custom-vocabulary)
- [Voices, languages and models](https://docs.lokutor.com/voices-languages-models)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)

## Development

```bash
npm install
npm test        # offline, mocked HTTP
npm run lint
npm run build
```

Releases are published from GitHub Actions with npm provenance when a version tag is pushed (`.github/workflows/publish.yml`).

## License

[MIT](LICENSE.md)
