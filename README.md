# Patang: fly a kite with your breath

Patang (Hindi for kite) is a breathing rhythm game for the desktop. Your webcam reads the rise and fall of your chest with the [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra), and your kite climbs when you breathe in and glides down when you breathe out. Follow the glowing string at a slow 4 seconds in, 6 seconds out, catch lanterns along the way and smile for a "Kai Po Che!" bonus.

![Gameplay](docs/gameplay.png)

## How it uses SmartSpectra

| Live signal | What it does in the game |
| --- | --- |
| Chest breathing trace (`breathing.upperTrace`) | Moves the kite up and down in real time |
| Breathing rate (`breathing.rate`) | Shown on the HUD and in the round summary |
| Pulse rate (`cardio.pulseRate`) | Shown on the HUD |
| Expressions (`face.expression`, happy score) | A real smile triggers the "Kai Po Che!" bonus |
| Validation status | Friendly hints like "Lean back a little so your shoulders show" |

The trace arrives in batches, so Patang buffers it and plays it back about 1.5 seconds behind real time. That keeps the kite smooth. A glowing "now" bead shows where your breath is this instant, and the kite trails it like a kite on a string. Two practice breaths at the start line the trace up with the guide, so the game learns which direction is "in" for your camera and posture.

## Run it

Requirements: Node 20+, a webcam, and a free SmartSpectra API key from [physiology.presagetech.com](https://physiology.presagetech.com/auth/register). Supported by the SDK: Windows x64, macOS Apple Silicon, Linux x64 or ARM64 (glibc 2.35+).

```bash
npm install
npm start            # paste your key on the start screen, or:
PRESAGE_API_KEY=your_key npm start
```

No camera handy? `npm run demo` drives the game with a synthetic breathing wave. A "Demo signal" badge is shown the whole time so it is never confused with a real reading.

```bash
npm test             # signal engine, scoring and metrics parsing tests
```

## Consent and data handling

- **Consent:** the camera starts only after you tick "I agree to turn on my camera for this round" and press Start. It stops when the round ends, when you press Esc or when you close the window.
- **Storage:** Patang never records, saves or uploads video. Breathing, pulse and expression numbers live in memory for the current round only.
- **Sharing:** Patang sends nothing to any server of its own. It has no analytics.
- **Retention and deletion:** round data is discarded when the round ends or the app closes. If you choose "Remember on this computer", your API key is stored encrypted with the operating system keychain (Electron `safeStorage`) in the app data folder; clearing the app data deletes it.
- **SDK telemetry:** off by default. Patang passes `enableTelemetry: false` unless you tick the optional diagnostics box. Per [Presage's telemetry docs](https://presagetech.com/docs/smartspectra-sdk/telemetry-and-privacy), telemetry contains session summaries and readiness reports, never raw frames or measured vitals. The SDK still contacts Presage to validate your API key.
- **AI services:** none. Patang does not call any LLM or AI service.
- **Not medical:** Patang is a game. It makes no diagnosis or treatment claims, and the numbers on screen are for fun and focus only.
- **Electron hardening:** context isolation and sandbox on, camera permission granted only to the bundled page, navigation and pop-ups blocked.

## Project layout

```
src/main.js              Electron main: window, SmartSpectra IPC bridge, key store
src/preload.js           SmartSpectra preload + a tiny Patang bridge
src/renderer/app.js      Screens, SDK session, game loop
src/renderer/breath.js   Signal engine: buffering, normalization, guide rhythm, scoring
src/renderer/signals.js  Metrics packet parsing + demo signal
src/renderer/game.js     Canvas scene: dusk sky, rooftops, kite, lanterns
test/                    node:test unit tests
```

## License

MIT for Patang's code. The SmartSpectra SDK is licensed separately by Presage Technologies.
