# AkiWisp

Groq chat UI (Vite + React) with a Bun API, Postgres, and web tools.

## Prerequisites

- [Bun](https://bun.sh) 1.4+
- Docker (Postgres + SearXNG)

## Setup

```bash
bun install
cp .env.example .env   # set BETTER_AUTH_SECRET, AKI_WISP_SECRETS_KEY, BETTER_AUTH_URL
bun run setup          # docker up + migrate + seed
bun run dev            # API (:8787) + Vite
```

Open the Vite URL (usually http://localhost:5173). **Sign in** with a magic link or passkey, then open **Connections** → **Add provider**. Groq is an OpenAI-compatible preset; you can also add custom `/v1` hosts, Anthropic, or the Apple on-device bridge (download/build from Connections). Keys are encrypted per account in Postgres.

### Accounts

- Passkeys + email magic links (Better Auth). New accounts can register with username + email + passkey, or magic link then add a passkey in Connections.
- Magic links use **EmailJS** from the API. Template must email **the signing-in address** (`To` = `{{to_email}}`) and can use `{{name}}` plus `{{magic_link}}` (plain `{{name}}`, not Handlebars `{{#name}}`). Username is required on login and becomes `{{name}}` (returning users still fall back to the stored name if needed). Without EmailJS env vars, the link is printed in the API log (dev only).
- Migration `0006_auth_accounts` **wipes** the old synthetic `local` user and data. Re-run wipe: `bun run db:wipe-local`.

### LAN

Set `HOST=0.0.0.0` and `AKI_WISP_API_TOKEN`, put the Vite URL in `BETTER_AUTH_URL` / `PASSKEY_RP_ID` / trusted origins, then enter the access code under Connections on the phone.

## Scripts

| Script | Purpose |
|--------|---------|
| `bun run dev` | API watch + Vite |
| `bun run build` | Production client build |
| `bun run db:up` / `db:migrate` / `db:seed` | Database |
| `bun run db:wipe-local` | Delete leftover `local` user rows |
| `bun run setup` | `db:up` + migrate + seed |

## Stack

- Client: React 19, Vite 8, Tailwind 4
- API: Bun + Hono (Better Auth, tools, provider proxy, persistence)
- DB: Postgres 16 + Drizzle
- Search: SearXNG (DuckDuckGo fallback), Playwright for hard pages
