# MacroBoy

MacroBoy is a desktop macro editor and ESP32 firmware pair for emulating a Nintendo Switch controller and automating input.

It has two main parts:

- `desktop/`: Electron + React app for editing, running, importing, and exporting macros
- `src/`: ESP-IDF firmware for an `esp32doit-devkit-v1` board that speaks the serial control protocol and presents itself as a Switch controller

## What It Does

- Build macros from `tap`, `press`, `release`, `wait`, `stick`, `call macro`, and `go to macro` steps
- Send multi-button press/release chords in a single step
- Repeat a single step for a fixed duration
- Run macros directly from the app or trigger individual inputs from the direct-controls panel
- Import/export macros as JSON
- Expose external control via `macroboy://...` URLs

## Hardware

- ESP32 DOIT DevKit V1
- USB cable for flashing and serial control
- Nintendo Switch

## Prerequisites

### Firmware

- PlatformIO Core or PlatformIO IDE
- ESP-IDF toolchain installed through PlatformIO

### Desktop app

- Node.js 22+ recommended
- npm

## Repository Layout

```text
.
├── desktop/        # Electron app
├── src/            # ESP32 firmware
├── platformio.ini  # PlatformIO config
└── sdkconfig.*     # ESP-IDF defaults
```

## Firmware Setup

Install PlatformIO if needed:

```bash
pipx install platformio
```

Build the firmware:

```bash
pio run -e esp32doit-devkit-v1
```

Flash the board:

```bash
pio run -e esp32doit-devkit-v1 -t upload
```

Open the serial monitor:

```bash
pio device monitor -b 115200
```

The firmware uses the `esp32doit-devkit-v1` environment defined in `platformio.ini`.

## Desktop Setup

Install dependencies:

```bash
cd desktop
npm install
```

Start the desktop app in development:

```bash
npm run dev
```

Useful checks:

```bash
npm run typecheck
npm run lint
npm run format
```

Build a distributable app:

```bash
npm run build:mac
npm run build:win
npm run build:linux
```

## First Run

1. Flash the ESP32 firmware.
2. Start the desktop app.
3. Connect the ESP32 over USB.
4. In the app, pick the serial port and click `Connect`.
5. On the Switch, open the controller pairing screen.

When the board reports a live Switch connection, the app waits briefly and then runs the built-in pair sequence automatically.

## Macro Model

The editor supports:

- `Tap`: single button tap
- `Press`: hold one or more buttons
- `Release`: release one or more buttons
- `Wait`: delay in milliseconds
- `Stick`: set left or right stick position
- `Call macro`: run another macro and return
- `Go to macro`: transfer execution into another macro

Notes:

- `Press` and `Release` support multi-button chords
- Repeatable steps can be looped for a fixed duration
- Macros can be composed from smaller reusable macros

## External Control

The app exposes a custom URL scheme: `macroboy://...`

### URL examples

```text
macroboy://run?macro=<macro-id>
macroboy://toggle?macro=<macro-id>
macroboy://stop
macroboy://tap?key=A
```

The custom protocol is registered in packaged builds of the desktop app.

## Releases

This repo includes a GitHub Actions workflow at [.github/workflows/release-desktop.yml](/Users/kasper/Documents/PlatformIO/Projects/switch-2-controller/.github/workflows/release-desktop.yml) that builds and publishes desktop releases for:

- macOS
- Windows

Release flow:

1. Bump the version in [desktop/package.json](/Users/kasper/Documents/PlatformIO/Projects/switch-2-controller/desktop/package.json).
2. Create and push a matching git tag in the form `v<version>`, for example `v0.1.0`.
3. GitHub Actions creates the GitHub Release, builds both installers, and uploads them to that release.

The workflow fails fast if the pushed tag does not match `desktop/package.json`.

### Release Secrets

GitHub upload uses the built-in `GITHUB_TOKEN`.

For production signing, configure these repository secrets:

- macOS signing and notarization:
  - `CSC_LINK`
  - `CSC_KEY_PASSWORD`
  - `APPLE_ID`
  - `APPLE_APP_SPECIFIC_PASSWORD`
  - `APPLE_TEAM_ID`
- Windows signing:
  - `WIN_CSC_LINK`
  - `WIN_CSC_KEY_PASSWORD`

If signing secrets are missing, the workflow can still publish unsigned installers. For real end-user distribution, signed binaries are strongly recommended.

## Macro Storage

The desktop app stores:

- macros as JSON files under the Electron `userData` directory in `macros/`
- app settings in `settings.json` under the same `userData` directory

Use the in-app `Import` and `Export` actions when you want portable macro files.

## Legal

MacroBoy is an independent project and is not affiliated with, endorsed by, sponsored by, or approved by Nintendo.

Nintendo Switch is a trademark of Nintendo. All other trademarks are the property of their respective owners.

If you are unsure whether your use of this project complies with Nintendo's terms or applicable law in your jurisdiction, obtain your own legal advice.
