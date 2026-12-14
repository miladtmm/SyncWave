# SyncWave

SyncWave is a Persian-first synchronized group music player for Windows and Android on one local Wi-Fi network or phone hotspot.

## How this version works

- The Windows application hosts the room over the local network.
- Android phones and other clients connect to the Windows host using its LAN address and the room code.
- **No audio file is uploaded, downloaded, or stored by SyncWave.**
- Each participant chooses the same audio file from their own device.
- Each device calculates a SHA-256 fingerprint and decodes the audio locally. A built-in JavaScript SHA-256 fallback supports Android WebViews that do not expose Web Crypto on a local HTTP address.
- The server enables playback only after every connected device has selected byte-identical audio and finished preparing it.
- Playback is scheduled against an estimated shared server clock using the Web Audio API.

The Windows device is the room host in this version. Android is a client/controller and does not host a room.

## Install and connect

1. Install and open SyncWave on the Windows laptop.
2. Connect the laptop and all phones to the same Wi-Fi network or phone hotspot.
3. The Windows application displays its LAN address and an eight-character room code.
4. On each phone, enter the Windows address including its port, then enter the room code and connect.
5. On **every device**, choose the exact same audio file from that device's storage.
6. Wait until the app reports that all devices are ready, then press synchronized play on any connected device.

The files must be byte-for-byte identical. Downloading the same song in a different format, bitrate, or version will produce a different fingerprint and playback will remain disabled.

## Important limits

- Network discovery is manual: enter the host's LAN IP and port.
- The room code protects the local API and WebSocket actions, but traffic is plain HTTP on the LAN. Use a trusted Wi-Fi network.
- Audio is decoded into memory on each device, so available device memory and audio codec support matter.
- Different audio hardware, Bluetooth buffers, operating-system mixers, background suspension, and network delay can still create audible differences. Exact zero-latency synchronization is not physically guaranteed.
- The APK is debug-signed by CI, not a Play Store release.
- CI checks project syntax and server coordination rules. Acoustic synchronization still needs testing on multiple physical devices.

This is an engineering release candidate, not a claim of laboratory-verified acoustic synchronization.
