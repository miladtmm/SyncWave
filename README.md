# SyncWave

Persian-first Progressive Web App prototype for sharing audio files between browser peers and coordinating group playback.

## Important limitations
- PeerJS public signaling is used. Internet access is required for signaling; offline-only Wi-Fi discovery is not implemented.
- File transfer currently uses in-memory chunks. Durable resume, per-chunk acknowledgements, and complete receiver-side integrity verification are not implemented.
- Group playback uses browser timers and wall-clock timestamps. It does not compensate for audio output latency, clock drift, autoplay restrictions, or background-tab throttling. Acoustic synchronization is not verified.
- WebRTC connectivity can fail on restrictive networks/NATs.
- This repository is an engineering prototype, not a production-ready app.

## Deploy
Serve the repository root as a static site over HTTPS. No build command is required; publish directory is `.`.
