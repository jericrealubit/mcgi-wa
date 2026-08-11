-- ============================================================================
-- MCGI WA — development seed data
--
-- Safe to re-run: every insert is idempotent.
-- Run AFTER 0001_init.sql.
--
--   supabase db reset          (applies migration + this file automatically)
--   -- or paste into the SQL editor after the migration
--
-- Do NOT run this against production.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Groups
-- ----------------------------------------------------------------------------
insert into public.groups (group_number, group_name, locale)
values
  ('01', 'Perth Group 1', 'en'),
  ('02', 'Perth Group 2', 'en'),
  ('03', 'Mandurah Group 1', 'tl')
on conflict (group_number) do nothing;

-- ----------------------------------------------------------------------------
-- Members
--
-- public_digital_id is what the physical ID QR encodes:
--   {"publicDigitalId":"M21060436E"}
-- mobile_normalized is derived by the normalize_mobile() trigger — don't set it.
-- ----------------------------------------------------------------------------
insert into public.profiles (
  public_digital_id, first_name, last_name, group_id, mobile_number, email, role
)
values
  ('M21060436E', 'Juan',   'dela Cruz',
    (select id from public.groups where group_number = '01'),
    '0412 345 678', 'juan@example.com', 'member'),

  ('M21060437F', 'Maria',  'Santos',
    (select id from public.groups where group_number = '01'),
    '0412 345 679', 'maria@example.com', 'member'),

  ('M21060438G', 'Pedro',  'Reyes',
    (select id from public.groups where group_number = '02'),
    '+61 413 111 222', 'pedro@example.com', 'member'),

  ('M21060439H', 'Ana',    'Bautista',
    (select id from public.groups where group_number = '03'),
    '61414222333', 'ana@example.com', 'member')
on conflict (public_digital_id) do nothing;

-- ----------------------------------------------------------------------------
-- Staff
--
-- auth_user_id stays null until each person first signs in. Until the auth
-- flow exists, link one by hand:
--
--   update public.profiles
--   set auth_user_id = (select id from auth.users where email = 'you@example.com')
--   where public_digital_id = 'S00000005E';
-- ----------------------------------------------------------------------------
insert into public.profiles (
  public_digital_id, first_name, last_name, group_id, mobile_number, email, role
)
values
  ('S00000001A', 'Ramon',  'Villanueva',
    (select id from public.groups where group_number = '01'),
    '0415 000 001', 'servant1@example.com', 'group_servant'),

  ('S00000002B', 'Grace',  'Mendoza',
    (select id from public.groups where group_number = '01'),
    '0415 000 002', 'secretary1@example.com', 'secretary'),

  ('S00000003C', 'Ismael', 'Cruz',
    (select id from public.groups where group_number = '02'),
    '0415 000 003', 'deacon1@example.com', 'deacon'),

  ('S00000004D', 'Lourdes', 'Aquino', null,
    '0415 000 004', 'admin@example.com', 'admin'),

  ('S00000005E', 'Jeric',  'Realubit', null,
    '0415 000 005', 'jericrealubit@gmail.com', 'super_admin')
on conflict (public_digital_id) do nothing;

-- ----------------------------------------------------------------------------
-- Deacon oversight — Ismael covers groups 02 and 03
-- ----------------------------------------------------------------------------
insert into public.deacon_groups (deacon_id, group_id)
select
  (select id from public.profiles where public_digital_id = 'S00000003C'),
  id
from public.groups
where group_number in ('02', '03')
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Open the event so the registration page will serve it.
-- RLS only exposes `open` events to anonymous visitors.
-- ----------------------------------------------------------------------------
update public.events
set
  status = 'open',
  event_date = current_date + 30,
  location = 'Perth, WA',
  registration_fee = 0
where registration_slug = 'walk-by-faith-10k';

-- ----------------------------------------------------------------------------
-- One pending application, so /admin/signups has something in it.
--
-- Goes through submit_member_signup() rather than a direct insert on purpose:
-- that is the only path the public form has, and seeding it any other way would
-- let the two drift. No member ID, no group, no role — an admin assigns those
-- when they approve.
-- ----------------------------------------------------------------------------
select public.submit_member_signup(
  'Grace', 'Bautista',
  '0417 555 200', 'grace@example.com',
  '12 Example St, Perth WA 6000',
  null, 'en', date '2019-03-17'
);

-- A second one that scanned an existing card, so the approve dialog's
-- pre-filled path is covered too. The claim lands in claimed_digital_id and
-- grants nothing — public_digital_id is still null until an admin approves.
select public.submit_member_signup(
  'Noel', 'Ramos',
  '0417 555 201', 'noel@example.com',
  null, null, 'tl', null,
  'M77001234B'
);

-- ----------------------------------------------------------------------------
-- Smoke test — uncomment and run to confirm the flow works end to end.
-- ----------------------------------------------------------------------------
-- select * from public.lookup_member_for_registration('M21060436E', 'walk-by-faith-10k');
-- select * from public.lookup_member_for_registration('0412345678',  'walk-by-faith-10k');
-- select * from public.lookup_member_for_registration('NOPE-12345',  'walk-by-faith-10k');  -- 0 rows
-- select * from public.register_for_event('M21060436E', 'walk-by-faith-10k', true, 'self_scan');
-- select * from public.registration_details;

-- A pending applicant must NOT be registrable, by member ID or by mobile.
-- Both of these must return 0 rows / raise member_not_found:
-- select * from public.lookup_member_for_registration('0417555200', 'walk-by-faith-10k');
-- select * from public.register_for_event('0417555200', 'walk-by-faith-10k', false, 'self_manual');
