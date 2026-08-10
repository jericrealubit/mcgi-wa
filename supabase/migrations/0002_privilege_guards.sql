-- ============================================================================
-- MCGI WA — Event Registration
-- Migration 0002 — privilege guards + auth linking RPC
--
-- 0001_init.sql gates rows with RLS, but Postgres UPDATE policies cannot gate
-- *columns*. PostgREST is exposed straight to the browser with the anon key, so
-- "member updates own contact info" (using auth_user_id = auth.uid()) currently
-- lets any signed-in member run `update profiles set role = 'super_admin'` —
-- both USING and WITH CHECK pass, because the row is still their own row.
-- "staff manages scoped profiles" is the same hole at group scope.
--
-- This migration closes it with column-level trigger guards, extends the
-- payment guard to cover *reversals*, and adds the sign-in linking RPC that
-- attaches an auth.users row to its pre-existing member profile.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- profiles.email uniqueness
--
-- link_auth_user() claims a profile by matching the JWT email. Without a
-- uniqueness guarantee two members sharing an email would make that match
-- ambiguous, and whichever row sorted first would be handed to the wrong
-- person. Case-insensitive because email is, and partial because email is
-- nullable — most members never supply one.
-- ----------------------------------------------------------------------------
create unique index profiles_email_lower_idx
  on public.profiles (lower(email))
  where email is not null;

-- ----------------------------------------------------------------------------
-- guard_profile_privileges()
--
-- The column-level half of the profiles authorisation model. RLS decides which
-- rows you may touch; this decides which columns on those rows carry privilege
-- and therefore need a stronger check than "it's my row" or "it's my group".
--
-- Four columns are privileged:
--   role              — the entire permission model keys off it
--   group_id          — moving a member between groups moves them between
--                       scopes, so a group-scoped role could pull rows into
--                       its own reach
--   auth_user_id      — the login binding; only link_auth_user() may set it
--   public_digital_id — the identity the anonymous registration flow keys off
--
-- Errors are raised with errcode 42501 (insufficient_privilege) and a stable
-- machine-readable message so the admin screens can map them to copy.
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

  -- No JWT means the service role (the two anonymous registration routes, and
  -- seeding). `anon` has no INSERT or UPDATE policy on profiles, so it can
  -- never reach this trigger — a null uid here is always trusted server code.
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

  if new.auth_user_id is not null then
    raise exception 'auth_user_id_is_managed'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Fires before profiles_normalize_mobile and profiles_set_updated_at (BEFORE
-- triggers run in name order), so a rejected write never gets stamped.
create trigger profiles_guard_privileges
  before insert or update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- ----------------------------------------------------------------------------
-- guard_payment_confirmation() — redefined
--
-- 0001_init.sql only checked can_confirm_payment() on the way *into*
-- ('paid', 'waived'), which left the reverse unguarded: a group servant could
-- flip a confirmed payment back to 'unpaid' and re-collect, or quietly undo a
-- secretary's sign-off. Money moves in both directions, so the check does too.
--
-- Replaced in place; the registrations_guard_payment trigger from 0001 keeps
-- pointing at this name and is deliberately not touched. Stamping behaviour is
-- unchanged.
-- ----------------------------------------------------------------------------
create or replace function public.guard_payment_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.payment_status is distinct from old.payment_status then
    if (new.payment_status in ('paid', 'waived')
        or old.payment_status in ('paid', 'waived'))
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

-- ----------------------------------------------------------------------------
-- link_auth_user()
--
-- Members exist in `profiles` long before they ever log in — they are entered
-- by staff, not by signing up. On first sign-in something has to bind the new
-- auth.users row to the member row that was already there, and only the server
-- can be trusted to decide which one.
--
-- The email is read from the verified JWT and never accepted as an argument:
-- a caller-supplied email would be a claim-any-profile primitive. Called on
-- every sign-in by /auth/callback, so it is idempotent — an already-linked
-- caller just gets their profile id back.
--
-- Returns null (never creates a profile) when there is no match; the caller
-- turns that into "no member record — see an admin".
-- ----------------------------------------------------------------------------
create or replace function public.link_auth_user()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid        uuid := auth.uid();
  v_email      text := auth.jwt() ->> 'email';
  v_profile_id uuid;
begin
  if v_uid is null then
    return null;
  end if;

  select id into v_profile_id
  from public.profiles
  where auth_user_id = v_uid;

  if found then
    return v_profile_id;
  end if;

  if v_email is null or btrim(v_email) = '' then
    return null;
  end if;

  -- profiles_email_lower_idx guarantees this matches at most one row.
  select id into v_profile_id
  from public.profiles
  where lower(email) = lower(btrim(v_email))
    and auth_user_id is null;

  if not found then
    return null;
  end if;

  -- Transaction-local; guard_profile_privileges() reads it and steps aside.
  perform set_config('app.linking_auth_user', 'on', true);

  update public.profiles
  set auth_user_id = v_uid
  where id = v_profile_id;

  perform set_config('app.linking_auth_user', 'off', true);

  return v_profile_id;
end;
$$;

revoke all on function public.link_auth_user() from public;
grant execute on function public.link_auth_user() to authenticated;
