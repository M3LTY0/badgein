-- Checks for migrations/0003_accounts.sql. Never run this on the live project. On a throwaway local Postgres:
--   createdb badgein_test
--   psql -v ON_ERROR_STOP=1 -d badgein_test -f supabase/tests/stub_supabase.sql -f supabase/sticker-badges.sql \
--     -f supabase/recruiter-inbox.sql -f supabase/migrations/0003_accounts.sql -f supabase/tests/accounts_test.sql
-- It prints "accounts: all checks passed", or stops at the first failure.
begin;

create function pg_temp.fails(stmt text, code text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlstate = code then return; end if;
    raise exception 'expected % but got % (%) for: %', code, sqlstate, sqlerrm, stmt;
  end;
  raise exception 'expected % but it worked: %', code, stmt;
end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', what; end if;
end $$;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'a@x'), ('00000000-0000-0000-0000-00000000000b', 'b@x');
-- A's phone had a badge, with its inbox, before accounts existed.
select public.register_recruiter_inbox('aaaa1111', 'secret-of-a-secret-of-a');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.accounts (user_id, role, name) values (auth.uid(), 'employer', 'Ana');
insert into public.badges (user_id, badge_id, inbox_secret) values (auth.uid(), 'aaaa1111', 'secret-of-a-secret-of-a');
insert into public.connections (user_id, badge_id, name, status, notes) values (auth.uid(), 'cand0001', 'Cam', 'Interested', 'private');
insert into public.connections (user_id, badge_id, name) values (auth.uid(), 'cand0001', 'Cam B')
  on conflict (user_id, badge_id) do update set name = excluded.name;
select pg_temp.ok((select name = 'Cam B' and notes = 'private' from public.connections), 'updating a badge keeps the notes');
select pg_temp.fails($q$update public.badges set badge_id = 'other123'$q$, '42501');
select pg_temp.fails($q$insert into public.connections (user_id, badge_id, name) values (auth.uid(), 'x', repeat('n', 201))$q$, '23514');

-- B can't see, change or claim anything of A's.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.accounts (user_id, role, name) values (auth.uid(), 'attendee', 'Bo');
select pg_temp.ok((select count(*) = 1 from public.accounts), 'B only sees their own account');
select pg_temp.ok((select count(*) = 0 from public.badges), 'B sees no badges');
select pg_temp.ok((select count(*) = 0 from public.connections), 'B sees no connections');
update public.connections set notes = 'hacked';
delete from public.connections;
select pg_temp.fails($q$insert into public.connections (user_id, badge_id) values ('00000000-0000-0000-0000-00000000000a', 'junk')$q$, '42501');
select pg_temp.fails($q$insert into public.badges (user_id, badge_id, inbox_secret) values (auth.uid(), 'aaaa1111', 'guess-guess-guess-guess')$q$, '42501');
-- A new badge gets its inbox straight away.
insert into public.badges (user_id, badge_id, inbox_secret) values (auth.uid(), 'bbbb2222', 'secret-of-b-secret-of-b');
select pg_temp.ok(public.send_to_recruiter('bbbb2222', 'aaaa1111', 'e30'), 'the claimed badge has an inbox');
select pg_temp.fails($q$insert into public.connections (user_id, badge_id) select auth.uid(), 'n' || g from generate_series(1, 5001) g$q$, '54000');

-- Signed out: nothing at all.
set local role anon;
set local request.jwt.claim.sub = '';
select pg_temp.fails('select * from public.accounts', '42501');
select pg_temp.fails('select * from public.badges', '42501');
select pg_temp.fails('select * from public.connections', '42501');

-- Emptying the inboxes after an event leaves accounts alone, and deleting a user removes everything of theirs.
reset role;
select pg_temp.ok((select notes = 'private' from public.connections), 'A''s notes are untouched');
truncate public.recruiter_scans, public.recruiter_inboxes;
select pg_temp.ok((select count(*) = 2 from public.badges), 'badges survive the after-event truncate');
delete from auth.users where email = 'a@x';
select pg_temp.ok((select count(*) = 0 from public.connections), 'connections go with the user');
select pg_temp.ok((select count(*) = 1 from public.badges), 'the badge goes with the user');
rollback;
\echo accounts: all checks passed
