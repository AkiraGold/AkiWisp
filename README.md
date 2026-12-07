# AkiWisp

Groq chat UI (Vite + React) with a Bun API, Postgres, and web tools.

## Prerequisites

- [Bun](https://bun.sh) 1.4+
- Docker (Postgres + SearXNG)

## Setup

```bash
bun install
cp .env.example .env
bun run setup          # docker up + migrate + seed
bun run dev            # API (:8787) + Vite
```

Open the Vite URL (usually http://localhost:5173). Add your Groq / Anthropic keys in **Keys** (header). They are stored encrypted per user in Postgres (`AKI_WISP_SECRETS_KEY` in `.env`). The Apple Siri bridge stays machine-local.

## Scripts

| Script | Purpose |
|--------|---------|
| `bun run dev` | API watch + Vite |
| `bun run build` | Production client build |
| `bun run db:up` / `db:migrate` / `db:seed` | Database |
| `bun run setup` | `db:up` + migrate + seed |

## Stack

- Client: React 19, Vite 8, Tailwind 4
- API: Bun + Hono (tools, Groq proxy, persistence)
- DB: Postgres 16 + Drizzle
- Search: SearXNG (DuckDuckGo fallback), Playwright for hard pages
