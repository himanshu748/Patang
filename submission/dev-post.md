---
title: Patang: I built a kite you fly with your breath (Presage SmartSpectra)
tags: devchallenge, presagechallenge, gamedev, electron
---

*This is a submission for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09).*

## What I Built

Patang (Hindi for kite) is a desktop breathing rhythm game. You sit in front of your webcam, and the rise and fall of your chest flies a paper kite over a dusk skyline. Breathe in and the kite climbs. Breathe out and it glides down. A glowing string paces you at 4 seconds in, 6 seconds out, and lanterns along the string reward you for staying with it. Smile and you get a "Kai Po Che!" bonus, the cheer you hear on rooftops when a kite fight is won during Makar Sankranti.

No controller, no keyboard. Your breath is the only input.

**Prize categories:** Best Game or Interactive Experience, Best Accessibility or Wellbeing Use.

## Demo

<!-- YouTube or Loom link here -->

![Gameplay](GAMEPLAY_IMAGE_URL)

Repo: REPO_URL

## How I Used Presage SmartSpectra

Patang uses the Node/Electron SDK (`@smartspectra/node-sdk`) with the renderer entry point, so the SDK owns the camera stream and I just listen for metrics.

| Live signal | Use in the game |
| --- | --- |
| `breathing.upperTrace` (chest trace) | Moves the kite every frame |
| `breathing.rate` | HUD and end-of-round summary |
| `cardio.pulseRate` | HUD |
| `face.expression` happy score | Smile bonus |
| `validationStatus` codes | On-screen coaching ("Lean back a little so your shoulders show") |

The interesting part was turning a batched trace into smooth game input:

1. **Buffer and play back slightly late.** Trace points arrive in packets with absolute timestamps. Patang keeps about 24 seconds of history and reads it about 1.5 seconds behind real time, adapting that delay to how far behind the newest packet is. The kite never stutters, and a "now" bead on the string shows where your breath is this instant, so the delay reads like a kite trailing on its string instead of lag.
2. **Normalize per player.** The trace has no fixed scale, so Patang maps the 5th to 95th percentile of the recent window to the flying band. Short gaps hold the last height instead of dropping the kite.
3. **Learn direction from two practice breaths.** Depending on camera angle and posture, an inhale can move the raw trace either way. During calibration you breathe with the guide for 20 seconds, Patang correlates the trace with the guide and flips it if needed.

```js
const sdk = new SmartSpectraSDK({
  apiKey,
  requestedMetrics: [...breathingMetrics, ...cardioMetrics, MetricType.EXPRESSIONS],
  enableTelemetry: false, // opt-in only
});
sdk.on('metrics', (buf) => onPacket(readMetrics(decodeMetrics(buf))));
await sdk.start();
```

The signal engine is pure JavaScript with unit tests (`npm test`), and `npm run demo` runs the whole game on a synthetic breathing wave, clearly badged, for anyone without a camera.

## Consent and Data Handling

- **Consent:** the camera starts only after you tick "I agree to turn on my camera for this round" and press Start. It stops when the round ends, on Esc, or when the window closes.
- **Storage:** no video is recorded, saved or uploaded. Breathing, pulse and expression values live in memory for the current round only.
- **Sharing:** Patang has no server and no analytics. Nothing is sent anywhere by Patang.
- **Retention and deletion:** round data is gone when the round ends or the app closes. An API key is stored only if you tick "Remember on this computer", encrypted with the OS keychain via Electron `safeStorage`; clearing the app data deletes it.
- **SDK telemetry:** off by default (`enableTelemetry: false`). An optional checkbox turns it on. Per Presage's telemetry docs it contains session summaries and readiness reports, not raw frames or measured vitals. The SDK still contacts Presage to validate the API key.
- **Optional AI services:** none used.
- **Not medical:** Patang is a game. It makes no diagnosis or treatment claims.

## What's next

A two-player "pech" mode where two people breathe their kites into a friendly kite fight, and a classroom mode that paces a whole room through a one-minute calm break before an exam.
