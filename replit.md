# Medical Learning Platform

## Overview

A full-stack AI-powered medical learning platform for university students. Students can read medical books (PDF/DOCX/TXT), highlight text, and use AI to explain concepts in Uzbek, generate MCQ tests, create bullet-point notes, and summarize content. Admins can upload and manage books.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **Frontend**: React + Vite + Tailwind CSS + Shadcn UI + Framer Motion
- **Backend**: Express 5 + Node.js
- **Database**: PostgreSQL + Drizzle ORM
- **AI**: Google Gemini API (`gemini-2.0-flash`)
- **Auth**: JWT (jsonwebtoken + bcryptjs)
- **File Upload**: Multer
- **PDF Viewer**: react-pdf
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         # Express API server
│   └── medical-learning/   # React frontend
├── lib/
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/
│   └── src/seed.ts         # Database seeding script
```

## Environment Variables Required

- `DATABASE_URL` — PostgreSQL connection string (Supabase or Render DB)
- `SESSION_SECRET` — JWT signing secret
- `GEMINI_API_KEY` — Google Gemini API key (must be added manually)
- `ADMIN_EMAIL` — Email for the bootstrap admin account
- `ADMIN_PASSWORD` — Password for the bootstrap admin account
- `PORT` — Server port (auto-assigned)
- `R2_ACCOUNT_ID` — Cloudflare account ID (for file storage)
- `R2_ACCESS_KEY_ID` — Cloudflare R2 API access key
- `R2_SECRET_ACCESS_KEY` — Cloudflare R2 API secret key
- `R2_BUCKET_NAME` — Cloudflare R2 bucket name

**File storage priority**: R2 (Cloudflare) → GCS (Replit) → local disk

## Database Schema

- `users` — Students and admins (role: student|admin)
- `books` — Uploaded medical books (PDF/DOCX/TXT)
- `highlights` — Text highlights by users within books
- `notes` — Saved AI-generated notes
- `ai_history` — History of AI interactions per user

## Default Accounts

The admin account is bootstrapped automatically on first boot using the `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables. Set these in Replit secrets (or Render's dashboard) before the first run. There is no hardcoded default — the server logs a warning and skips creation if the variables are missing.

## API Endpoints

### Auth
- `POST /api/auth/register` — Register student
- `POST /api/auth/login` — Login
- `POST /api/auth/logout` — Logout
- `GET /api/auth/me` — Get current user

### Books
- `GET /api/books` — List books (with category/search filters)
- `GET /api/books/:id` — Get book details
- `POST /api/books/upload` — Upload book (admin only)
- `DELETE /api/books/:id` — Delete book (admin only)
- `POST /api/books/:id/process` — Trigger document processing (admin only)
- `GET /api/categories` — Get book categories

### Highlights
- `GET /api/highlights` — Get user's highlights
- `POST /api/highlights` — Create highlight
- `DELETE /api/highlights/:id` — Delete highlight

### Notes
- `GET /api/notes` — Get user's notes
- `POST /api/notes` — Save note
- `DELETE /api/notes/:id` — Delete note

### AI
- `POST /api/ai/explain` — Explain text in Uzbek with examples
- `POST /api/ai/test` — Generate MCQ test questions
- `POST /api/ai/notes` — Convert to bullet-point notes
- `POST /api/ai/summary` — Summarize in 3-5 sentences
- `GET /api/ai/history` — Get AI interaction history

## Pages

- `/login` — Authentication (login + register)
- `/` — Book library (filtered by category)
- `/books/:id` — Book reader with PDF viewer + AI panel
- `/notes` — Saved notes
- `/highlights` — All highlights
- `/history` — AI interaction history
- `/admin` — Admin panel (upload books, manage library)

## Running

```bash
# API server dev
pnpm --filter @workspace/api-server run dev

# Frontend dev
pnpm --filter @workspace/medical-learning run dev

# Seed database
pnpm --filter @workspace/scripts run seed

# Run codegen after OpenAPI spec changes
pnpm --filter @workspace/api-spec run codegen

# Push database schema
pnpm --filter @workspace/db run push
```

## Deploying to Render.com

The repo contains a `render.yaml` blueprint that provisions everything automatically:
- A managed **PostgreSQL** database (`medical-learning-db`) — or use Supabase `DATABASE_URL`
- A single **web service** that builds the frontend, builds the API, runs migrations, seeds the admin user, and starts the server
- **File storage**: Cloudflare R2 (no disk needed — files go to R2 bucket)

### Steps

1. Push the latest code to GitHub (`shoxjaxonmirzakamolov24-bot/kutubxona`).
2. Go to [render.com](https://render.com) and sign in.
3. Click **New → Blueprint**.
4. Connect your GitHub account and select the `kutubxona` repository.
5. Render reads `render.yaml` and shows you the services it will create. Click **Apply**.
6. Wait for the initial build to finish (~5–10 minutes).
7. Once deployed, open the service → **Environment** tab and add these secrets manually:
   - `GEMINI_API_KEY` — your Google Gemini API key
   - `ADMIN_EMAIL` — the email address for the first admin account
   - `ADMIN_PASSWORD` — a strong password for the first admin account
   - `R2_ACCOUNT_ID` — Cloudflare account ID
   - `R2_ACCESS_KEY_ID` — Cloudflare R2 access key
   - `R2_SECRET_ACCESS_KEY` — Cloudflare R2 secret key
   - `R2_BUCKET_NAME` — Cloudflare R2 bucket name (e.g. `kuaf-books`)
   - `DATABASE_URL` — Supabase connection string (optional, overrides Render DB)
8. Trigger a redeploy so the new variables take effect.

### What `render.yaml` wires up automatically

| Variable | How it's set |
|---|---|
| `DATABASE_URL` | Linked from the Render PostgreSQL database |
| `SESSION_SECRET` | Auto-generated by Render |
| `NODE_ENV` | Set to `production` |
| `GEMINI_API_KEY` | **Must be added manually** |
| `ADMIN_EMAIL` | **Must be added manually** |
| `ADMIN_PASSWORD` | **Must be added manually** |
| `R2_ACCOUNT_ID` | **Must be added manually** |
| `R2_ACCESS_KEY_ID` | **Must be added manually** |
| `R2_SECRET_ACCESS_KEY` | **Must be added manually** |
| `R2_BUCKET_NAME` | **Must be added manually** |

### UptimeRobot monitoring
Add a monitor for `https://[render-url]/api/healthz` every 5 minutes to keep the free plan service alive (server self-pings every 14 minutes via `RENDER_EXTERNAL_URL`).
