# AkiWisp Siri Bridge

Local Apple Intelligence (Foundation Models) HTTP bridge. AkiWisp discovers it via Bonjour (`_akiwisp-bridge._tcp`) or `AKI_WISP_BRIDGE_URL`.

## Run

```bash
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
cd bridge
swift run -c release akiwisp-bridge
```

Mints a bridge token into Keychain on first launch (printed once). Put the same value in the API `.env`:

```bash
AKI_WISP_BRIDGE_TOKEN=...
# recommended same-machine pin (skips Bonjour):
AKI_WISP_BRIDGE_URL=http://127.0.0.1:8791
```

## Flags / env

| Env | Default | Meaning |
| --- | --- | --- |
| `BRIDGE_PORT` | `8791` | Listen port |
| `BRIDGE_LAN` | off | Bind `0.0.0.0` (LAN). Default is loopback only |
| `BRIDGE_NAME` | hostname | Bonjour instance name |
| `BRIDGE_TOKEN` | Keychain | Override token (skips Keychain) |
| `AKI_WISP_BRIDGE_ALLOW_LAN` | off | API may discover non-loopback Bonjour bridges (cleartext; opt-in) |

## API

- `GET /health` — `{ ok, modelAvailable }` (no token; discovery only)
- `POST /v1/chat/completions` — OpenAI-shaped chat; header `X-AkiWisp-Bridge-Token` required
- Bonjour TXT: `path=/v1`, `proto=1`, `auth=1`

Native Apple Foundation Models tools are registered in the bridge. When the model calls them, the bridge POSTs to the API `POST /api/bridge/tools` (same bridge token) and feeds results back into the session. Set `AKI_WISP_API_URL` (default `http://127.0.0.1:8787`) if the API is not on that host.

## Security

- Chat and tools require the shared token. Keep `BRIDGE_LAN` off unless you need another machine on the LAN (HTTP, no TLS).
- Pin `AKI_WISP_BRIDGE_URL` for same-machine use. Non-loopback Bonjour discovery is off unless `AKI_WISP_BRIDGE_ALLOW_LAN=1`.
- Health probes never send the token (mDNS advertisers are untrusted).
