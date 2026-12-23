# dYna AI

AI chat with agents: web search, PDF, Excel and Markdown files, email after approval, and questions to your own database.

- `frontend/` - Next.js app
- `ts-service/` - TypeScript backend (Fastify, OpenAI Agents SDK)
- `supabase/migrations/` - database schema

## Run on a computer (Node 24)

1. Copy `.env.example` to `.env` in `ts-service` and to `.env.local` in `frontend`, and fill in the values.
2. `cd ts-service && npm ci && npm run dev` (port 4000)
3. `cd frontend && npm ci && npm run dev` (port 3000)

## Vercel

Two projects from this repository, with the root directories `ts-service` and `frontend`. Set the variables of the `.env.example` files in each project. `CORS_ORIGINS` of the backend is the address of the frontend, `NEXT_PUBLIC_TS_API_URL` of the frontend is the address of the backend.

Keys belong in the environment variables only, never in this repository.
