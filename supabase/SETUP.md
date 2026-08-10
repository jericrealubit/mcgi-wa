# Supabase setup

Getting the MCGI WA database running, from an empty account to a working registration page. Roughly 15 minutes.

Two paths: the **CLI** (recommended — migrations are version-controlled and repeatable) or the **dashboard SQL editor** (faster if you just want to see it work). Steps 1, 2, and 5 are the same either way.

---

## 1. Create the project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**
2. Name it `mcgi-wa`
3. **Region: Southeast Asia (Singapore)** or **Oceania (Sydney)** — Sydney is the closer hop for Perth
4. Generate a database password and **save it in a password manager**. You'll need it for the CLI, and it isn't shown again
5. Wait ~2 minutes for provisioning

---

## 2. Copy the API keys

**Project Settings → API Keys.**

You need **two** keys, from **Project Settings → API Keys**. If your project shows a **"Legacy anon, service_role API keys"** tab (older projects default here), use that one — it works identically and needs no code changes:

| `.env.local` variable | Legacy tab | New tab (if you have it) |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **anon** — Copy (a JWT, `eyJ...`) | **Publishable key** (`sb_publishable_...`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **service_role** — click **Reveal**, then copy (a JWT, `eyJ...`) | **Secret key** (`sb_secret_...`) |

Either pair drops into the same two slots — the Supabase SDK doesn't care which format it's given. Legacy keys are deprecated at the end of 2026 but work fine today; no need to hunt for the new tab if your project only shows legacy.

The dashboard's own warning on `service_role` is the one that matters here: it bypasses RLS entirely, so treat it like a database password, not an API key you'd paste into a chat or screenshot.

`NEXT_PUBLIC_SUPABASE_URL` is under **Project Settings → Data API** (`https://<ref>.supabase.co`).

Fill in `.env.local`:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<your-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...

NEXT_PUBLIC_TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=

IP_HASH_SALT=<paste a long random string>
```

Generate the salt with `openssl rand -hex 32`.

> The secret key **bypasses RLS entirely**. It belongs only in `.env.local` and your Cloudflare env vars — never in a `NEXT_PUBLIC_` variable, never committed. `lib/supabase/admin.ts` imports `server-only` so a stray client-side import becomes a build error rather than a leak.

Leave both Turnstile values blank for now; §6 covers turning it on.

---

## 3a. Apply the schema — CLI (recommended)

```bash
npx supabase login
npx supabase link --project-ref <your-ref>    # prompts for the DB password from step 1
npx supabase db push
```

`db push` applies `supabase/migrations/0001_init.sql`. Then load the sample data:

```bash
npx supabase db execute --file supabase/seed.sql
```

**Local development** (Docker required) gives you a throwaway database that resets in seconds:

```bash
npx supabase start          # local stack; prints local URL + keys for .env.local
npx supabase db reset       # re-applies migration + seed.sql from scratch
npx supabase stop
```

`db reset` runs `seed.sql` automatically. It's the fastest loop while you're changing the schema.

## 3b. Apply the schema — dashboard

1. **SQL Editor → New query**
2. Paste all of `supabase/migrations/0001_init.sql` → **Run**
3. New query → paste `supabase/seed.sql` → **Run**

Both files are idempotent enough to re-read, but the migration is not re-runnable as-is (it does `create type`, which errors if the enum exists). If you need to start over: **Settings → General → Reset database**, or run `drop schema public cascade; create schema public;` first.

---

## 4. Verify it worked

In the SQL editor:

```sql
-- 6 tables + 1 view
select table_name, table_type
from information_schema.tables
where table_schema = 'public'
order by table_name;

-- RLS must be ON for all six tables
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;

-- 20 policies
select tablename, count(*) as policies
from pg_policies
where schemaname = 'public'
group by tablename
order by tablename;
```

Then smoke-test the two functions the registration flow actually calls:

```sql
-- by scanned member ID -> 1 row, "Juan dela Cruz"
select * from public.lookup_member_for_registration('M21060436E', 'walk-by-faith-10k');

-- by typed mobile, any format -> same person
select * from public.lookup_member_for_registration('0412 345 678', 'walk-by-faith-10k');
select * from public.lookup_member_for_registration('+61412345678', 'walk-by-faith-10k');

-- unknown -> 0 rows (this is the "please see a group servant" case)
select * from public.lookup_member_for_registration('NOPE-12345', 'walk-by-faith-10k');

-- register, declaring paid -> payment_state must be 'pending_verification', NOT 'paid'
select * from public.register_for_event('M21060436E', 'walk-by-faith-10k', true, 'self_scan');

-- run it twice -> still one row, no duplicate
select * from public.register_for_event('M21060436E', 'walk-by-faith-10k', true, 'self_scan');
select count(*) from public.registrations;

select * from public.registration_details;
```

If `register_for_event` raises `event_not_open`, the seed's `update ... set status = 'open'` didn't run — the flow only serves `open` events.

---

## 5. Run the app

```bash
npm run dev
```

Open **http://localhost:3000/register/walk-by-faith-10k**.

- Type `M21060436E` or `0412345678` → the confirm sheet should show **Juan dela Cruz**, Group 01
- Pick a payment option → **Confirm registration** → success screen greets him by name
- Type anything else → *"We couldn't find your record. Please see a group servant."*

**Scan my ID** needs a camera. Desktop Chrome will use your webcam on `localhost`; phones require HTTPS, so use a tunnel or a Cloudflare preview deploy. To make a test badge, generate a QR encoding exactly:

```json
{"publicDigitalId":"M21060436E"}
```

Check the data landed:

```sql
select * from public.registration_details;
select * from public.lookup_attempts order by attempted_at desc limit 10;
```

`lookup_attempts` stores a salted SHA-256 of the IP, never the address itself.

---

## 6. Before the event goes live

**Turn on Turnstile.** With `TURNSTILE_SECRET_KEY` blank, `verifyTurnstile()` returns `true` and `/api/lookup` is an open member-ID oracle — anyone can walk the ID space and harvest names. The rate limiter (12 lookups per IP per 10 minutes) helps, but Turnstile is the real guard.

Cloudflare dashboard → **Turnstile → Add site** → add your domain → copy both keys into `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`. The widget renders itself once the site key is present; no code change needed.

**Load the real member roster.** Import into `public.profiles` — `public_digital_id`, `first_name`, `last_name`, `group_id`, `mobile_number`, `role`. Leave `mobile_normalized` alone; the trigger derives it. A CSV import through the dashboard table editor works, or `\copy` via `psql`.

**Remove the seed staff.** The seed creates five fictional staff profiles including a `super_admin`. Delete them once real people exist:

```sql
delete from public.profiles where public_digital_id like 'S%';
```

**Back up.** Supabase's free tier keeps daily backups for 7 days. Paid plans add point-in-time recovery. Worth having before an event where you can't re-collect the data.

---

## Known gap

`profiles.auth_user_id` is populated by nothing yet — there's no auth flow, so no `link_auth_user()` function despite what `lib/types/database.ts` comments reference. Until that exists, an admin session has no role and every RLS policy will deny it. That's expected: the anonymous registration flow doesn't touch those policies, and the admin panel isn't built. See PLAN.md §8.2.

To test a staff-scoped query before then, link yourself by hand after signing up through Supabase Auth:

```sql
update public.profiles
set auth_user_id = (select id from auth.users where email = 'jericrealubit@gmail.com')
where public_digital_id = 'S00000005E';
```

---

## Troubleshooting

| Symptom | Cause |
|---|---|
| `relation "public.events" does not exist` | Migration didn't run, or ran against the wrong project |
| Registration page 404s | Event isn't `open` — rerun the `update` at the bottom of `seed.sql` |
| `member_not_found` for a valid ID | Seed didn't run, or you're pointed at a different project |
| Mobile lookup fails, member ID works | `normalize_mobile_input()` needs ≥9 digits — check the stored `mobile_normalized` |
| `Invalid API key` | Publishable and secret keys swapped, or copied from a different project |
| zod error on `npm run dev` | A `.env.local` value is blank — `lib/env.ts` validates at import |
| Camera never opens | Not HTTPS (phones), or permission denied — the manual field is the fallback |

**Sources:** [Understanding API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Migrating to publishable and secret API keys](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys)
