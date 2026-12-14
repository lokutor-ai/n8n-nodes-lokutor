# Changelog

## 0.2.0

- Text to Speech: output formats (MP3, Opus, WAV at 16 or 8 kHz, raw PCM, μ-law and A-law at 8 kHz), pronunciation dictionaries picked from your account, per-request pronunciations, and temperature.
- Speech to Text: custom vocabulary (keyterms) and dictionaries. They use `POST /stt/transcribe` (WAV, up to 10 MB, no word timestamps or speaker labels).
- Speech to Text accepts FLAC, M4A, MP3, MP4, OGG, WAV and WebM up to 25 MB and one hour, and sends the file's own name and type.
- The credential test passes for keys narrowed to some permissions (it called an endpoint that needs the dictionaries permission).
- Text length is counted in characters as the API counts them.

## 0.1.0

- Text to Speech and Speech to Text operations, Lokutor API credential.
