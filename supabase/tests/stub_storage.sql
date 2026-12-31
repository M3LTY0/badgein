-- Just enough of Supabase Storage to run 0004 on a plain local Postgres. Load after stub_supabase.sql.
create schema storage;
grant usage on schema storage to anon, authenticated;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, unique (bucket_id, name));
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated;
