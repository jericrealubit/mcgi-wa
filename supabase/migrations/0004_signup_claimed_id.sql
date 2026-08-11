-- ============================================================================
-- MCGI WA — Event Registration
-- Migration 0004 — let an applicant scan their existing ID card
--
-- Some people applying through /signup already hold a physical MCGI ID: they
-- were baptised elsewhere, or they have been attending for years and were
-- simply never entered into this system. Making them wait for a servant to
-- read the number off a card they are holding is silly, so the signup form now
-- offers an optional "scan my ID card" step.
--
-- What that scan produces is a CLAIM, not an identity, and this migration is
-- mostly about keeping those two apart.
--
-- It deliberately does NOT write profiles.public_digital_id. Three reasons,
-- each of which is a real defect rather than a preference:
--
--   1. public_digital_id is UNIQUE. A card belonging to somebody already on
--      the roll would raise 23505, which submit_member_signup() swallows as
--      success (by design — see 0003) — so a legitimate applicant would
--      silently vanish instead of reaching the queue.
--   2. An applicant could claim an ID that has not been issued yet and squat
--      it. The unique index would then refuse that number to the real
--      cardholder when staff eventually try to assign it.
--   3. guard_profile_privileges() treats public_digital_id as admin-managed.
--      Letting anonymous form input write it contradicts the invariant the
--      whole approval model rests on.
--
-- So the claim goes in its own column with no constraints on it at all, staff
-- see it next to the application, and assigning the real member ID stays
-- exactly what approval means.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- profiles.claimed_digital_id
--
-- Unverified, unconstrained, and never read by anything that grants access.
-- Deliberately NOT unique: two people mistyping or mis-scanning the same code
-- is a thing that happens, and it must not stop either application from being
-- filed. Nothing in the app matches on this column — the lookup and check-in
-- paths all key off public_digital_id, which only an admin can set.
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column claimed_digital_id text;

comment on column public.profiles.claimed_digital_id is
  'Member ID an applicant scanned from their own card at /signup. UNVERIFIED user input — never match on it, never grant anything from it. Staff confirm it and copy it into public_digital_id when approving; approve_member_signup() clears it.';

-- ----------------------------------------------------------------------------
-- submit_member_signup() — one more parameter
--
-- Dropped and recreated rather than `create or replace`d: adding a parameter
-- changes the signature, so a replace would leave the 8-argument version in
-- place beside the new one. PostgREST resolves overloads by the argument names
-- it is given and would be free to pick either, which is exactly the kind of
-- ambiguity that shows up as an intermittent 300 in production.
-- ----------------------------------------------------------------------------
drop function if exists public.submit_member_signup(
  text, text, text, text, text, text, text, date
);

create or replace function public.submit_member_signup(
  p_first_name        text,
  p_last_name         text,
  p_mobile            text default null,
  p_email             text default null,
  p_home_address      text default null,
  p_church_id         text default null,
  p_locale            text default null,
  p_baptism_date      date default null,
  p_claimed_digital_id text default null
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
  --
  -- public_digital_id stays null no matter what was scanned. The claim goes in
  -- claimed_digital_id, capped so a hostile payload cannot store a novel.
  insert into public.profiles (
    first_name,
    last_name,
    mobile_number,
    email,
    home_address,
    locale,
    baptism_date,
    claimed_digital_id,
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
    left(nullif(btrim(coalesce(p_claimed_digital_id, '')), ''), 64),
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
  -- Both unique indexes land here. Report nothing: see 0003's header.
  when unique_violation then
    return;
end;
$$;

revoke all on function public.submit_member_signup(
  text, text, text, text, text, text, text, date, text
) from public;
grant execute on function public.submit_member_signup(
  text, text, text, text, text, text, text, date, text
) to service_role;

-- ----------------------------------------------------------------------------
-- approve_member_signup() — redefined
--
-- Two changes, both about the member ID now that an applicant can suggest one:
--
--   1. A taken ID is reported by name instead of as a bare 23505. Staff will
--      hit this whenever a scanned card belongs to somebody already on the
--      roll — which is the single most likely way this goes wrong, and it
--      means "this person is already a member", not "something failed".
--   2. claimed_digital_id is cleared. Once a real ID is assigned, keeping an
--      unverified copy of the same idea on an active row just invites someone
--      to read the wrong one later.
--
-- Signature is unchanged, so the action in app/(admin)/admin/signups calls it
-- exactly as before.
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
  v_id      text := btrim(coalesce(p_public_digital_id, ''));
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

  if v_id = '' then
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

  -- Checked here, before the write, so the message can say what is actually
  -- wrong. profiles_public_digital_id_lower_idx would catch it either way;
  -- this only decides whether staff see a sentence or a constraint name.
  if exists (
    select 1
    from public.profiles
    where lower(public_digital_id) = lower(v_id)
      and id is distinct from p_profile_id
  ) then
    raise exception 'public_digital_id_taken' using errcode = '23505';
  end if;

  update public.profiles
  set status             = 'active',
      public_digital_id  = v_id,
      church_id          = coalesce(nullif(btrim(coalesce(p_church_id, '')), ''), church_id),
      group_id           = p_group_id,
      role               = p_role,
      claimed_digital_id = null
  where id = p_profile_id;
end;
$$;
