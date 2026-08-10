-- ============================================================================
-- MCGI WA — Event Registration
-- Supabase / Postgres schema — v2
--
-- Design decisions baked in here:
--   * Multi-event from day one (events catalog + registrations junction)
--   * Scoped role hierarchy enforced in RLS, not just in the UI
--   * Registration is ANONYMOUS — no login required. Lookup happens through
--     a SECURITY DEFINER RPC so `anon` never gets blanket read on profiles.
--   * Unknown ID/mobile => blocked ("please see a group servant")
--   * Member-declared "paid" lands as `pending_verification`, not `paid`
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
create type app_role as enum (
  'member',
  'group_servant',
  'secretary',
  'deacon',
  'admin',
  'super_admin'
);

create type event_status as enum ('draft', 'open', 'closed');

-- pending_verification = member ticked "paid" at registration, staff hasn't
-- confirmed the cash yet. Only a secretary+ can move it to 'paid'.
create type payment_status as enum (
  'unpaid',
  'pending_verification',
  'paid',
  'waived'
);

create type registration_method as enum ('self_scan', 'self_manual', 'staff_scan');

-- ----------------------------------------------------------------------------
-- groups
-- ----------------------------------------------------------------------------
create table public.groups (
  id           uuid primary key default gen_random_uuid(),
  group_number text unique not null,
  group_name   text not null,
  locale       text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- profiles — one row per church member.
--
-- `id` is standalone (NOT a FK to auth.users) because most members will never
-- have an account: they scan the event QR, scan their ID, and leave. Staff who
-- do log in get linked through `auth_user_id`.
--
-- `public_digital_id` is the value inside the member's physical ID QR code:
--   {"publicDigitalId":"M21060436E"}
-- `mobile_normalized` is the E.164 form used for the manual-entry lookup path.
-- ----------------------------------------------------------------------------
create table public.profiles (
  id                 uuid primary key default gen_random_uuid(),
  auth_user_id       uuid unique references auth.users (id) on delete set null,
  public_digital_id  text unique not null,
  church_id          text not null default '12127579',
  first_name         text not null,
  last_name          text not null,
  locale             text,
  group_id           uuid references public.groups (id) on delete set null,
  mobile_number      text,
  mobile_normalized  text unique,
  email              text,
  home_address       text,
  role               app_role not null default 'member',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index profiles_group_id_idx on public.profiles (group_id);
create index profiles_role_idx on public.profiles (role);
create index profiles_auth_user_id_idx on public.profiles (auth_user_id);
create unique index profiles_public_digital_id_lower_idx
  on public.profiles (lower(public_digital_id));

comment on column public.profiles.mobile_normalized is
  'E.164 digits only, e.g. 61412345678. Populated by normalize_mobile() trigger.';

-- Normalize mobile numbers on write so lookup is exact-match, not fuzzy.
-- Handles the common AU forms: 0412 345 678, +61 412 345 678, 61412345678.
create or replace function public.normalize_mobile()
returns trigger
language plpgsql
as $$
declare
  digits text;
begin
  if new.mobile_number is null or btrim(new.mobile_number) = '' then
    new.mobile_normalized := null;
    return new;
  end if;

  digits := regexp_replace(new.mobile_number, '\D', '', 'g');

  if left(digits, 1) = '0' then
    digits := '61' || substring(digits from 2);
  end if;

  new.mobile_normalized := digits;
  return new;
end;
$$;

create trigger profiles_normalize_mobile
  before insert or update of mobile_number on public.profiles
  for each row execute function public.normalize_mobile();

-- ----------------------------------------------------------------------------
-- deacon_groups — a deacon oversees several groups
-- ----------------------------------------------------------------------------
create table public.deacon_groups (
  deacon_id  uuid not null references public.profiles (id) on delete cascade,
  group_id   uuid not null references public.groups (id) on delete cascade,
  primary key (deacon_id, group_id)
);

-- ----------------------------------------------------------------------------
-- events — `registration_slug` powers /register/[slug], the URL behind the
-- printed event QR code.
-- ----------------------------------------------------------------------------
create table public.events (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  description        text,
  event_date         date,
  location           text,
  registration_fee   numeric(10, 2) not null default 0,
  registration_slug  text unique not null,
  status             event_status not null default 'draft',
  created_by         uuid references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index events_status_idx on public.events (status);
create index events_slug_idx on public.events (registration_slug);

-- ----------------------------------------------------------------------------
-- registrations — one row per member per event.
-- ----------------------------------------------------------------------------
create table public.registrations (
  id                   uuid primary key default gen_random_uuid(),
  event_id             uuid not null references public.events (id) on delete cascade,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  registration_fee     numeric(10, 2) not null default 0,
  payment_status       payment_status not null default 'unpaid',
  payment_confirmed_by uuid references public.profiles (id),
  payment_confirmed_at timestamptz,
  registration_method  registration_method not null default 'self_manual',
  registered_by        uuid references public.profiles (id),
  checked_in           boolean not null default false,
  checked_in_at        timestamptz,
  created_at           timestamptz not null default now(),
  unique (event_id, user_id)
);

create index registrations_event_id_idx on public.registrations (event_id);
create index registrations_user_id_idx on public.registrations (user_id);
create index registrations_payment_status_idx on public.registrations (payment_status);

-- ----------------------------------------------------------------------------
-- lookup_attempts — audit + rate limiting for the anonymous lookup RPC.
-- The Next.js route handler hashes the client IP before writing here so raw
-- addresses are never stored.
-- ----------------------------------------------------------------------------
create table public.lookup_attempts (
  id           bigserial primary key,
  ip_hash      text not null,
  identifier   text not null,
  found        boolean not null,
  attempted_at timestamptz not null default now()
);

create index lookup_attempts_ip_hash_time_idx
  on public.lookup_attempts (ip_hash, attempted_at desc);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger groups_set_updated_at before update on public.groups
  for each row execute function public.set_updated_at();
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger events_set_updated_at before update on public.events
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Helper functions — SECURITY DEFINER so RLS policies can read `profiles`
-- without recursing into the profiles policies themselves.
-- ============================================================================
create or replace function public.current_profile_id()
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select id from public.profiles where auth_user_id = auth.uid();
$$;

create or replace function public.current_app_role()
returns app_role
language sql
security definer
stable
set search_path = public
as $$
  select role from public.profiles where auth_user_id = auth.uid();
$$;

create or replace function public.current_group_id()
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select group_id from public.profiles where auth_user_id = auth.uid();
$$;

create or replace function public.is_staff()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(
    public.current_app_role() in
      ('group_servant', 'secretary', 'deacon', 'admin', 'super_admin'),
    false
  );
$$;

-- Can the current user confirm a payment? Secretary and up.
create or replace function public.can_confirm_payment()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(
    public.current_app_role() in ('secretary', 'deacon', 'admin', 'super_admin'),
    false
  );
$$;

create or replace function public.oversees_group(target_group_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(
    public.current_app_role() in ('admin', 'super_admin')
    or (public.current_app_role() in ('group_servant', 'secretary')
        and public.current_group_id() = target_group_id)
    or (public.current_app_role() = 'deacon'
        and exists (
          select 1
          from public.deacon_groups dg
          where dg.deacon_id = public.current_profile_id()
            and dg.group_id = target_group_id
        )),
    false
  );
$$;

-- ============================================================================
-- Anonymous registration RPCs
--
-- These are the ONLY things `anon` may execute. Both are SECURITY DEFINER and
-- return the minimum data needed, so the public role never gets table-level
-- read on profiles.
-- ============================================================================

-- Step 3.1.1 / 3.2: resolve a scanned publicDigitalId, a typed member ID, or a
-- typed mobile number into a display name. Returns zero rows when not found —
-- the UI turns that into "please see a group servant".
--
-- Call this from a Next.js route handler only, after Turnstile verification
-- and a rate-limit check. Never expose it directly to the browser.
-- Shared normalizer so the lookup and the register call agree on what a
-- mobile number looks like. Returns null for anything too short to be one,
-- which stops a member ID like 'M21060436E' from stray-matching a phone.
create or replace function public.normalize_mobile_input(p_input text)
returns text
language sql
immutable
as $$
  select case
    when length(regexp_replace(coalesce(p_input, ''), '\D', '', 'g')) < 9 then null
    when left(regexp_replace(p_input, '\D', '', 'g'), 1) = '0'
      then '61' || substring(regexp_replace(p_input, '\D', '', 'g') from 2)
    else regexp_replace(p_input, '\D', '', 'g')
  end;
$$;

create or replace function public.lookup_member_for_registration(
  p_identifier text,
  p_event_slug text
)
returns table (
  profile_id      uuid,
  display_name    text,
  group_number    text,
  already_registered boolean
)
language sql
security definer
stable
set search_path = public
as $$
  select
    p.id,
    p.first_name || ' ' || p.last_name,
    g.group_number,
    exists (
      select 1
      from public.registrations r
      join public.events e on e.id = r.event_id
      where r.user_id = p.id and e.registration_slug = p_event_slug
    )
  from public.profiles p
  left join public.groups g on g.id = p.group_id
  where lower(p.public_digital_id) = lower(btrim(p_identifier))
     or (
          public.normalize_mobile_input(p_identifier) is not null
          and p.mobile_normalized = public.normalize_mobile_input(p_identifier)
        )
  limit 1;
$$;

-- Step 4: create the registration. `p_declared_paid` is the radio button —
-- true ("paid") lands as pending_verification, false ("pay later") as unpaid.
-- Returns the member's name so the success screen can greet them.
create or replace function public.register_for_event(
  p_identifier    text,
  p_event_slug    text,
  p_declared_paid boolean,
  p_method        registration_method
)
returns table (
  registration_id uuid,
  display_name    text,
  payment_state   payment_status
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile   public.profiles%rowtype;
  v_event     public.events%rowtype;
  v_status    payment_status;
  v_reg_id    uuid;
  v_digits    text;
begin
  select * into v_event
  from public.events
  where registration_slug = p_event_slug and status = 'open';

  if not found then
    raise exception 'event_not_open' using errcode = 'P0002';
  end if;

  v_digits := public.normalize_mobile_input(p_identifier);

  select * into v_profile
  from public.profiles
  where lower(public_digital_id) = lower(btrim(p_identifier))
     or (v_digits is not null and mobile_normalized = v_digits)
  limit 1;

  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  v_status := case when p_declared_paid then 'pending_verification'::payment_status
                   else 'unpaid'::payment_status end;

  insert into public.registrations (
    event_id, user_id, registration_fee, payment_status, registration_method
  )
  values (
    v_event.id, v_profile.id, v_event.registration_fee, v_status, p_method
  )
  on conflict (event_id, user_id) do update
    set payment_status = case
          when registrations.payment_status = 'unpaid'
            then excluded.payment_status
          else registrations.payment_status
        end
  returning id into v_reg_id;

  return query
  select
    v_reg_id,
    v_profile.first_name || ' ' || v_profile.last_name,
    v_status;
end;
$$;

revoke all on function public.lookup_member_for_registration(text, text) from public;
revoke all on function public.register_for_event(text, text, boolean, registration_method) from public;
grant execute on function public.lookup_member_for_registration(text, text) to anon, authenticated;
grant execute on function public.register_for_event(text, text, boolean, registration_method) to anon, authenticated;

-- ============================================================================
-- Row Level Security
-- ============================================================================
alter table public.groups enable row level security;
alter table public.profiles enable row level security;
alter table public.deacon_groups enable row level security;
alter table public.events enable row level security;
alter table public.registrations enable row level security;
alter table public.lookup_attempts enable row level security;

-- groups ---------------------------------------------------------------------
create policy "staff can view groups"
  on public.groups for select
  using (public.is_staff());

create policy "admins manage groups"
  on public.groups for all
  using (public.current_app_role() in ('admin', 'super_admin'))
  with check (public.current_app_role() in ('admin', 'super_admin'));

-- profiles -------------------------------------------------------------------
create policy "member reads own profile"
  on public.profiles for select
  using (auth_user_id = auth.uid());

create policy "staff reads scoped profiles"
  on public.profiles for select
  using (public.oversees_group(group_id));

create policy "member updates own contact info"
  on public.profiles for update
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

create policy "staff manages scoped profiles"
  on public.profiles for update
  using (public.oversees_group(group_id))
  with check (public.oversees_group(group_id));

create policy "staff creates member profiles"
  on public.profiles for insert
  with check (public.is_staff());

create policy "admins delete profiles"
  on public.profiles for delete
  using (public.current_app_role() in ('admin', 'super_admin'));

-- deacon_groups --------------------------------------------------------------
create policy "deacon reads own assignments"
  on public.deacon_groups for select
  using (
    deacon_id = public.current_profile_id()
    or public.current_app_role() in ('admin', 'super_admin')
  );

create policy "admins manage deacon assignments"
  on public.deacon_groups for all
  using (public.current_app_role() in ('admin', 'super_admin'))
  with check (public.current_app_role() in ('admin', 'super_admin'));

-- events ---------------------------------------------------------------------
-- Open events are readable by anon so the public registration page can render
-- the event name and fee before anyone identifies themselves.
create policy "anyone views open events"
  on public.events for select
  using (status = 'open' or public.is_staff());

create policy "admins manage events"
  on public.events for all
  using (public.current_app_role() in ('admin', 'super_admin'))
  with check (public.current_app_role() in ('admin', 'super_admin'));

-- registrations --------------------------------------------------------------
-- Note: anonymous registration does NOT go through these policies — it goes
-- through register_for_event(), which is SECURITY DEFINER. There is
-- deliberately no anon INSERT policy here.
create policy "member reads own registrations"
  on public.registrations for select
  using (
    user_id = public.current_profile_id()
  );

create policy "staff reads scoped registrations"
  on public.registrations for select
  using (
    public.oversees_group(
      (select group_id from public.profiles where id = registrations.user_id)
    )
  );

create policy "staff registers scoped members"
  on public.registrations for insert
  with check (
    public.is_staff()
    and public.oversees_group(
      (select group_id from public.profiles where id = registrations.user_id)
    )
  );

-- Check-in and edits: any staff scoped to the member.
create policy "staff updates scoped registrations"
  on public.registrations for update
  using (
    public.is_staff()
    and public.oversees_group(
      (select group_id from public.profiles where id = registrations.user_id)
    )
  )
  with check (
    public.is_staff()
    and public.oversees_group(
      (select group_id from public.profiles where id = registrations.user_id)
    )
  );

create policy "admins delete registrations"
  on public.registrations for delete
  using (public.current_app_role() in ('admin', 'super_admin'));

-- lookup_attempts ------------------------------------------------------------
-- Written by the server (service role, which bypasses RLS). Readable by
-- admins for abuse monitoring. No anon access at all.
create policy "admins read lookup attempts"
  on public.lookup_attempts for select
  using (public.current_app_role() in ('admin', 'super_admin'));

-- ============================================================================
-- Payment confirmation guard
--
-- RLS can't express "only a secretary+ may move pending_verification -> paid"
-- cleanly, so a trigger enforces it. A group servant can register members and
-- check them in, but cannot sign off on money.
-- ============================================================================
create or replace function public.guard_payment_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.payment_status is distinct from old.payment_status then
    if new.payment_status in ('paid', 'waived')
       and not public.can_confirm_payment() then
      raise exception 'insufficient_role_to_confirm_payment'
        using errcode = '42501';
    end if;

    if new.payment_status in ('paid', 'waived') then
      new.payment_confirmed_by := public.current_profile_id();
      new.payment_confirmed_at := now();
    else
      new.payment_confirmed_by := null;
      new.payment_confirmed_at := null;
    end if;
  end if;

  return new;
end;
$$;

create trigger registrations_guard_payment
  before update on public.registrations
  for each row execute function public.guard_payment_confirmation();

-- ============================================================================
-- Convenience view for the admin registrations screen
-- ============================================================================
create view public.registration_details
with (security_invoker = true)
as
select
  r.id,
  r.event_id,
  e.name              as event_name,
  r.user_id,
  p.public_digital_id,
  p.first_name,
  p.last_name,
  p.mobile_number,
  g.group_number,
  r.registration_fee,
  r.payment_status,
  r.registration_method,
  r.checked_in,
  r.created_at
from public.registrations r
join public.events e on e.id = r.event_id
join public.profiles p on p.id = r.user_id
left join public.groups g on g.id = p.group_id;

-- ============================================================================
-- Seed
-- ============================================================================
insert into public.events (
  name, description, registration_fee, registration_slug, status
)
values (
  'Walk by Faith (10K Steps Challenge)',
  'MCGI WA fitness and fellowship event.',
  0,
  'walk-by-faith-10k',
  'draft'
);
