# MCGI WA

Event registration and member records for the Members Church of God
International, Western Australia chapter — a [Next.js](https://nextjs.org)
App Router app on [Supabase](https://supabase.com).

Members register for events (no account needed), get a QR code scanned at
the door, and can sign in for a dashboard with a digital member ID and
profile. Staff run check-in, events, registrations, payments, and roles from
an admin area.

## Tech stack

- **Next.js 16.3** + **React 19.2**, App Router only (`app/`), TypeScript strict
- **Tailwind CSS v4**, configured in `app/globals.css` (no `tailwind.config.*`)
- **shadcn/ui**, `style: "base-nova"` — built on **Base UI**, not Radix
- **Supabase** (`@supabase/ssr`) for auth, database, and row-level security
- **Cloudflare Turnstile** for bot protection (optional locally)

## Getting started

```bash
git clone <repo>
cd mcgi-wa
npm install
cp .env.example .env.local   # then fill in your Supabase project's keys
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Environment variables

Set in `.env.local` locally, and in your host's environment variables for
deployed environments. See `.env.example` for the canonical list.

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Project settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Project settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only — bypasses RLS, never `NEXT_PUBLIC_`-prefixed |
| `NEXT_PUBLIC_SITE_URL` | Production | Canonical origin (e.g. `https://mcgi.au`), no trailing slash. Source of truth for the OAuth/OTP callback, `metadataBase`, and QR payloads. Leave blank locally — falls back to `window.location.origin` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | No | Leave both blank locally to skip verification |
| `IP_HASH_SALT` | Production | Salt for hashing client IPs in `lookup_attempts`; set a long random value |

## Project structure

Route groups under `app/` split the site by who can see it:

- `app/(public)` — home, events, signup, event registration; no auth required
- `app/(auth)` / `app/auth` — login, OAuth/OTP callback, no-member/no-access states
- `app/(member)/dashboard` — signed-in member area: profile, QR member ID
- `app/(admin)/admin` — staff tools: check-in scanning, events, registrations, payments, members, roles

`components/` holds shared UI (organized by area: `site/`, `admin/`, `auth/`,
`member`-facing dashboard components, `ui/` for shadcn primitives).
`lib/` holds server-side helpers — `lib/supabase/` (client/server/admin
Supabase clients), `lib/auth.ts` + `lib/auth-gate.ts`, `lib/security.ts`
(rate limiting), `lib/env.ts` (validated env access).

## Auth

Members sign in with a Google account or a one-time 6-digit code emailed to
them — no passwords, no clickable magic links. Both paths resolve through
Supabase (`@supabase/ssr`, PKCE) and a shared callback route. Membership and
role checks are enforced by row-level security in the database, with an
app-level check in the callback for UX (signs out anyone who isn't an active
member). Event registration itself never requires signing in.

## Commands

```bash
npm run dev       # dev server on http://localhost:3000
npm run build     # production build
npm start         # serve the production build
npm run lint      # eslint (flat config; no `next lint`)
npx tsc --noEmit  # typecheck
```

No test framework is set up.

## Deployment

Deployed on Vercel; the canonical domain is `mcgi.au` (apex). Non-canonical
hosts 308-redirect to it. Setting up a new environment's auth (Google OAuth
client, Supabase provider config, email templates) is a console-side process
— see
[`docs/superpowers/plans/2026-08-12-auth-google-otp-HANDOFF.md`](docs/superpowers/plans/2026-08-12-auth-google-otp-HANDOFF.md).
