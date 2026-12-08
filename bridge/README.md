# AkiWisp Bridge

Local Apple Intelligence (Foundation Models) HTTP helper for AkiWisp. The web app finds it on localhost (`127.0.0.1:8791`) or via Bonjour (`_akiwisp-bridge._tcp`).

Chat stays on this Mac - the bridge does not send prompts to the cloud.

## What it does

- Serves OpenAI-shaped `POST /v1/chat/completions` with a shared token
- Advertises on Bonjour; `GET /health` reports `version` + model availability (no token)
- Mints a token into Keychain on first launch (shown in an alert when opened as an `.app`)
- Lives in the menu bar (status, copy token, quit)
- Calls back to the API `POST /api/bridge/tools` when the on-device model uses tools

## Setup

**Users:** download **AkiWisp Bridge** from Connections, unzip, open the app, check the menu-bar icon. If the model is available, **Copy bridge token** and paste it under Connections → Apple on-device → Pair bridge. The token is stored encrypted for your account - not in server `.env`.

If macOS blocks the app, right-click → Open.

**Maintainers:** bump [`VERSION`](VERSION), then:

```bash
bun run bridge:package   # from repo root → bridge/dist/
```

Dev without packaging:

```bash
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
bun run bridge:build
bun run bridge
```

Needs macOS 26+ and Xcode to build. After bridge code changes, re-run `bridge:package` so the Connections download stays current.

## Stack

- Swift 6 / Apple Foundation Models
- Network framework HTTP + Bonjour
- Packaged as `AkiWisp Bridge.app` (menu bar / `LSUIElement`) via `scripts/package-bridge.mjs`

## Flags / env

| Env | Default | Meaning |
| --- | --- | --- |
| `BRIDGE_PORT` | `8791` | Listen port |
| `BRIDGE_LAN` | off | Bind `0.0.0.0` (LAN). Default is loopback only |
| `BRIDGE_NAME` | hostname | Bonjour instance name |
| `BRIDGE_TOKEN` | Keychain | Override token on the bridge process (skips Keychain) |
| `AKI_WISP_API_URL` | `http://127.0.0.1:8787` | Tool proxy base (bridge process only) |

## Layout

```text
VERSION                 single version source (also in health + Info.plist)
Package.swift
Sources/AkiWispBridge/  server, chat engine, tools, Keychain token, menu bar
dist/                   packaged .app + zip + version.json (gitignored)
```

## Security

- Chat and tools require the shared token (paired per AkiWisp account in Connections). Keep `BRIDGE_LAN` off unless you need another machine on the LAN (HTTP, no TLS).
- The API only discovers loopback bridges (localhost / Bonjour on 127.0.0.1).
- Health probes never send the token (mDNS advertisers are untrusted).

## License

All rights reserved.
