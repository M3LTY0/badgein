-- Checks for migrations/0004_resumes_and_deletion.sql. Never run this on the live project. On a throwaway local Postgres:
--   createdb badgein_test
--   psql -v ON_ERROR_STOP=1 -d badgein_test -f supabase/tests/stub_supabase.sql -f supabase/tests/stub_storage.sql \
--     -f supabase/sticker-badges.sql -f supabase/recruiter-inbox.sql -f supabase/migrations/0003_accounts.sql \
--     -f supabase/migrations/0004_resumes_and_deletion.sql -f supabase/tests/resumes_and_deletion_test.sql
-- It prints "resumes and deletion: all checks passed", or stops at the first failure.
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
create function pg_temp.payload(id text) returns text language sql as
  $$ select rtrim(translate(replace(encode(convert_to(json_build_object('i', id, 'n', 'Zoë')::text, 'UTF8'), 'base64'), E'\n', ''), '+/', '-_'), '=') $$;

-- s: student, r: recruiter, x: someone else who signed up as a recruiter, m: badge maker.
insert into auth.users values
  ('00000000-0000-0000-0000-0000000000a1', 's@x'), ('00000000-0000-0000-0000-0000000000b1', 'r@x'),
  ('00000000-0000-0000-0000-0000000000c1', 'x@x'), ('00000000-0000-0000-0000-0000000000d1', 'm@x');
insert into public.badge_makers (user_id) values ('00000000-0000-0000-0000-0000000000d1');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into public.accounts (user_id, role, name) values (auth.uid(), 'employer', 'Rae');
insert into public.badges values (auth.uid(), 'recr0001', 'secret-of-r-secret-of-r');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into public.accounts (user_id, role, name) values (auth.uid(), 'employer', 'Xi');
insert into public.badges values (auth.uid(), 'xxxx0001', 'secret-of-x-secret-of-x');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('resumes', auth.uid() || '/resume.pdf')$q$, '42501'); -- no profile yet
insert into public.accounts (user_id, role, name) values (auth.uid(), 'attendee', 'Sam');
insert into public.badges values (auth.uid(), 'stud0001', 'secret-of-s-secret-of-s');

-- The student can only write their own file, under its one name.
insert into storage.objects (bucket_id, name) values ('resumes', auth.uid() || '/resume.pdf');
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('resumes', auth.uid() || '/other.pdf')$q$, '42501');
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('resumes', '00000000-0000-0000-0000-0000000000b1/resume.pdf')$q$, '42501');
select pg_temp.ok((select count(*) = 1 from storage.objects), 'the student sees their file');

-- Connected both ways, but not shared: closed.
insert into public.connections (user_id, badge_id, kind) values (auth.uid(), 'recr0001', 'employer');
select public.send_to_recruiter('recr0001', 'stud0001', pg_temp.payload('stud0001'));
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into public.connections (user_id, badge_id) values (auth.uid(), 'stud0001');
select pg_temp.ok((select count(*) = 0 from storage.objects), 'connected is not enough to open a resume');
select pg_temp.fails($q$insert into public.resume_shares values ('00000000-0000-0000-0000-0000000000a1', 'recr0001', true)$q$, '42501');

-- Shared: open to that recruiter only, and read-only.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.resume_shares (user_id, recruiter_badge_id, allowed) values (auth.uid(), 'recr0001', true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 1 from storage.objects), 'the chosen recruiter can open it');
select pg_temp.ok((select badge_id = 'stud0001' and path like '%a1/resume.pdf' from public.resumes_shared_with_me()), 'and finds it by badge id');
select pg_temp.ok((select count(*) = 0 from public.resume_shares), 'but sees no share rows');
delete from storage.objects;
update storage.objects set name = 'moved';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'another recruiter can''t');
select pg_temp.ok((select count(*) = 0 from public.resumes_shared_with_me()), 'and isn''t told about it');

-- Turning Resume off, or taking the share back, closes it straight away.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.ok((select count(*) = 1 from storage.objects where name like '%/resume.pdf'), 'the recruiter changed nothing');
update public.accounts set share_resume = false;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 0 from storage.objects) and (select count(*) = 0 from public.resumes_shared_with_me()), 'Resume off closes it');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.accounts set share_resume = true;
delete from public.resume_shares;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'taking the share back closes it');

-- "Any recruiter I connect with": opens for a recruiter who is saved on both sides, and nobody else.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.accounts set resume_auto_share = true;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 1 from storage.objects) and (select count(*) = 1 from public.resumes_shared_with_me()), 'a connected recruiter can open it');
select pg_temp.fails('select * from public.resume_owners_for_me()', '42501');
update public.accounts set role = 'attendee';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'but only as a recruiter');
update public.accounts set role = 'employer';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into public.connections (user_id, badge_id) values (auth.uid(), 'stud0001');
select pg_temp.ok((select count(*) = 0 from storage.objects), 'saving a student''s badge by itself opens nothing');
-- Saying no to one recruiter wins, and so does Resume off.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into public.resume_shares values (auth.uid(), 'recr0001', false);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'a no to one recruiter wins');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
delete from public.resume_shares;
update public.accounts set share_resume = false;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'Resume off closes it here too');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.accounts set share_resume = true, resume_auto_share = false;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'switching back closes it');

-- Signed out: nothing.
set local role anon;
set local request.jwt.claim.sub = '';
select pg_temp.ok((select count(*) = 0 from storage.objects), 'signed out sees no files');
select pg_temp.fails('select * from public.resume_shares', '42501');
select pg_temp.fails('select * from public.resumes_shared_with_me()', '42501');
select pg_temp.fails('select public.delete_my_account()', '42501');
select pg_temp.fails($q$select public.erase_badge('stud0001')$q$, '42501');

-- Someone with no account (v) deletes their badge. Knowing the id isn't enough.
select public.register_recruiter_inbox('visi0001', 'secret-of-v-secret-of-v');
select public.send_to_recruiter('recr0001', 'visi0001', pg_temp.payload('visi0001'));
select public.send_to_recruiter('visi0001', 'recr0001', pg_temp.payload('recr0001'));
select pg_temp.fails($q$select public.delete_badge_data('visi0001', 'guess-guess-guess-guess')$q$, '42501');
select pg_temp.fails($q$select public.delete_badge_data('stud0001', 'secret-of-s-secret-of-s')$q$, '42501'); -- has an account
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select public.create_sticker_badge(pg_temp.payload('visi0001')), public.create_sticker_badge(pg_temp.payload('stud0001')), public.create_sticker_badge('bm90LWpzb24');
set local role anon;
set local request.jwt.claim.sub = '';
select public.delete_badge_data('visi0001', 'secret-of-v-secret-of-v');
select pg_temp.ok(not public.register_recruiter_inbox('visi0001', 'someone-elses-new-secret'), 'a deleted badge id can''t be claimed');
select pg_temp.ok(not public.send_to_recruiter('visi0001', 'recr0001', 'e30'), 'or sent to');
select pg_temp.ok(not public.send_to_recruiter('recr0001', 'visi0001', 'e30'), 'or sent from');
reset role;
select pg_temp.ok((select count(*) = 1 from public.recruiter_scans), 'only the student''s scan is left');
select pg_temp.ok((select count(*) = 2 from public.sticker_badges), 'their sticker is gone, the others stay');

-- A signed-in person deletes their account: the file has to go first.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.fails('select public.delete_my_account()', '55000');
delete from storage.objects;
select public.delete_my_account();
select pg_temp.fails($q$insert into storage.objects (bucket_id, name) values ('resumes', auth.uid() || '/resume.pdf')$q$, '42501');
reset role;
select pg_temp.ok((select count(*) = 0 from public.recruiter_scans), 'scans gone');
select pg_temp.ok((select count(*) = 1 from public.sticker_badges), 'sticker gone');
select pg_temp.ok((select count(*) = 0 from public.accounts where name = 'Sam') and (select count(*) = 0 from public.badges where badge_id = 'stud0001'), 'profile and badge gone');
select pg_temp.ok((select count(*) = 3 from auth.users), 'sign-in gone, everyone else''s kept');
select pg_temp.ok((select count(*) = 2 from public.connections), 'only the recruiter''s own list is left');

-- A maker leaving doesn't break stickers written for other people.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select public.delete_my_account();
reset role;
select pg_temp.ok((select count(*) = 1 and bool_and(created_by is null) from public.sticker_badges), 'stickers outlive their maker');
rollback;
\echo resumes and deletion: all checks passed
