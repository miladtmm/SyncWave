# SyncWave

SyncWave is a Persian-first progressive web app prototype for sharing audio files between browsers and coordinating group playback.

## Current status

This repository contains an early web implementation. It is not yet a production-verified synchronized audio product. Peer-to-peer transfer, browser background behavior, reconnect/resume, security hardening, and real-device acoustic synchronization still require engineering and validation.

## Hosting

Serve the repository root over HTTPS. The app uses `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`, `sw.js`, and `icons/`.

## Network model

PeerJS provides signaling. Once connections are established, data transfer is intended to occur over WebRTC data channels. Internet access is currently required for public signaling.
