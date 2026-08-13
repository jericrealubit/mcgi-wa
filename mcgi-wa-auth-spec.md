# Task spec: replace magic-link sign-in with Google + 6-digit code

**Repo:** `jericrealubit/mcgi-wa` · **Stack:** Next.js 16.3 (App Router), React 19.2, TypeScript strict, Tailwind v4, shadcn/ui `base-nova` (Base UI, *not* Radix), Supabase.

Read `CLAUDE.md` and `AGENTS.md` before starting. Everything below defers to them on conventions.

---

## 1. The problem

Members repeatedly fail to sign in. Two independent causes:

1. **Magic links break on mobile.** The link opens in Gmail's in-app browser, the session cookie is set *there*, the member taps back to Chrome and is still signed out. They retry, and hit a rate limit.
2. **Email sending is capped.** If the project is still on Supabase's built-in SMTP, the cap is very low and it is documented as testing-only. This is a likely source of the "Too many attempts" error in production.

## 2. Goal

- **Primary:** "Continue with Google" — one tap, no email at all.
- **Fallback:** 6-digit code typed into the same tab.
- **Removed:** magic links entirely. No clickable-link auth path remains.
- Event registration stays sign-in free (link/QR from group servant). Do not touch it.

## 3. Investigate before writing code

Do not assume — read the repo and report findings before implementing:

- [ ] Current auth implementation: which files, which Supabase client (`@supabase/ssr`? browser client? both?).
- [ ] What `proxy.ts` does and whether auth traffic passes through it.
- [ ] Where the existing rate limiter lives (the "Too many attempts" copy) and whether it's app-level or Supabase's.
- [ ] The `members` table schema — exact column holding the email, whether it's unique, whether it's case-normalized.
- [ ] Existing RLS policies on member-scoped tables.
- [ ] Whether Supabase custom SMTP is configured (may only be visible in the dashboard — flag it for the human if so).

Supabase's auth APIs and Next 16 both move quickly. **Check current Supabase docs rather than relying on memory**, especially for the SSR cookie helpers and auth hooks.

## 4. Implementation

### 4.1 Google OAuth

- Use `signInWithOAuth({ provider: 'google' })` with `redirectTo` pointing at a new callback route handler, and `queryParams: { prompt: 'select_account' }` so members on shared phones can pick an account.
- Callback route exchanges the code for a session using the SSR client so cookies are set server-side.
- Preserve a `next` / return-path param through the flow; validate it is a relative path before redirecting (open-redirect guard).

### 4.2 Member gating — the critical part

Google only proves the person owns that Google account. It does **not** prove they are a member. Without gating, any Google account on earth gets a session.

Two layers, both required:

1. **RLS is the authoritative gate.** Member-scoped tables must be readable only when a matching `members` row exists for the authenticated email/ID. Verify existing policies actually enforce this; a signed-in non-member must see nothing.
2. **Callback check for UX.** After exchanging the code, look up `members` by the verified email (case-insensitive, trimmed). No row → sign out, redirect to `/auth/no-member`, which explains that the address isn't on a member record and to contact their group servant. Show which address they used, so the mismatch is obvious.

If Supabase's "before user created" auth hook is available on the project's plan, consider it as a cleaner third layer — verify in current docs, don't assume the API.

### 4.3 Six-digit code fallback

Supabase's existing magic-link machinery emits a code already; the change is mostly template + verify call.

- Request: `signInWithOtp({ email, options: { shouldCreateUser: false } })` — `shouldCreateUser: false` is mandatory, it prevents strangers creating auth users.
- Verify: `verifyOtp({ email, token, type: 'email' })`.
- Email template: change the Magic Link template to use `{{ .Token }}` and remove `{{ .ConfirmationURL }}` so no clickable link ships. (Dashboard step — list it in the handoff notes.)
- Always return an identical response whether or not the email matched a member, so the endpoint can't be used to enumerate members.
- 60-second resend cooldown with a visible countdown. Keep a per-email and per-IP limit; make the error copy state how long to wait, not just "try again."

### 4.4 Embedded-browser handling

Google returns `disallowed_useragent` and refuses OAuth inside embedded webviews. Members open links from Messenger, Viber and Facebook constantly, so this will happen a lot.

- Detect embedded webviews by user agent (`FBAN`, `FBAV`, `Instagram`, `Line`, `Viber`, `MicroMessenger`, and similar) — treat detection as best-effort.
- When detected: hide or de-emphasize the Google button, show a short banner explaining the page needs to open in Chrome or Safari, with a copy-link button. Lead with the code fallback instead.
- Chrome Custom Tabs are fine — don't over-block.

### 4.5 Session persistence

Members should sign in once and stay signed in. Confirm cookie-based SSR sessions with a long-lived refresh token, and that session time-boxing isn't enabled in the dashboard. Verify a real refresh works after the access token expires — don't just trust the config.

### 4.6 Domain migration and QR codes

The app is moving to **`mcgi.au`**. Nothing has been printed yet, so QR codes can simply be regenerated against the new host — no back-compatibility burden.

- Pick one canonical host (`mcgi.au` or `www.mcgi.au`, not both) and 308-redirect the other. Auth cookies are host-scoped; serving on both splits sessions.
- Add `NEXT_PUBLIC_SITE_URL` and use it as the single source of truth for every generated absolute URL — QR payloads, `metadataBase`, OAuth `redirectTo`, email links. No host string should be hardcoded anywhere.
- Find the registration QR generation code and confirm it builds its payload from that env var. Regenerate and re-issue whatever group servants are currently distributing.
- `grep -rn "vercel.app"` across the repo and clear every hit.
- Keep the `mcgi-wa.vercel.app` host redirecting to `mcgi.au` anyway. Links may already have been shared in group chats even though nothing is printed.
- Sequence the domain switch and this auth rework into one deploy. Cookies don't transfer across hosts, so members get logged out once either way — make it once, not twice.

## 5. UI

Follow `CLAUDE.md`: shadcn `base-nova` on **Base UI**. Do not paste Radix-based shadcn snippets. Add components with `npx shadcn@latest add <component>` and verify the OTP input component exists in that registry variant before depending on it; hand-write against Base UI's API if not.

Sign-in page structure:

1. Google button, primary and first.
2. Divider.
3. Email field + "Email me a code."
4. Existing note about event registration not needing sign-in.

Code entry screen: six-digit input, `inputMode="numeric"`, `autoComplete="one-time-code"` (this is what makes Android autofill from the notification), `pattern="[0-9]*"`. Auto-submit on the sixth digit. Show the address the code went to, with a way to change it.

Copy: active voice, sentence case, no apologising. Errors say what happened and what to do — "That code expired. Send a new one." not "Invalid token." Keep the existing dark theme and Tailwind v4 token setup in `app/globals.css`; add tokens as CSS variables under `:root` and expose them in `@theme inline`. No new design language — this is a repair, not a redesign.

Quality floor: works down to small mobile, visible keyboard focus, reduced motion respected, form submits on Enter.

## 6. Security requirements

- Never log codes, tokens, or full email addresses.
- Codes are single-use and short-lived; a failed verify must not extend the window.
- Cap verify attempts per code, then invalidate it.
- Identical responses for member and non-member email submissions.
- Validate any `next` / redirect param is relative.
- No auth secret reaches the client bundle — service-role key server-only, and confirm it isn't imported anywhere client-side.

## 7. Verification

Run and pass before finishing:

```
npm run lint
npx tsc --noEmit
npm run build
```

Manual checklist:

- [ ] Google sign-in, existing member → lands signed in.
- [ ] Google sign-in, Google account not on any member record → signed out, sees the no-member page.
- [ ] Code flow start to finish in one tab.
- [ ] Wrong code, then correct code.
- [ ] Expired code.
- [ ] Resend cooldown behaves and the countdown is accurate.
- [ ] Signed-in non-member can read nothing (RLS holds).
- [ ] Event registration path still works with no session.
- [ ] Session survives a browser restart.
- [ ] A freshly generated QR resolves to `mcgi.au` and completes registration.
- [ ] The non-canonical host and the old `vercel.app` host both redirect correctly.

## 8. Human-only steps — put these in a handoff note

Things that must be done in a console, not in code. List them explicitly at the end with what to paste where:

- Vercel: add `mcgi.au`, set the canonical host, verify DNS.
- Supabase: set Site URL to `https://mcgi.au` and add `https://mcgi.au/**` to Redirect URLs.
- Cloudflare Turnstile: add `mcgi.au` to the widget's domain allowlist — it fails closed, and the sign-in form stops submitting without this.
- Resend: verify `mcgi.au` with SPF, DKIM and DMARC; send from `noreply@mcgi.au`.
- Google Cloud: create OAuth client, add `https://mcgi.au` to authorized JavaScript origins, and the Supabase callback URL to authorized redirect URIs. Add `mcgi.au` as an authorized domain on the consent screen.
- **Publish the consent screen.** Left in testing mode it caps at 100 users and everyone else is refused.
- Supabase: enable the Google provider, paste client ID and secret.
- Supabase: edit the Magic Link email template to `{{ .Token }}`.
- Supabase: configure custom SMTP (Resend or similar) if not already — the built-in sender is testing-only and rate-limited.
- Vercel: any new environment variables, for all three environments.

## 9. Process

- Work on `feat/auth-google-otp` and open a PR rather than pushing straight to main. This is the auth path — a bad merge locks every member out, and a PR gives you a diff to read and a clean revert.
- Conventional commit messages, one logical change per commit.
- Commit the regenerated `<!-- BEGIN:nextjs-agent-rules -->` block in `AGENTS.md` rather than reverting it.
- If anything in section 3 contradicts this spec, stop and say so instead of working around it.
