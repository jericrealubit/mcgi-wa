# About page + README rewrite — design

**Goal:** a public `/about` page explaining what the site does (event registration + member
records for the MCGI WA Perth chapter), wired into both nav components; a README.md that
replaces the untouched create-next-app boilerplate with a real developer-onboarding doc.

**Scope:** public-facing functionality only on the About page — no admin/staff tooling. Both
deliverables are additive/content-only; no changes to data flow, auth, or existing routes.

## About page

**Route:** `app/(public)/about/page.tsx` — same route group as `/`, `/events`, `/signup`, so it
inherits `SiteHeader`/`SiteFooter` from `app/(public)/layout.tsx` automatically.

**Component shape:** plain static async-less server component (no `dynamic = "force-dynamic"`
— unlike the home/events pages, nothing here reads live Supabase data, so there's nothing to go
stale). Reuses the existing visual language from `app/(public)/page.tsx`:
- `<main id="content" tabIndex={-1}>` landmark, `max-w-2xl` column, `flex flex-col gap-12`
- `Eyebrow` (`components/site/eyebrow.tsx`) for section labels
- `font-display` headings in `text-wa-ink`, body copy in `text-muted-foreground`
- Same link styling as the home page's "All events" link (`text-wa-sea underline
  underline-offset-4 hover:no-underline`) for in-page CTAs to `/events` and `/signup`

**Content — four sections, functionality-only, no admin/staff mention:**
1. Framing line — what the site is for (event registration + member records, Perth chapter)
2. Events & registering — browse open events, register, registration is what gets scanned at
   the door
3. Joining — what `/signup` is, for people not yet part of the WA chapter
4. Member account — sign in (Google or emailed 6-digit code), dashboard, digital member ID
   with QR code, editable profile

**Nav wiring — About goes first in both, ahead of Events/Join:**
- `components/site/site-header.tsx`: prepend `{ href: "/about", label: "About" }` to
  `SITE_NAV_ITEMS`
- `components/site/site-footer.tsx`: prepend `{ href: "/about", label: "About" }` to
  `FOOTER_LINKS`

No new components, no new dependencies, no data fetching.

## README.md

Full rewrite (currently 37 lines of unmodified create-next-app output — confirmed via
`AGENTS.md`'s own note that it's "still the untouched create-next-app boilerplate"). Structure:

1. **Title + one-liner** — event registration and member records for the MCGI WA (Members
   Church of God International) Western Australia chapter
2. **Tech stack** — Next.js 16.3 App Router, React 19.2, TypeScript strict, Tailwind CSS v4,
   shadcn/ui (`base-nova`, Base UI not Radix), Supabase (`@supabase/ssr`)
3. **Getting started** — clone, `npm install`, copy `.env.example` → `.env.local`, fill in
   Supabase project keys, `npm run dev`
4. **Environment variables** — table sourced from `.env.example`'s own comments: the two public
   Supabase keys, `SUPABASE_SERVICE_ROLE_KEY` (server-only, bypasses RLS), `NEXT_PUBLIC_SITE_URL`
   (canonical origin — blank locally), Turnstile site/secret keys (blank locally skips
   verification), `IP_HASH_SALT`
5. **Project structure** — route groups and what each holds:
   - `app/(public)` — home, events, signup, event registration (no auth required)
   - `app/(auth)` / `app/auth` — login, callback, no-member/no-access states
   - `app/(member)/dashboard` — signed-in member area: profile, QR member ID
   - `app/(admin)/admin` — staff tools: check-in scanning, events, registrations, payments,
     members, roles
   - `components/`, `lib/` — shared UI and server-side helpers (`lib/supabase`, `lib/auth*`,
     `lib/security.ts`, etc.)
6. **Auth**, one paragraph — Supabase-backed; members sign in with Google OAuth or an emailed
   6-digit code (no clickable magic links); membership and role gating enforced by RLS plus an
   app-level check
7. **Commands** — mirror CLAUDE.md's Commands section (`npm run dev/build/start/lint`,
   `npx tsc --noEmit`) so the two docs stay consistent
8. **Deployment** — canonical domain `mcgi.au` on Vercel; link to
   `docs/superpowers/plans/2026-08-12-auth-google-otp-HANDOFF.md` for the console-side setup
   (Google Cloud, Supabase auth config) anyone standing up a new environment needs

Deliberately excludes: AGENTS.md's Claude-specific "read the docs before writing code" agent
instructions (that file's job, not the README's), and CONTRIBUTING-doc territory like a full
architecture writeup or contribution guidelines — out of scope for this pass.

## Out of scope

- No changes to admin nav, admin pages, or any existing route's behavior
- No new env vars, no schema changes
- Not touching AGENTS.md or CLAUDE.md
