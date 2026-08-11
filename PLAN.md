# MCGI WA — build plan and handoff

Event registration for **Walk by Faith (10K Steps Challenge)**, the first feature of a longer-lived MCGI WA platform.

This doc is written to be self-contained: someone picking it up in a fresh terminal should be able to get running, understand every decision, and know exactly what to build next.

---

## 1. Current state

**Stack.** Next.js 16.3 (App Router, Turbopack) · React 19.2 · TypeScript strict · Tailwind v4 (configured entirely in `app/globals.css`, no `tailwind.config.*`) · shadcn/ui `base-nova` — which is built on **Base UI** (`@base-ui/react`), not Radix · lucide-react · path alias `@/*` → repo root.

**What's built and verified.** The full anonymous registration flow — event QR → registration page → ID scan → confirm sheet → success. Typecheck, lint, and `next build` all pass; the four routes compile.

```
Route (app)
├ ƒ /api/lookup
├ ƒ /api/register
├ ƒ /register/[slug]
└ ƒ /register/[slug]/success
```

**What's not built.** All of `/admin`, all auth, event QR generation. See §8.

**Git.** Everything is uncommitted on `main` (only commit is the create-next-app scaffold). Nothing has been pushed.

### Two caveats from how this was built

1. **The shadcn registry was unreachable** from the environment this was written in, so `card`, `input`, `label`, `radio-group`, `dialog`, and `badge` in `components/ui/` are **hand-written against Base UI's API** to match `base-nova` conventions. They work and they build. If you'd rather have canonical versions now that you have CLI access:

   ```bash
   npx shadcn@latest add card input label radio-group dialog badge --overwrite
   ```

   Check the diff afterward — `components/registration/payment-choice.tsx` imports `{ Radio, RadioGroup }` from `@/components/ui/radio-group`, and the canonical file may export different names. `components/ui/dialog.tsx` exports a `DialogContent` that bundles portal + backdrop + popup; the canonical version may split those.

2. **Google Fonts was unreachable**, so the production build was verified against a copy with the fonts stubbed. `app/layout.tsx` in this repo is untouched and uses `next/font/google` as scaffolded — it will build fine on a normal connection.

---

## 2. Get it running

```bash
npm install
cp .env.example .env.local   # then fill it in — see §3
npm run dev                  # http://localhost:3000
```

Other commands:

```bash
npm run build      # production build
npm run lint       # eslint (flat config; NOT `next lint`)
npx tsc --noEmit   # typecheck — no npm script for this
```

There is no test framework yet. If you add one, add the script to `CLAUDE.md`.

**Route-aware types.** Next 16 generates `PageProps<"/route">` / `LayoutProps<"/route">` into `.next/types`. They only resolve after a `dev` or `build` has run, so a cold `npx tsc --noEmit` on a fresh clone will error until you've run one.

---

## 3. Environment variables

`.env.example` is the reference; `.env.local` is gitignored.

| Variable | Where it's used | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | everywhere | Supabase → Project settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server clients | Subject to RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | `lib/supabase/admin.ts` only | **Bypasses RLS.** Never prefix with `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `components/turnstile.tsx` | Blank → widget doesn't render |
| `TURNSTILE_SECRET_KEY` | `lib/security.ts` | Blank → verification is a **no-op** |
| `IP_HASH_SALT` | `lib/security.ts` | Long random string; salts the IP hash |

`lib/env.ts` validates these with zod at import time, so a missing value fails loudly at boot instead of mysteriously at request time.

> **Before the event goes live:** with `TURNSTILE_SECRET_KEY` blank, `verifyTurnstile()` returns `true` and `/api/lookup` becomes an open member-ID oracle — anyone can walk the ID space and harvest names. The rate limiter still applies, but Turnstile is the real guard. Set both keys.

---

## 4. Database

Migration: **`supabase/migrations/0001_init.sql`** (~570 lines, verified against real Postgres grammar).
Sample data: **`supabase/seed.sql`** — 3 groups, 4 members, 5 staff covering every role, and it opens the event.

**→ Full walkthrough: [`supabase/SETUP.md`](supabase/SETUP.md)** — project creation, keys, both apply paths, verification queries, troubleshooting.

Short version:

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
npx supabase db execute --file supabase/seed.sql
```

### Tables

`groups` · `profiles` · `deacon_groups` · `events` · `registrations` · `lookup_attempts`, plus a `registration_details` view (`security_invoker = true`, so it respects the caller's RLS) that joins registration + member + group + event for the admin table.

**The one non-obvious design choice:** `profiles.id` is **not** a foreign key to `auth.users`. Most members will never have an account — they scan the event QR, scan their ID, and leave. Staff who do log in are linked through `profiles.auth_user_id`. This is what makes anonymous registration workable, and it's why every RLS helper resolves the current user via `current_profile_id()` rather than `auth.uid()` directly.

### Enums

- `app_role` — `member`, `group_servant`, `secretary`, `deacon`, `admin`, `super_admin`
- `event_status` — `draft`, `open`, `closed`
- `payment_status` — `unpaid`, `pending_verification`, `paid`, `waived`
- `registration_method` — `self_scan`, `self_manual`, `staff_scan`

### Security model

RLS is on for every table. Helper functions are `SECURITY DEFINER` to avoid policy recursion on `profiles`:

| Function | Returns |
|---|---|
| `current_profile_id()` | the caller's `profiles.id` |
| `current_app_role()` | their role (named this way because `current_role` is a reserved SQL keyword) |
| `is_staff()` | true for group_servant and above |
| `can_confirm_payment()` | true for secretary and above |
| `oversees_group(uuid)` | the whole scoped hierarchy in one predicate |

A `BEFORE UPDATE` trigger on `registrations` enforces the rule RLS can't express cleanly: only secretary and above may move a payment to `paid` or `waived`, and doing so auto-stamps `payment_confirmed_by` / `payment_confirmed_at`. **A group servant can register and check in members but cannot sign off on money.**

### The two anonymous RPCs

`anon` has **no insert policy on `registrations`**. Anonymous writes go exclusively through two `SECURITY DEFINER` functions, called from server-side route handlers that hold the Turnstile secret:

- `lookup_member_for_registration(p_identifier, p_event_slug)` → `profile_id`, `display_name`, `group_number`, `already_registered`. Returns zero rows when not found.
- `register_for_event(p_identifier, p_event_slug, p_declared_paid, p_method)` → `registration_id`, `display_name`, `payment_state`. Raises `member_not_found` / `event_not_open`. Idempotent via `on conflict (event_id, user_id)`.

That's what stops a scraper from enumerating member IDs to harvest names, and stops anyone forging registrations.

### Mobile normalization — keep these in sync

`public.normalize_mobile_input()` in SQL and `normalizeMobile()` in `lib/mobile.ts` must agree, or a member registering by phone number silently fails to match.

```
0412 345 678    -> 61412345678
+61 412 345 678 -> 61412345678
61412345678     -> 61412345678
```

Both return `null` below 9 digits, which is what stops a member ID like `M21060436E` from stray-matching someone's mobile.

---

## 5. Decisions locked in

| Question | Decision |
|---|---|
| Event scope | Multi-event from day one — `events` catalog + `registrations` junction |
| Role model | Scoped hierarchy (see §6) |
| Payment | Manual. Member picks paid / pay later; "paid" is recorded as `pending_verification` until a secretary+ confirms |
| Unknown ID at registration | Blocked — "please see a group servant". No guest self-enrolment *into an event* |
| Becoming a member | Self-service application at `/signup` → `status = 'pending'` → an admin approves at `/admin/signups` and assigns the member ID. Revised in 0003; see §12 |
| Lookup privacy | Turnstile + per-IP rate limit (12 attempts / 10 min, sliding window) |
| Auth for registration | None. The whole scan-and-register flow is anonymous |

---

## 6. Role permission matrix

| Role | Scope | Can |
|---|---|---|
| Member | Self | View/edit own profile, self-register, view own registrations |
| Group servant | Own group | Manage members and registrations in their group; scan to register and check in. **Cannot confirm payment** |
| Secretary | Own group | Group servant, plus confirm payments |
| Deacon | Assigned groups (`deacon_groups`) | Secretary powers across all groups they oversee |
| Admin | Org-wide | Manage events, all members, all registrations |
| Super admin | Org-wide | Admin, plus assign roles, manage groups and deacon→group assignments |

Enforced in Postgres, not just hidden in the UI — a group servant's session literally cannot read another group's rows.

---

## 7. The registration flow (built)

1. **Event QR (printed).** Encodes `https://<domain>/register/walk-by-faith-10k`. Generation UI not built yet — see §8.

2. **Registration page** — `app/(public)/register/[slug]/page.tsx`, a Server Component. Reads the event by slug filtered to `status = 'open'`, so drafts and closed events 404 rather than leaking their existence. Renders name, date, location, fee.

3. **3.1 — Scan.** `components/registration/id-scanner.tsx` opens the camera via `@yudiel/react-qr-scanner` (BarcodeDetector-backed), restricted to `qr_code` format, rear camera. `parseScannedId()` in `lib/mobile.ts` accepts either `{"publicDigitalId":"M21060436E"}` or a bare ID string, in case a different badge batch encodes it differently. Camera failure falls back to a message pointing at the manual field.

   **3.1.1 — Confirm sheet.** POSTs to `/api/lookup`, which verifies Turnstile → checks the rate limit → calls the lookup RPC → records the attempt. On a hit, a Base UI Dialog shows the member's name and group with the payment radio and **Confirm registration**. On a miss, the blocked state. If they're already registered, it says so rather than silently duplicating.

4. **3.2 — Manual path.** Same endpoint, same sheet, different input: a typed mobile number or member ID.

5. **Submit.** POSTs to `/api/register`, which re-verifies Turnstile and calls `register_for_event`. `method` is `self_scan` or `self_manual` so you can tell later how people actually registered.

6. **Success** — `/register/[slug]/success`, greets the member by name with a payment badge. If they declared paid it reads *payment pending confirmation*, so nobody assumes the money is reconciled.

`/api/lookup` returns the same 404 shape whether the ID is malformed or simply absent — deliberately, so the endpoint never confirms which IDs exist.

---

## 8. What's left to build

Ordered so each step is demo-able. Everything below is greenfield.

### 8.1 Event QR generation

`qrcode.react` is already installed. In the admin events screen, render `QRCodeSVG` for `${origin}/register/${slug}` with a download button. Needed before anyone can test the real-world flow.

### 8.2 Staff auth

```bash
npx shadcn@latest add form sonner
```

- Supabase magic link (or phone OTP) sign-in at `/login`
- `app/auth/callback/route.ts` to exchange the code for a session
- `middleware.ts` guarding `/admin`, reading `profiles.role` and redirecting members away
- Link the signed-in `auth.users.id` onto `profiles.auth_user_id` on first sign-in

### 8.3 Admin screens

```bash
npx shadcn@latest add table select dropdown-menu tabs sheet skeleton alert-dialog
```

Build in this order:

| Route | What |
|---|---|
| `/admin/registrations` | Table over the `registration_details` view. Filter by event, payment status, group. CSV export |
| `/admin/payments` | Queue of `pending_verification` rows with confirm/reject. Confirm → `paid` (trigger stamps who and when); reject → `unpaid` |
| `/admin/members` | Role-scoped member table with search. Admins can edit role and group; staff can't |
| `/admin/events` | CRUD, draft/open/closed toggle, event QR download |
| `/admin/check-in` | Staff QR scanner. Reuse `IdScanner`; writes `checked_in` + `checked_in_at`, method `staff_scan` |
| `/admin/roles` | Super admin only — role assignment and deacon→group mapping |
| `/admin` | Dashboard: counts scoped to the viewer's role, pending-payment count highlighted |

Admin screens should use the **anon-key server client** (`lib/supabase/server.ts`), not the admin client — that's the whole point of the RLS policies. `lib/supabase/admin.ts` is only for the two anonymous registration routes and for writing `lookup_attempts`.

### 8.4 Deploy to Cloudflare

```bash
npm i -D @cloudflare/next-on-pages
```

Pages project, custom domain, env vars set in the dashboard, Turnstile site + secret keys wired up. Note the two API routes are pinned to `export const runtime = "nodejs"` because they use `node:crypto` and hold the service-role key.

### 8.5 Test the role hierarchy for real

Sign in as each of the six roles and confirm: a group servant cannot see another group's members, cannot confirm a payment, and a deacon sees exactly their assigned groups. This is the check that matters most — RLS bugs are silent.

### 8.6 Rehearse on a phone

The camera needs **HTTPS** on a real device (`localhost` works in desktop Chrome only). Use a tunnel or the Cloudflare preview deploy. Test: camera permission denial, poor venue wifi, someone scanning twice, a damaged QR. This is what actually breaks event-day apps — not the schema.

---

## 9. File inventory

```
app/
  (public)/register/[slug]/page.tsx          event details + form (RSC)
  (public)/register/[slug]/success/page.tsx  confirmation
  api/lookup/route.ts                        Turnstile + rate limit + lookup RPC
  api/register/route.ts                      Turnstile + register RPC
  layout.tsx  globals.css  page.tsx          scaffold, untouched

components/
  registration/registration-form.tsx         orchestrates scan + manual + confirm dialog
  registration/id-scanner.tsx                camera + QR decode
  registration/payment-choice.tsx            paid / pay later radio
  turnstile.tsx                              explicit-render Turnstile widget
  ui/                                        button (CLI) + 6 hand-written (see §1)

lib/
  env.ts                                     zod-validated env
  mobile.ts                                  E.164 normalizer + QR payload parser
  security.ts                                Turnstile, IP hash, rate limit  [server-only]
  supabase/client.ts                         browser, anon key
  supabase/server.ts                         RSC/route handlers, anon key
  supabase/admin.ts                          service role                    [server-only]
  types/database.ts                          hand-maintained schema mirror
  utils.ts                                   cn()

supabase/migrations/0001_init.sql            the whole schema
```

`lib/security.ts` and `lib/supabase/admin.ts` both `import "server-only"`, so importing either into a Client Component is a build error rather than a leaked key.

Once the Supabase project exists, replace the hand-maintained types:

```bash
npx supabase gen types typescript --project-id <id> > lib/types/database.ts
```

---

## 10. Conventions

- Components are Server Components by default (`rsc: true`); add `"use client"` only where interactivity requires it.
- Use `PageProps<"/route">` / `LayoutProps<"/route">` instead of hand-writing `params` / `searchParams` types.
- Layout owns the page shell (`<html className="h-full">` + `<body className="min-h-full flex flex-col">`), so page roots use `flex-1`.
- Design tokens are CSS variables under `:root` in `app/globals.css`, exposed to utilities in the `@theme inline` block.
- `base-nova` is Base UI — when hand-writing or adapting a component, follow Base UI's API. Don't paste Radix-based shadcn snippets from memory.
- The `<!-- BEGIN:nextjs-agent-rules -->` block in `AGENTS.md` is regenerated by `next dev`; commit it rather than reverting.
- `README.md` is still create-next-app boilerplate — not a source of project truth.

---

## 11. Open questions

- Payment gateway (PayMongo / GCash) if manual collection stops scaling
- Offline/queued registration if the venue has no signal
- What the next MCGI WA feature is, so `profiles` and `groups` can absorb it without a rewrite

*Resolved:* whether members get accounts and a "my registrations" dashboard — yes, see §12.

---

## 12. Member accounts (migration 0003)

Answers the §11 question and revises the §5 enrolment rule. Two additions:

**`/signup` → `/admin/signups`.** Anyone may apply to join. `submit_member_signup()` (SECURITY DEFINER, granted to `service_role` only, reached solely through the rate-limited `/api/signup`) writes a profile with `status = 'pending'`, `role = 'member'`, and no member ID, group, or auth binding — the caller has no parameter for any of them, because those five columns are precisely what an approval grants. An admin approves at `/admin/signups`, which calls `approve_member_signup()` to set status, member ID, church ID, group and role in one statement.

**`/dashboard`.** The `(member)` route group: their registrations with payment and check-in state, open events, editable contact details, and their member ID as a scannable QR. `/auth/callback` now routes staff to `/admin` and everyone else here, so a member signing in no longer dead-ends on `/no-access`.

Four invariants hold this together — change any of them and the rest stop being true:

1. **`public_digital_id` is nullable, but only for non-active rows.** `profiles_active_needs_digital_id` restores the old NOT NULL for anyone who is actually a member.
2. **`status` is a privilege column.** It is guarded by `guard_profile_privileges()` alongside `role`, `group_id`, `auth_user_id` and `public_digital_id`. Without that, "member updates own contact info" — RLS only checks *the row is mine* — lets a pending applicant `update profiles set status = 'active'` through PostgREST and admit themselves.
3. **Both anonymous registration RPCs filter `status = 'active'`.** A pending applicant has no member ID, but the normalise trigger still fills `mobile_normalized`, so without the filter they could register for a paid event by typing their own phone number.
4. **`/signup` returns the same response for a duplicate as for a new application.** `email` and `mobile_normalized` are both UNIQUE; a distinguishable error would make the form a membership oracle, the same failure the uniform 404 on `/api/lookup` exists to prevent.

`shouldCreateUser` on the login form is now `true`. It has to be — Supabase will not send a link to an address with no `auth.users` row, which is every newly approved member. `link_auth_user()` remains the real gate: it returns null unless a profile matches the verified email, so an auth user with no profile can read nothing.

One consequence worth remembering: RLS policies are **OR'd**, so a staff member satisfies both "member reads own registrations" and "staff reads scoped registrations". Every read under `/dashboard` therefore filters on the caller's own id explicitly — the opposite of the rule for `/admin` screens (§8.3), and deliberately so.
