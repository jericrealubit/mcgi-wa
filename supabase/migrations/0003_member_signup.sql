-- ============================================================================
-- MCGI WA — Event Registration
-- Migration 0003 — member self-signup + approval
--
-- Until now a profile could only be created by staff: `profiles` rows are typed
-- in by a group servant, and PLAN.md §5 locked in "no guest self-enrolment".
-- This migration opens a second door — a stranger may submit a *membership
-- application* that an admin approves — without touching the rule that matters
-- on event day: event registration is still keyed off an assigned member ID,
-- and an unapproved applicant can never register for anything.
--
-- Four things have to be true for that to hold, and each is implemented below:
--
--   1. A pending applicant has no member ID, so public_digital_id stops being
--      NOT NULL and a CHECK re-imposes it for active rows only.
--   2. A pending applicant must not be able to approve themselves. `status` is
--      a privilege column and joins the guarded set in
--      guard_profile_privileges() — the same hole 0002 was written to close,
--      reopened by every new column that carries authority.
--   3. A pending applicant must not be able to register for an event. Their
--      member ID is null, but the normalize_mobile trigger still fills
--      mobile_normalized, so both anonymous RPCs gain a status filter.
--   4. The signup endpoint must not become a member-enumeration oracle. email
--      and mobile_normalized are both UNIQUE, so "that address is taken" would
--      confirm membership; submit_member_signup() swallows the duplicate and
--      reports the same result either way.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Schema
-- ----------------------------------------------------------------------------
create type profile_status as enum ('pending', 'active', 'rejected');

alter table public.profiles
  -- Every row that exists today was created by staff and is therefore active.
  -- The default also keeps the admin INSERT path ("staff creates member
  -- profiles") working without naming the column.
  add column status profile_status not null default 'active',
  add column baptism_date date;

-- A pending applicant does not know their own member ID — staff assign it at
-- approval. Nullable is the only honest representation of that.
alter table public.profiles
  alter column public_digital_id drop not null;

-- ...and this is the invariant the NOT NULL used to carry, narrowed to the rows
-- it was actually protecting. An active member without a member ID cannot be
-- looked up, scanned, or registered, so the database refuses to hold one.
alter table public.profiles
  add constraint profiles_active_needs_digital_id
  check (status <> 'active' or public_digital_id is not null);

-- Partial: the approval queue is the only thing that reads by status, and
-- pending rows are a handful against a table of active members.
create index profiles_status_pending_idx
  on public.profiles (status)
  where status = 'pending';

comment on column public.profiles.status is
  'pending = self-submitted application awaiting staff approval; active = a real member; rejected = declined. Only admins may change it (guard_profile_privileges).';

comment on column public.profiles.public_digital_id is
  'Value inside the member''s physical ID QR code. Null only while status = pending — see profiles_active_needs_digital_id.';

-- ----------------------------------------------------------------------------
-- guard_profile_privileges() — redefined
--
-- Unchanged from 0002 except for `status`, which is now a fifth privileged
-- column. Without it, "member updates own contact info" (RLS: the row is mine)
-- lets a pending applicant run
--
--   update profiles set status = 'active' where id = <their own id>
--
-- straight through PostgREST with the anon key and admit themselves. RLS gates
-- rows; only a trigger can gate columns.
--
-- The whole body is restated rather than patched: this function is the single
-- description of what "privileged column" means on profiles, and a reader
-- should not have to diff two migrations to learn the answer.
-- ----------------------------------------------------------------------------
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- link_auth_user() is SECURITY DEFINER but auth.uid() still returns the
  -- caller's id, so without this escape hatch it would trip its own guard.
  -- The flag is transaction-local (third arg true), so it cannot leak into
  -- another request on the same pooled connection.
  if coalesce(current_setting('app.linking_auth_user', true), 'off') = 'on' then
    return new;
  end if;

  -- No JWT means trusted server code: the service-role client behind the two
  -- anonymous registration routes and submit_member_signup(), plus seeding.
  -- `anon` has no INSERT or UPDATE policy on profiles, so it can never reach
  -- this trigger by itself.
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      if public.current_app_role() is distinct from 'super_admin' then
        raise exception 'insufficient_role_to_change_role'
          using errcode = '42501';
      end if;

      -- Even a super_admin may not re-grant or demote themselves: a hijacked
      -- session must not be able to escalate, and a super_admin demoting
      -- themselves can leave the org with nobody able to grant the role back.
      if new.id is not distinct from public.current_profile_id() then
        raise exception 'cannot_change_own_role'
          using errcode = '42501';
      end if;
    end if;

    -- New in 0003. Approving an application is an admin act, and the applicant
    -- is the one person who must never be able to perform it on themselves.
    -- There is deliberately no self-row exemption in the other direction
    -- either: an admin has no reason to rewrite their own status.
    if new.status is distinct from old.status
       and not coalesce(
         public.current_app_role() in ('admin', 'super_admin'),
         false
       ) then
      raise exception 'insufficient_role_to_change_status'
        using errcode = '42501';
    end if;

    if new.group_id is distinct from old.group_id
       and not coalesce(
         public.current_app_role() in ('admin', 'super_admin'),
         false
       ) then
      raise exception 'insufficient_role_to_change_group'
        using errcode = '42501';
    end if;

    if new.auth_user_id is distinct from old.auth_user_id then
      raise exception 'auth_user_id_is_managed'
        using errcode = '42501';
    end if;

    if new.public_digital_id is distinct from old.public_digital_id
       and not coalesce(
         public.current_app_role() in ('admin', 'super_admin'),
         false
       ) then
      raise exception 'public_digital_id_is_managed'
        using errcode = '42501';
    end if;

    return new;
  end if;

  -- INSERT. "staff creates member profiles" only checks is_staff(), so without
  -- this a group servant could insert a ready-made super_admin row.
  if new.role is distinct from 'member'
     and public.current_app_role() is distinct from 'super_admin' then
    raise exception 'insufficient_role_to_create_privileged_profile'
      using errcode = '42501';
  end if;

  -- New in 0003. A signed-in non-staff caller may only ever create a pending
  -- application; minting an already-active member is a staff act.
  if new.status is distinct from 'pending'
     and not coalesce(public.is_staff(), false) then
    raise exception 'insufficient_role_to_create_active_profile'
      using errcode = '42501';
  end if;

  if new.auth_user_id is not null then
    raise exception 'auth_user_id_is_managed'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- The two anonymous registration RPCs — redefined
--
-- Both previously matched any profile whose member ID or normalised mobile
-- lined up. A pending applicant has a null public_digital_id, which never
-- matches — but profiles_normalize_mobile fills mobile_normalized on their way
-- in, so before this change someone could submit an application and
-- immediately register for a paid event by typing their own phone number,
-- having been approved by nobody.
--
-- Signatures are unchanged, so app/api/lookup/route.ts and
-- app/api/register/route.ts keep working untouched, and a pending applicant
-- gets the same "member_not_found" as a stranger — which is what they are.
--
-- Note the parentheses around the identifier match: `a or b and c` binds as
-- `a or (b and c)` in SQL, which would have let a member ID match a
-- non-active row.
-- ----------------------------------------------------------------------------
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
  where p.status = 'active'
    and (
      lower(p.public_digital_id) = lower(btrim(p_identifier))
      or (
           public.normalize_mobile_input(p_identifier) is not null
           and p.mobile_normalized = public.normalize_mobile_input(p_identifier)
         )
    )
  limit 1;
$$;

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
  where status = 'active'
    and (
      lower(public_digital_id) = lower(btrim(p_identifier))
      or (v_digits is not null and mobile_normalized = v_digits)
    )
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

-- ----------------------------------------------------------------------------
-- submit_member_signup()
--
-- The public write path for /signup. `anon` has no INSERT policy on profiles
-- and does not get one — this mirrors the anonymous registration RPCs
-- (PLAN.md §4): a SECURITY DEFINER function that accepts exactly the fields a
-- person may state about themselves, and hard-codes everything that carries
-- authority.
--
-- The caller CANNOT supply role, status, public_digital_id, group_id, or
-- auth_user_id. That is the whole point: those five are what an approval
-- grants, and a parameter for any of them would make the form the approval.
--
-- Returns void. A duplicate email or mobile is swallowed and reported as
-- success, because email and mobile_normalized are both UNIQUE and a
-- distinguishable error would turn this endpoint into a membership oracle —
-- exactly what the uniform 404 on /api/lookup exists to prevent (PLAN.md §7).
-- The applicant sees "we've got it"; a real duplicate is a person who is
-- already a member and should be signing in, not applying.
--
-- EXECUTE is granted to service_role only, NOT to anon. The rate limit and
-- Turnstile check live in app/api/signup/route.ts, and a browser-callable
-- version of this would let anyone skip both and write rows in a loop. This is
-- deliberately tighter than the 0001 RPCs, which are reachable by anon.
-- ----------------------------------------------------------------------------
create or replace function public.submit_member_signup(
  p_first_name   text,
  p_last_name    text,
  p_mobile       text default null,
  p_email        text default null,
  p_home_address text default null,
  p_church_id    text default null,
  p_locale       text default null,
  p_baptism_date date default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_church_id text := nullif(btrim(coalesce(p_church_id, '')), '');
  v_id        uuid;
begin
  if btrim(coalesce(p_first_name, '')) = ''
     or btrim(coalesce(p_last_name, '')) = '' then
    raise exception 'name_required' using errcode = '22023';
  end if;

  -- church_id is deliberately absent from this list so the column's own
  -- default applies. Naming it here would mean repeating that value, and a
  -- copy of a default is a copy that goes stale the day the chapter id
  -- changes.
  insert into public.profiles (
    first_name,
    last_name,
    mobile_number,
    email,
    home_address,
    locale,
    baptism_date,
    status,
    role,
    public_digital_id,
    group_id,
    auth_user_id
  )
  values (
    btrim(p_first_name),
    btrim(p_last_name),
    nullif(btrim(coalesce(p_mobile, '')), ''),
    -- profiles_email_lower_idx is a lower(email) index and link_auth_user()
    -- matches on lower(email); storing it folded keeps all three agreeing.
    lower(nullif(btrim(coalesce(p_email, '')), '')),
    nullif(btrim(coalesce(p_home_address, '')), ''),
    nullif(btrim(coalesce(p_locale, '')), ''),
    p_baptism_date,
    'pending',
    'member',
    null,
    null,
    null
  )
  returning id into v_id;

  if v_church_id is not null then
    update public.profiles set church_id = v_church_id where id = v_id;
  end if;

exception
  -- Both unique indexes land here. Report nothing: see the header.
  when unique_violation then
    return;
end;
$$;

revoke all on function public.submit_member_signup(
  text, text, text, text, text, text, text, date
) from public;
grant execute on function public.submit_member_signup(
  text, text, text, text, text, text, text, date
) to service_role;

-- ----------------------------------------------------------------------------
-- approve_member_signup() / reject_member_signup()
--
-- Approval moves four privileged columns at once — status, public_digital_id,
-- group_id and sometimes role — and it must be all or nothing: a row left
-- active with no member ID would violate profiles_active_needs_digital_id, and
-- one left pending with an ID assigned would quietly burn that ID.
--
-- Both are SECURITY DEFINER and re-check the caller's role inside, rather than
-- relying on the admin screen to have gated itself. guard_profile_privileges()
-- still fires on the UPDATE underneath and applies the same rules
-- independently — including "role changes are super_admin only" — so these
-- functions do not weaken the guard, they just make the transition atomic.
--
-- Granted to `authenticated`: the admin screens use the anon-key client
-- (PLAN.md §8.3), so the caller is a real signed-in user and current_app_role()
-- means something.
-- ----------------------------------------------------------------------------
create or replace function public.approve_member_signup(
  p_profile_id        uuid,
  p_public_digital_id text,
  p_church_id         text default null,
  p_group_id          uuid default null,
  p_role              app_role default 'member'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current profile_status;
begin
  if not coalesce(
       public.current_app_role() in ('admin', 'super_admin'),
       false
     ) then
    raise exception 'insufficient_role_to_approve_signup'
      using errcode = '42501';
  end if;

  -- Mirrors the guard's rule so the caller gets a named error instead of a
  -- trigger exception raised from underneath them.
  if p_role is distinct from 'member'
     and public.current_app_role() is distinct from 'super_admin' then
    raise exception 'insufficient_role_to_change_role'
      using errcode = '42501';
  end if;

  if btrim(coalesce(p_public_digital_id, '')) = '' then
    raise exception 'public_digital_id_required' using errcode = '22023';
  end if;

  select status into v_current
  from public.profiles
  where id = p_profile_id;

  if not found then
    raise exception 'signup_not_found' using errcode = 'P0002';
  end if;

  -- Approving an already-active member would reassign their member ID from a
  -- screen that exists to process applications. Not a no-op — refuse it.
  if v_current is distinct from 'pending' then
    raise exception 'signup_not_pending' using errcode = 'P0002';
  end if;

  update public.profiles
  set status            = 'active',
      public_digital_id = btrim(p_public_digital_id),
      church_id         = coalesce(nullif(btrim(coalesce(p_church_id, '')), ''), church_id),
      group_id          = p_group_id,
      role              = p_role
  where id = p_profile_id;
end;
$$;

create or replace function public.reject_member_signup(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current profile_status;
begin
  if not coalesce(
       public.current_app_role() in ('admin', 'super_admin'),
       false
     ) then
    raise exception 'insufficient_role_to_approve_signup'
      using errcode = '42501';
  end if;

  select status into v_current
  from public.profiles
  where id = p_profile_id;

  if not found then
    raise exception 'signup_not_found' using errcode = 'P0002';
  end if;

  -- The row is kept rather than deleted: it holds the email and mobile that
  -- were submitted, which is what stops the same person re-applying in a loop
  -- and what an admin needs if the rejection is queried later.
  if v_current is distinct from 'pending' then
    raise exception 'signup_not_pending' using errcode = 'P0002';
  end if;

  update public.profiles
  set status = 'rejected'
  where id = p_profile_id;
end;
$$;

revoke all on function public.approve_member_signup(uuid, text, text, uuid, app_role) from public;
revoke all on function public.reject_member_signup(uuid) from public;
grant execute on function public.approve_member_signup(uuid, text, text, uuid, app_role) to authenticated;
grant execute on function public.reject_member_signup(uuid) to authenticated;
