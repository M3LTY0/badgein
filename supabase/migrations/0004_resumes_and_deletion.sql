-- badgeIn: private resume PDFs that a student shares recruiter by recruiter, and deleting your data.
--
-- Run once in the Supabase dashboard: SQL Editor > New query > paste this file > Run. Safe to run again.
-- Run 0003_accounts.sql first.
--
-- Resumes
--   - One PDF per account, at resumes/<user id>/resume.pdf in a private bucket. Only its owner can change it.
--   - The student picks who can open it (accounts.resume_auto_share). Off, the default: only recruiters they share it
--     with one by one (resume_shares). On: any recruiter account once each has the other in their connections.
--   - Either way, a "no" for one recruiter (resume_shares.allowed = false) wins, and turning "Resume" off closes it to
--     everyone. Off is the default because anyone holding a badge link can sign up as a recruiter and connect.
--   - A recruiter's badge id is tied to their account by badges, which takes the badge's secret to claim.
--
-- Deletion
--   - delete_my_account() is for signed-in people, delete_badge_data() for people who only have a badge on their phone.
--   - Both leave the inbox row behind with no secret, so nobody else can claim the id from an old QR and nothing more
--     can be sent to or from it.
--   - Neither touches what other people saved to their own connections. The app and /privacy say so.

/* ---------------------------------------------------------------- resumes */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.accounts add column if not exists resume_auto_share boolean not null default false;

-- One student's answer for one recruiter. No row means the student's general setting applies.
create table if not exists public.resume_shares (
  user_id uuid not null references public.accounts (user_id) on delete cascade,
  recruiter_badge_id text not null check (recruiter_badge_id ~ '^[A-Za-z0-9_-]{6,64}$'),
  allowed boolean not null,
  created_at timestamptz not null default now(),
  primary key (user_id, recruiter_badge_id)
);
create index if not exists resume_shares_recruiter on public.resume_shares (recruiter_badge_id);
alter table public.resume_shares enable row level security;
drop policy if exists "own shares" on public.resume_shares;
create policy "own shares" on public.resume_shares for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.resume_shares from anon, authenticated;
grant select, insert, update, delete on public.resume_shares to authenticated;

-- The students whose resume the signed-in person may open. Internal: the two functions below use it.
create or replace function public.resume_owners_for_me()
returns table (owner uuid)
language sql stable security definer set search_path = ''
as $$
  -- Shared one by one.
  select s.user_id
  from public.badges b
  join public.resume_shares s on s.recruiter_badge_id = b.badge_id and s.allowed
  join public.accounts p on p.user_id = s.user_id and p.share_resume
  where b.user_id = auth.uid()
  union
  -- "Any recruiter I connect with": both have each other saved, and the student hasn't said no to this one.
  select p.user_id
  from public.badges b
  join public.accounts me on me.user_id = b.user_id and me.role = 'employer'
  join public.connections mine on mine.user_id = b.user_id
  join public.badges sb on sb.badge_id = mine.badge_id
  join public.accounts p on p.user_id = sb.user_id and p.share_resume and p.resume_auto_share
  join public.connections theirs on theirs.user_id = p.user_id and theirs.badge_id = b.badge_id and theirs.kind = 'employer'
  where b.user_id = auth.uid()
    and not exists (
      select 1 from public.resume_shares s where s.user_id = p.user_id and s.recruiter_badge_id = b.badge_id and not s.allowed
    );
$$;

-- May the signed-in person open this file as a recruiter? Used by the storage policy below.
create or replace function public.can_open_resume(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.resume_owners_for_me() r where object_name = r.owner::text || '/resume.pdf');
$$;

-- The resumes shared with the signed-in recruiter, by the student's badge id.
create or replace function public.resumes_shared_with_me()
returns table (badge_id text, path text)
language sql stable security definer set search_path = ''
as $$
  select sb.badge_id, o.name
  from public.resume_owners_for_me() r
  join public.badges sb on sb.user_id = r.owner
  join storage.objects o on o.bucket_id = 'resumes' and o.name = r.owner::text || '/resume.pdf';
$$;

drop policy if exists "resumes: read" on storage.objects;
create policy "resumes: read" on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and (name = (select auth.uid())::text || '/resume.pdf' or public.can_open_resume(name)));
-- The profile check stops a deleted account's leftover session from putting a file back.
drop policy if exists "resumes: add own" on storage.objects;
create policy "resumes: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'resumes' and name = (select auth.uid())::text || '/resume.pdf'
    and exists (select 1 from public.accounts p where p.user_id = (select auth.uid())));
drop policy if exists "resumes: replace own" on storage.objects;
create policy "resumes: replace own" on storage.objects for update to authenticated
  using (bucket_id = 'resumes' and name = (select auth.uid())::text || '/resume.pdf')
  with check (bucket_id = 'resumes' and name = (select auth.uid())::text || '/resume.pdf');
drop policy if exists "resumes: delete own" on storage.objects;
create policy "resumes: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'resumes' and name = (select auth.uid())::text || '/resume.pdf');

/* --------------------------------------------------------------- deletion */

-- A maker deleting their account must not delete the stickers they wrote for other people.
alter table public.sticker_badges alter column created_by drop not null;
alter table public.sticker_badges drop constraint if exists sticker_badges_created_by_fkey;
alter table public.sticker_badges add constraint sticker_badges_created_by_fkey
  foreign key (created_by) references auth.users (id) on delete set null;

-- The badge id inside a saved badge (base64url JSON), or null if it can't be read.
create or replace function public.badge_payload_id(payload text)
returns text
language plpgsql immutable set search_path = ''
as $$
begin
  return convert_from(decode(translate(payload, '-_', '+/') || repeat('=', (4 - length(payload) % 4) % 4), 'base64'), 'UTF8')::json ->> 'i';
exception when others then
  return null;
end;
$$;

-- Internal: removes a badge's server copies and retires its id. Callers check who is asking first.
create or replace function public.erase_badge(target text)
returns void
language sql volatile security definer set search_path = ''
as $$
  delete from public.recruiter_scans where badge_id = target or attendee_id = target;
  delete from public.sticker_badges where public.badge_payload_id(payload) = target;
  delete from public.resume_shares where recruiter_badge_id = target;
  insert into public.recruiter_inboxes (badge_id, secret_hash) values (target, 'deleted')
    on conflict (badge_id) do update set secret_hash = 'deleted';
$$;

-- For a badge with no account: the phone proves the badge is its own with the inbox secret.
create or replace function public.delete_badge_data(target_badge text, inbox_secret text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.badges b where b.badge_id = target_badge) then
    raise exception 'sign in to delete this badge' using errcode = '42501';
  end if;
  if not public.register_recruiter_inbox(target_badge, inbox_secret) then
    raise exception 'this badge belongs to someone else' using errcode = '42501';
  end if;
  perform public.erase_badge(target_badge);
end;
$$;

-- For signed-in people: badge copies, profile, connections, shares and the LinkedIn sign-in itself.
-- The app deletes the PDF through the Storage API first, because deleting its row here would leave the file behind.
create or replace function public.delete_my_account()
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  mine text;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'resumes' and o.name = me::text || '/resume.pdf') then
    raise exception 'delete the resume file first' using errcode = '55000';
  end if;
  select b.badge_id into mine from public.badges b where b.user_id = me;
  if mine is not null then
    perform public.erase_badge(mine);
  end if;
  delete from auth.users where id = me;
end;
$$;

-- Same as in recruiter-inbox.sql, but nothing can be sent to or from a deleted badge.
create or replace function public.send_to_recruiter(inbox_id text, scanner_id text, badge_payload text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.recruiter_inboxes r where r.badge_id = inbox_id and r.secret_hash <> 'deleted') then
    return false;
  end if;
  if exists (select 1 from public.recruiter_inboxes r where r.badge_id = scanner_id and r.secret_hash = 'deleted') then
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

revoke all on function public.resume_owners_for_me() from public, anon, authenticated;
revoke all on function public.can_open_resume(text) from public, anon;
revoke all on function public.resumes_shared_with_me() from public, anon;
revoke all on function public.badge_payload_id(text) from public, anon, authenticated;
revoke all on function public.erase_badge(text) from public, anon, authenticated;
revoke all on function public.delete_badge_data(text, text) from public;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.can_open_resume(text) to authenticated;
grant execute on function public.resumes_shared_with_me() to authenticated;
grant execute on function public.delete_badge_data(text, text) to anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
