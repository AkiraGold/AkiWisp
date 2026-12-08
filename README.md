# AkiWisp

Multi-provider chat you run yourself. Add your own API keys, keep chats and memory in Postgres, and (on a Mac) optionally use Apple's on-device model via a bridge app.

Sign in, add a provider under Settings, pick a model, chat. Tools can search the web, browse pages, and show maps. Keys stay encrypted per account.

![Chat](docs/chat.png)

![Connections](docs/connections.png)

## What it does

- Passkeys + email magic links (Better Auth); sidebar shows your username
- Connections for OpenAI-compatible hosts (Groq, OpenRouter, DeepSeek, Ollama, etc.), Anthropic, and Apple on-device
- Live model discovery with searchable pickers - enable only what you want
- Streaming chat, web tools, cross-chat memory
- Prebuilt **AkiWisp Bridge** `.app` download from Connections (no Xcode for users)

## Stack

- **Client:** React 19, Vite 8, Tailwind 4 (Bun)
- **API:** Bun + Hono (Better Auth, tools, provider proxy, persistence)
- **DB:** Postgres 16 + Drizzle
- **Search:** SearXNG (DuckDuckGo fallback), Playwright for hard pages
- **Bridge:** Swift (Apple Foundation Models), packaged as `AkiWisp Bridge.app`

Provider keys and chat data live on your host. The API proxies models and tools so secrets never hit the browser. The Apple bridge only talks to Foundation Models on the same Mac.

## Setup

Needs:

- [Bun](https://bun.sh) ≥ 1.4
- Docker (Postgres + SearXNG)
- macOS 26+ only if you use the Apple on-device bridge

```bash
git clone https://github.com/AkiraGold/AkiWisp.git
cd AkiWisp

bun install
cp .env.example .env   # BETTER_AUTH_SECRET, AKI_WISP_SECRETS_KEY, BETTER_AUTH_URL
bun run setup          # docker up + migrate + seed
bun run dev            # API :8787 + Vite
```

Open http://localhost:5173, sign in, then Settings (gear) → Add provider.

Magic links use EmailJS (`To` = `{{to_email}}`; `{{name}}` + `{{magic_link}}`). Without EmailJS env vars, the link is printed in the API log (dev only). Migration `0006_auth_accounts` wiped the old synthetic `local` user - re-run wipe with `bun run db:wipe-local` if needed.

For LAN access set `HOST=0.0.0.0` and `AKI_WISP_API_TOKEN`, put the Vite URL in `BETTER_AUTH_URL` / `PASSKEY_RP_ID` / trusted origins, then enter the access code under Settings on the phone.

After bridge code changes on the host Mac, run `bun run bridge:package` so the Connections download stays current. Details: [`bridge/README.md`](bridge/README.md).

## Scripts

```bash
bun run dev
bun run build
bun run setup

bun run db:up
bun run db:migrate
bun run db:seed
bun run db:wipe-local

bun run bridge:package   # .app zip → bridge/dist (Connections download)
bun run bridge:build     # maintainer Swift build
bun run bridge           # maintainer Swift run
```

## Layout

```text
bridge/                 Swift Apple on-device bridge + package script output in dist/
docs/                   screenshots for this README
public/
scripts/                tests + bridge:package
server/                 Hono API, auth, tools, migrations, SearXNG config
src/                    Vite React client
docker-compose.yml
.env.example
package.json
```

## License

All rights reserved.
