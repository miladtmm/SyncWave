# SyncWave

SyncWave is a Persian-first local-network group music player for Windows and Android.

## Current architecture

- The Windows application starts an HTTP/WebSocket server on the local network.
- Android and other Windows clients connect to that host using its LAN address and the room code.
- Every connected participant can upload an audio file.
- The host stores the file and distributes it to connected clients.
- Each client checks the downloaded file with SHA-256 and decodes it before declaring itself ready.
- The server refuses synchronized playback until every connected client has acknowledged the selected track.
- Playback is scheduled against a server clock estimate using Web Audio API scheduling.

The Windows device is the room host in this first native build. An Android phone or another Windows client can control playback and upload tracks. Put all devices on the same Wi-Fi network or connect the Windows laptop to a phone hotspot.

## Build outputs

GitHub Actions builds a Windows NSIS installer and an Android debug-signed APK. Find the latest builds under the repository Actions tab, in the artifacts of the latest successful Build SyncWave installers run.

## Local development

Requirements: Node.js 26 and npm.

- npm install
- npm test
- npm start

Android project generation and build:

- npx cap add android
- npx cap sync android
- cd android
- ./gradlew assembleDebug

## Connecting devices

1. Install and open SyncWave on a Windows laptop.
2. Keep the laptop and phones on the same Wi-Fi or hotspot.
3. The Windows application shows its local IP address and an eight-character room code.
4. In the Android application, enter the displayed address (including port 47821) and room code.
5. Every device should connect and finish downloading the selected track before synchronized playback is enabled.

## Important limits

- The Windows application hosts the room. Android is a client/controller in this first version; Android-host mode is not included yet.
- Network discovery is manual: enter the host's LAN IP and room code. Automatic QR scanning/mDNS discovery is not included yet.
- The room code protects API and WebSocket actions but traffic is plain HTTP on the local network. Use a trusted Wi-Fi network.
- Files up to 200 MB are supported. They are stored in the Windows user's application data folder.
- Clock offset is estimated with repeated round-trip samples and playback is scheduled through Web Audio. Different audio hardware, Bluetooth buffers, operating-system mixers, background suspension, and network delay can still create audible differences. Exact zero-latency synchronization is not physically guaranteed.
- The APK is debug-signed by CI, not a Play Store release. A production release requires a private signing key and additional device testing.
- CI builds prove that the project compiles and its server test passes; real acoustic synchronization still needs testing on multiple physical devices.

This is an engineering release candidate, not a claim of laboratory-verified acoustic synchronization.
