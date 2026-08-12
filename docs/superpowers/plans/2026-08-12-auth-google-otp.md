# Google + 6-digit code sign-in — implementation plan

> Implements `mcgi-wa-auth-spec.md`. Replaces magic-link sign-in with Google OAuth (primary)
> and a 6-digit email code (fallback). Removes every clickable-link auth path.

**Goal:** members sign in with one Google tap, or a typed 6-digit code, and stay signed in.

**Architecture:** `@supabase/ssr` forces PKCE, so OAuth and OTP both resolve through the
existing `/auth/callback` route handler (`exchangeCodeForSession`). Membership is gated in
two layers: RLS (authoritative) and an active-member check in the callback (UX — signs out
non-members). No new auth secret reaches the client.

**Tech stack:** Next 16.3 App Router, React 19.2, Base UI (`base-nova`), `@supabase/ssr`, zod.

## Global constraints (from the spec)

- Base UI, not Radix. Hand-write the OTP input — `input-otp` is not in the `base-nova` registry.
- Event registration stays sign-in free — do not touch `/register/**`, `/api/lookup`, `/api/register`.
- **Identical responses** for member vs non-member email submissions (no enumeration).
- `shouldCreateUser: true` is retained (members have no `auth.users` row until first sign-in);
  the callback active-member gate is the load-bearing control instead. [decision, confirmed]
- Never log codes, tokens, or full emails.
- Validate every `next`/redirect param is relative (`safeNextPath`, already exists).
- Service-role key server-only — already true, keep it.
- Copy: active voice, sentence case, no apology. "That code expired. Send a new one."
- Keep the dark theme + Tailwind v4 token setup; add tokens under `:root` and `@theme inline`.

## Confirmed decisions

1. OTP first sign-in: keep `shouldCreateUser: true`, gate at callback.
2. Enumeration: OTP send always returns the identical "if registered, a code is coming"
   response. `/api/auth/check-email` is deleted; the sign-in form no longer branches on
   membership. A static "Not a member? Apply" link may remain.
3. Non-member (Google or code): sign the session out, redirect to `/auth/no-member`, naming
   the address used.

## Findings that shape the build

- `link_auth_user()` links by `lower(email)` but does NOT filter on `status`. The callback
  must read `status` and treat only `active` (and `pending`, which the dashboard already
  handles) as "member"; no profile at all → non-member gate.
- The rate limiter is app-level (`lib/security.ts` + `lookup_attempts`), per-scope. Reused
  here with a new `otp` scope and a 60s per-email cooldown.

## File structure

- Create `lib/embedded-browser.ts` — `isEmbeddedBrowser(ua)`, pure.
- Create `lib/otp.ts` — `OTP_LENGTH`, `RESEND_COOLDOWN_SECONDS`, `isValidOtp`.
- Create `app/actions/auth-actions.ts` — `"use server"`: `startGoogleSignIn`, `sendEmailCode`, `verifyEmailCode`.
- Modify `app/auth/callback/route.ts` — add active-member gate + sign-out + `/auth/no-member`.
- Create `app/auth/no-member/page.tsx`.
- Create `components/auth/otp-input.tsx` — hand-written 6-digit input (Base UI/native).
- Create `components/auth/sign-in.tsx` — `"use client"` state machine (choose → code sent).
- Modify `app/(auth)/login/page.tsx` — render `<SignIn/>`.
- Modify `lib/security.ts` — add `otp` scope + `hashEmail` + `secondsSinceLastAttempt`.
- Delete `app/api/auth/check-email/route.ts` and `components/auth/login-form.tsx`.
- Modify `.env.example` + handoff note.

## Tasks (logical commits, spec §9)

1. **rate-limit primitives** — `otp` scope, `hashEmail`, cooldown helper in `lib/security.ts`.
2. **shared pure libs** — `lib/embedded-browser.ts`, `lib/otp.ts`.
3. **server actions** — `app/actions/auth-actions.ts` (Google URL, send code, verify code).
4. **callback gate + no-member page** — modify callback, add `/auth/no-member`.
5. **OTP input** — `components/auth/otp-input.tsx`.
6. **sign-in UI** — `components/auth/sign-in.tsx`, rewire `login/page.tsx`.
7. **remove magic-link path** — delete `check-email` route + old `login-form.tsx`; grep clean.
8. **docs** — `.env.example`, handoff note.

## Verification

`npm run lint`, `npx tsc --noEmit` (or `npm run build`), `npm run build`. Manual checklist
per spec §7.

## Human-only handoff (spec §8) — see HANDOFF.md at the end.
