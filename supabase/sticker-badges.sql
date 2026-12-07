-- badgeIn NFC stickers: short sticker links, written only by approved badge makers.
--
-- Run once in the Supabase dashboard: SQL Editor > New query > paste this file > Run. Safe to run again.
--
-- A sticker holds only a short link (https://<site>/b/<code>). The badge itself is saved here and looked up by code.
--   - Anyone can look up a badge by its exact code (that's what tapping a sticker does), but nobody can list them.
--   - Only accounts in badge_makers can save badges, so only makers can make badgeIn sticker links.
--   - The tables have row level security on and no policies, so the API can't read or write them directly:
--     everything goes through the three functions below.

create table if not exists public.badge_makers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  added_at timestamptz not null default now()
);
alter table public.badge_makers enable row level security;

create table if not exists public.sticker_badges (
  code text primary key,
  -- The same encoded profile a badge QR carries (base64url JSON). The app checks it again when reading.
  payload text not null check (length(payload) <= 8000 and payload ~ '^[A-Za-z0-9_-]+$'),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.sticker_badges enable row level security;

-- Is the signed-in user an approved badge maker? (Decides whether the app shows the sticker station.)
create or replace function public.is_badge_maker()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.badge_makers where user_id = auth.uid());
$$;

-- Save a badge for a sticker and return its new code (16 random hex characters). Makers only.
create or replace function public.create_sticker_badge(payload text)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  new_code text;
begin
  if not exists (select 1 from public.badge_makers where user_id = auth.uid()) then
    raise exception 'not a badge maker' using errcode = '42501';
  end if;
  loop
    new_code := substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 16);
    begin
      insert into public.sticker_badges (code, payload, created_by) values (new_code, payload, auth.uid());
      return new_code;
    exception when unique_violation then
      -- Astronomically unlikely; try another code.
    end;
  end loop;
end;
$$;

-- Look up one badge by its exact code. Returns null if there's no such badge.
create or replace function public.get_sticker_badge(badge_code text)
returns text
language sql stable security definer set search_path = ''
as $$
  select payload from public.sticker_badges where code = badge_code;
$$;

revoke all on function public.is_badge_maker() from public, anon;
revoke all on function public.create_sticker_badge(text) from public, anon;
revoke all on function public.get_sticker_badge(text) from public;
grant execute on function public.is_badge_maker() to authenticated;
grant execute on function public.create_sticker_badge(text) to authenticated;
grant execute on function public.get_sticker_badge(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Add a badge maker. Sign in at https://<site>/maker with LinkedIn once first, then run this with your LinkedIn
-- email in place of the placeholder (as its own query):
--
--   insert into public.badge_makers (user_id, note)
--   select id, 'me' from auth.users where email = 'YOUR-LINKEDIN-EMAIL'
--   on conflict do nothing;
--
-- Remove one:  delete from public.badge_makers where user_id = (select id from auth.users where email = '...');
-- ---------------------------------------------------------------------------------------------------------------
