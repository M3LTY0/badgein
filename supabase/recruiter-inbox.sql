-- badgeIn recruiter inbox: when an attendee scans a recruiter's badge, the attendee's badge is sent to that
-- recruiter, so it shows up on the recruiter's dashboard.
--
-- Run once in the Supabase dashboard: SQL Editor > New query > paste this file > Run. Safe to run again.
--
--   - The recruiter's phone registers an inbox for its badge id, with a hash of a secret that only that phone holds.
--     The secret is never in the QR, so scanning a recruiter's badge doesn't let anyone read who else scanned it.
--   - Anyone with the recruiter's badge (the id is in the QR) can send a badge to that inbox. Capped per inbox.
--   - Tables have row level security on and no policies: everything goes through the three functions below.

create table if not exists public.recruiter_inboxes (
  badge_id text primary key check (badge_id ~ '^[A-Za-z0-9_-]{6,64}$'),
  secret_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.recruiter_inboxes enable row level security;

create table if not exists public.recruiter_scans (
  id bigint generated always as identity primary key,
  badge_id text not null references public.recruiter_inboxes (badge_id) on delete cascade,
  attendee_id text not null check (length(attendee_id) between 1 and 64),
  -- The attendee's badge, encoded like a badge QR (base64url JSON). The app checks it again when reading.
  payload text not null check (length(payload) <= 8000 and payload ~ '^[A-Za-z0-9_-]+$'),
  created_at timestamptz not null default now(),
  unique (badge_id, attendee_id)
);
alter table public.recruiter_scans enable row level security;

-- Recruiter's phone: claim the inbox for its badge. True if the inbox is (now) this secret's.
create or replace function public.register_recruiter_inbox(inbox_id text, inbox_secret text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  h text := encode(sha256(convert_to(inbox_secret, 'UTF8')), 'hex');
begin
  if length(inbox_secret) not between 20 and 200 then
    raise exception 'bad secret';
  end if;
  insert into public.recruiter_inboxes (badge_id, secret_hash) values (inbox_id, h) on conflict do nothing;
  return exists (select 1 from public.recruiter_inboxes r where r.badge_id = inbox_id and r.secret_hash = h);
end;
$$;

-- Attendee's phone: send its badge to a recruiter's inbox. False if that recruiter has no inbox (or it's full).
create or replace function public.send_to_recruiter(inbox_id text, scanner_id text, badge_payload text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.recruiter_inboxes r where r.badge_id = inbox_id) then
    return false;
  end if;
  if (select count(*) from public.recruiter_scans s where s.badge_id = inbox_id) >= 2000 then
    return false;
  end if;
  insert into public.recruiter_scans (badge_id, attendee_id, payload) values (inbox_id, scanner_id, badge_payload)
  on conflict on constraint recruiter_scans_badge_id_attendee_id_key
  do update set payload = excluded.payload, created_at = now();
  return true;
end;
$$;

-- Recruiter's phone: read its inbox, newest first. Empty unless the secret matches.
create or replace function public.read_recruiter_inbox(inbox_id text, inbox_secret text)
returns table (payload text, scanned_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.payload, s.created_at
  from public.recruiter_scans s
  join public.recruiter_inboxes r on r.badge_id = s.badge_id
  where s.badge_id = inbox_id
    and r.secret_hash = encode(sha256(convert_to(inbox_secret, 'UTF8')), 'hex')
  order by s.created_at desc
  limit 500;
$$;

revoke all on function public.register_recruiter_inbox(text, text) from public;
revoke all on function public.send_to_recruiter(text, text, text) from public;
revoke all on function public.read_recruiter_inbox(text, text) from public;
grant execute on function public.register_recruiter_inbox(text, text) to anon, authenticated;
grant execute on function public.send_to_recruiter(text, text, text) to anon, authenticated;
grant execute on function public.read_recruiter_inbox(text, text) to anon, authenticated;
