-- badgeIn accounts: profiles, badges and connections saved to a LinkedIn sign-in, so they survive signing out and
-- show up on a new device.
--
-- Run once in the Supabase dashboard: SQL Editor > New query > paste this file > Run. Safe to run again.
-- Run supabase/recruiter-inbox.sql first (it already is on the live project). This file only adds tables: it doesn't
-- change the sticker tables, the inboxes or anything saved in them.
--
-- The live project also has an older public.profiles table, from before this app, which nothing here uses or changes.
--
--   accounts      one row per account: who they are and what their badge says
--   badges        which badge id belongs to which account, with the secret that opens its inbox
--   connections   everyone an account has met; for a recruiter, their leads, with status and private notes
--
-- Row level security: a signed-in person can only see and change their own rows. Nobody else can read any of it,
-- signed in or not. To show one person's data to another (say, a resume to a recruiter), add a security definer
-- function that checks they are connected, rather than a wider policy.
--
-- Everything hangs off accounts, and accounts hangs off auth.users: deleting either removes all of it.

create table if not exists public.accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('attendee', 'employer')),
  name text not null check (length(name) between 1 and 200),
  linkedin text not null default '' check (length(linkedin) <= 400),
  -- Attendees
  program text not null default '' check (length(program) <= 200),
  skills text[] not null default '{}' check (cardinality(skills) <= 30 and length(array_to_string(skills, '')) <= 6000),
  certs text[] not null default '{}' check (cardinality(certs) <= 30 and length(array_to_string(certs, '')) <= 6000),
  resume_name text not null default '' check (length(resume_name) <= 200),
  -- What the badge shows. Name, program and skills are always on it.
  share_resume boolean not null default true,
  share_certs boolean not null default true,
  share_linkedin boolean not null default true,
  -- Employers
  org text not null default '' check (length(org) <= 200),
  job_title text not null default '' check (length(job_title) <= 200),
  hiring text[] not null default '{}' check (cardinality(hiring) <= 30 and length(array_to_string(hiring, '')) <= 6000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.badges (
  user_id uuid primary key references public.accounts (user_id) on delete cascade,
  -- The id inside the badge QR. Badges made before accounts existed keep theirs.
  badge_id text not null unique check (badge_id ~ '^[A-Za-z0-9_-]{6,64}$'),
  inbox_secret text not null check (length(inbox_secret) between 20 and 200),
  created_at timestamptz not null default now()
);

create table if not exists public.connections (
  user_id uuid not null references public.accounts (user_id) on delete cascade,
  -- The other person's badge id. They may not have an account, so it isn't a reference to badges.
  badge_id text not null check (badge_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Their badge as it was when scanned. For an employer's badge, program is the job title and skills is what they're
  -- hiring for, the same as in the QR.
  kind text not null default 'attendee' check (kind in ('attendee', 'employer')),
  name text not null default '' check (length(name) <= 200),
  program text not null default '' check (length(program) <= 200),
  org text not null default '' check (length(org) <= 200),
  skills text[] not null default '{}' check (cardinality(skills) <= 30 and length(array_to_string(skills, '')) <= 6000),
  certs text[] not null default '{}' check (cardinality(certs) <= 30 and length(array_to_string(certs, '')) <= 6000),
  resume_name text not null default '' check (length(resume_name) <= 200),
  linkedin text not null default '' check (length(linkedin) <= 400),
  -- Private to the account that saved them.
  status text check (length(status) <= 40),
  notes text check (length(notes) <= 5000),
  scanned_you boolean not null default false,
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

alter table public.accounts enable row level security;
alter table public.badges enable row level security;
alter table public.connections enable row level security;

drop policy if exists "own account" on public.accounts;
create policy "own account" on public.accounts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own badge" on public.badges;
create policy "own badge" on public.badges for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own connections" on public.connections;
create policy "own connections" on public.connections for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.accounts, public.badges, public.connections from anon, authenticated;
grant select, insert, update on public.accounts to authenticated;
grant select, insert on public.badges to authenticated; -- a badge id is claimed once and never changes
grant select, insert, update, delete on public.connections to authenticated;

create or replace function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists accounts_updated_at on public.accounts;
create trigger accounts_updated_at before update on public.accounts
  for each row execute function public.set_updated_at();
drop trigger if exists connections_updated_at on public.connections;
create trigger connections_updated_at before update on public.connections
  for each row execute function public.set_updated_at();

-- Badge ids are public (they're in the QR), so claiming one takes the secret of its inbox. Without this, anyone who
-- scanned a badge could claim it for their own account.
create or replace function public.check_badge_claim()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  h text := encode(sha256(convert_to(new.inbox_secret, 'UTF8')), 'hex');
begin
  insert into public.recruiter_inboxes (badge_id, secret_hash) values (new.badge_id, h) on conflict do nothing;
  if not exists (select 1 from public.recruiter_inboxes r where r.badge_id = new.badge_id and r.secret_hash = h) then
    raise exception 'this badge belongs to someone else' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists badges_check_claim on public.badges;
create trigger badges_check_claim before insert on public.badges
  for each row execute function public.check_badge_claim();

-- A ceiling per account, so one account can't fill the free database.
create or replace function public.limit_connections()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.connections c where c.user_id = auth.uid()) > 5000 then
    raise exception 'too many connections saved' using errcode = '54000';
  end if;
  return null;
end;
$$;
drop trigger if exists connections_limit on public.connections;
create trigger connections_limit after insert on public.connections
  for each statement execute function public.limit_connections();

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.check_badge_claim() from public, anon, authenticated;
revoke all on function public.limit_connections() from public, anon, authenticated;
