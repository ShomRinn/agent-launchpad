# Agent Launchpad

A marketplace for AI characters that runs as a Telegram Mini App. Creators design a character (personality, system prompt, voice, look) and launch it as their own Telegram bot. Users find characters in the catalog and chat with them in Telegram, by text, voice and generated photos. Usage is paid with Telegram Stars, and creators earn a share.

## What's inside

- **Catalog and creator studio.** A Next.js Mini App for browsing characters, creating them step by step, and managing your bots.
- **Bot runtime.** One backend serves the platform bot and every creator's bot. Creators' bot tokens are stored encrypted (AES-256-GCM, versioned so the key can be rotated).
- **LLM layer with fallbacks.** Chat goes through a provider chain: OpenRouter, a self-hosted OpenAI-compatible endpoint, OpenAI, Anthropic. If a provider fails, the next one is tried, and if all of them fail the user gets a clear fallback message instead of an error. Replies are streamed, and conversation history is trimmed to a fixed window to keep tokens and latency under control.
- **Voice and images.** Voice replies via ElevenLabs. Character photos via Replicate, with an identity-preserving model so a character keeps the same face across photos.
- **Payments.** Telegram Stars with an energy balance per action (chat, voice, image). Costs are calibrated to real API prices, and payment webhooks and invoices are verified server-side.
- **Admin tools.** A review queue for new characters, analytics, and moderation.

## Safety and access control

Characters can be marked as age-restricted (18+). Access is enforced on the server, not just in the UI:

- **Age verification.** A user has to answer the age question explicitly before any restricted character is available. There is no self-serve switch that skips it.
- **Content access control.** A restricted character's card stays in the catalog, but its images are withheld from users who haven't verified, both in the API and in the bot. Restricted images in chat are sent as spoilers.
- **Content safety.** Image generation runs with the provider's safety checker on, and any image prompt that refers to minors is blocked outright. Generated photos are not stored on our side.
- **Moderation.** New characters go through an admin review that shows the full character, not just the card.

All of this is covered by integration tests (age-gate API, bot flow, age declaration, admin review).

## Stack

| Part | Technology |
|---|---|
| Mini App | Next.js, React, TypeScript, Tailwind, 8 UI languages |
| API | Node.js, Express, TypeScript (strict), Zod |
| Data | PostgreSQL with Prisma, Redis (cache, rate limiting) |
| AI | OpenRouter / OpenAI-compatible LLMs, ElevenLabs, Replicate |
| Payments | Telegram Stars |
| Infra | Docker, docker-compose, GitHub Actions |

## Quality

- About 50 test files: unit tests on both sides and backend integration tests against real Postgres and Redis
- CI on every push and pull request to `main`: lint, type checks, unit tests, integration tests against Postgres and Redis service containers, a check that migrations match the schema, builds, and a Docker image check
- Docker images for the API and the Mini App, plus a production compose file

## Running locally

```bash
cd backend
cp .env.example .env    # Telegram bot token and at least one LLM key
docker compose up -d    # API, Postgres and Redis; migrations run on start

cd ..
pnpm install
pnpm dev                # Mini App
```

For Telegram to open the Mini App during development, expose it over HTTPS (for example with a Cloudflare tunnel) and set `TELEGRAM_MINI_APP_URL`. More on the API is in [backend/README.md](backend/README.md).

## Project structure

```
app/, components/, hooks/, lib/   Mini App (Next.js)
backend/src/                      API, bot runtime, services
backend/prisma/                   schema, migrations, seed
backend/tests/                    unit and integration tests
```
