# Handoff — Google + code sign-in (console steps)

The code is done. These steps happen in consoles, not in the repo, and sign-in **will not
work in production until they are complete**. Do them in order.

## 1. Google Cloud — OAuth client

1. [console.cloud.google.com](https://console.cloud.google.com) → create or pick a project.
2. **APIs & Services → OAuth consent screen**:
   - User type: External.
   - App name, support email, developer contact.
   - **Publish the app.** Left in "Testing" it caps at 100 users and refuses everyone else —
     this is the single most common reason members get locked out.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Type: Web application.
   - **Authorized redirect URIs** — add the Supabase callback (NOT the app domain):
     ```
     https://hyehbmjswdhdchnrqsqc.supabase.co/auth/v1/callback
     ```
   - Copy the **Client ID** and **Client secret**.

## 2. Supabase — enable Google

Dashboard → **Authentication → Providers → Google**:
- Enable it.
- Paste the Client ID and Client secret from step 1.
- Save.

## 3. Supabase — email template (kills the clickable link)

Dashboard → **Authentication → Email Templates → Magic Link**. Replace the body so it sends
a **code, not a link**:

```html
<h2>Your MCGI WA sign-in code</h2>
<p>Enter this code to sign in. It expires shortly.</p>
<p style="font-size:24px;letter-spacing:4px;font-weight:bold">{{ .Token }}</p>
<p>If you didn't request this, you can ignore this email.</p>
```

Remove every `{{ .ConfirmationURL }}` — no clickable link may ship. `{{ .Token }}` is the
6-digit code the app's verify step expects.

## 4. Supabase — URL configuration (still required)

Dashboard → **Authentication → URL Configuration**:
- **Site URL:** `https://mcgi-wa.vercel.app` (must not be localhost).
- **Redirect URLs:** include `https://mcgi-wa.vercel.app/**` and `http://localhost:3000/**`.

## 5. Supabase — custom SMTP (important)

Dashboard → **Authentication → Emails / SMTP settings**. If it still says the built-in
service, configure a real provider (Resend, Postmark, SES…). The built-in sender is
**testing-only and rate-limited** — it is the most likely cause of the production "Too many
attempts" on the code fallback. Google sign-in doesn't send email, so most members avoid
this, but anyone using the code path depends on it.

## 6. Supabase — session length (verify, don't assume)

Dashboard → **Authentication → Sessions**. Confirm no aggressive time-box is set, so members
stay signed in. The app uses cookie-based SSR sessions with refresh; spec §5 asks you to
confirm a real refresh works after the access token expires.

## 7. Vercel — environment variables

Project → Settings → Environment Variables, for **Production and Preview**:
- `NEXT_PUBLIC_SITE_URL = https://mcgi-wa.vercel.app` (already set — confirm it's present)
- Turnstile keys, if enabling (already discussed separately).

No new app env var is required for Google/OTP themselves — the provider config lives in
Supabase, not the app.

## After the console steps — run the spec §7 manual checklist

- [ ] Google, existing member → signed in.
- [ ] Google, account not on a member record → signed out, sees `/auth/no-member` naming the address.
- [ ] Code flow start to finish in one tab.
- [ ] Wrong code, then correct code.
- [ ] Expired code → "That code is wrong or expired. Send a new one."
- [ ] Resend cooldown counts down accurately (60s).
- [ ] Signed-in non-member reads nothing (RLS).
- [ ] Event registration still works with no session.
- [ ] Session survives a browser restart.
