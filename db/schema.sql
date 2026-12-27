-- Accounts and sync. Safe to run again. Run as the database owner:  psql "$OWNER_URL" -f db/schema.sql
-- The API connects as `arreu_api`, which can only call the functions below and never reads a table directly.
create schema if not exists arreu;

create table if not exists arreu.session (
  hash bytea primary key,
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  seen_at timestamptz not null default now()
);
create index if not exists session_by_user on arreu.session (user_id);

-- One row per user. Locking it puts that user's syncs in order, so no revision is skipped.
create table if not exists arreu.account (
  user_id uuid primary key references neon_auth."user" (id) on delete cascade,
  rev bigint not null default 0
);

create table if not exists arreu.record (
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  kind text not null check (kind in ('country', 'trip', 'profile')),
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null,
  rev bigint not null,
  primary key (user_id, kind, id)
);
create index if not exists record_rev on arreu.record (user_id, rev);

create table if not exists arreu.photo (
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- The passport a person has chosen to publish. A copy: it only changes when they publish it again.
create table if not exists arreu.share (
  user_id uuid primary key references neon_auth."user" (id) on delete cascade,
  token text not null unique,
  name text not null,
  been int not null,
  lang text not null,
  cover bytea not null,
  passport bytea not null,
  updated_at timestamptz not null default now()
);

create table if not exists arreu.throttle (key text primary key, hits int not null, until timestamptz not null);

-- ------------------------------------------------------------ sessions

create or replace function arreu.sign_in(p_hash bytea, p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from arreu.session where user_id = p_user and seen_at < now() - interval '180 days';
  insert into arreu.session (hash, user_id) values (p_hash, p_user);
  insert into arreu.account (user_id) values (p_user) on conflict do nothing;
$$;

create or replace function arreu.sign_out(p_hash bytea) returns void
language sql security definer set search_path = '' as $$ delete from arreu.session where hash = p_hash $$;

create or replace function arreu.whoami(p_hash bytea) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s arreu.session;
begin
  select * into s from arreu.session where hash = p_hash and seen_at > now() - interval '180 days';
  if s.seen_at < now() - interval '1 day' then update arreu.session set seen_at = now() where hash = p_hash; end if;
  return s.user_id;
end $$;

/** True while `p_key` has been used at most `p_max` times in the window. */
create or replace function arreu.allow(p_key text, p_max int, p_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from arreu.throttle where until < now();
  insert into arreu.throttle as t values (p_key, 1, now() + make_interval(secs => p_seconds))
    on conflict (key) do update set hits = t.hits + 1 returning hits into n;
  return n <= p_max;
end $$;

-- ------------------------------------------------------------ sync

/**
 * Stores the changes that are newer than what we have and returns every record the device has not seen.
 * `since` is the last revision it knows. Null means there is no session.
 */
create or replace function arreu.sync(p_hash bytea, p_since bigint, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := arreu.whoami(p_hash);
  r bigint;
  c jsonb;
  page jsonb;
  last bigint;
begin
  if u is null then return null; end if;
  select rev into r from arreu.account where user_id = u for update;
  for c in select * from jsonb_array_elements(p_changes) loop
    insert into arreu.record as t (user_id, kind, id, data, updated_at, rev)
      values (u, c->>'kind', c->>'id', c->'data', (c->'data'->>'updatedAt')::timestamptz, r + 1)
      on conflict (user_id, kind, id) do update
        set data = excluded.data, updated_at = excluded.updated_at, rev = excluded.rev
        where excluded.updated_at > t.updated_at;
    if found then r := r + 1; end if;
  end loop;
  update arreu.account set rev = r where user_id = u;
  if (select count(*) from arreu.record where user_id = u) > 5000 then
    raise exception 'too many records' using errcode = 'P0001';
  end if;

  -- What this device sent always comes back, so it learns when another copy won. The rest goes in pages of 3 MB.
  with fresh as (
    select t.*, sum(octet_length(t.data::text)) over (order by t.rev) as size
    from arreu.record t where t.user_id = u and t.rev > p_since
  ), paged as (select * from fresh where size < 3000000)
  select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'data', x.data)), '[]'), (select max(rev) from paged)
    into page, last
    from (
      select kind, id, data from paged
      union all
      select t.kind, t.id, t.data from arreu.record t
        join jsonb_array_elements(p_changes) s on t.kind = s->>'kind' and t.id = s->>'id'
        where t.user_id = u and not exists (select from paged p where p.kind = t.kind and p.id = t.id)
    ) x;
  last := coalesce(last, r);
  return jsonb_build_object(
    'rev', last, 'more', last < r, 'records', page,
    'email', (select email from neon_auth."user" where id = u),
    'user', u,
    -- Photos no country uses any more. A day of margin covers one uploaded just before its country.
    'orphans', (select coalesce(jsonb_agg(p.id), '[]') from arreu.photo p
      where p.user_id = u and p.created_at < now() - interval '1 day'
        and not exists (select from arreu.record k where k.user_id = u and k.kind = 'country' and k.data->>'photo' = p.id))
  );
end $$;

-- ------------------------------------------------------------ photos and account

create or replace function arreu.photo_add(p_hash bytea, p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := arreu.whoami(p_hash);
begin
  if u is null then return null; end if;
  perform from arreu.account where user_id = u for update;
  if (select count(*) from arreu.photo where user_id = u and id <> p_id) >= 400 then return 'full'; end if;
  insert into arreu.photo (user_id, id) values (u, p_id) on conflict do nothing;
  return u::text;
end $$;

create or replace function arreu.photo_drop(p_hash bytea, p_ids text[]) returns void
language sql security definer set search_path = '' as $$
  delete from arreu.photo where user_id = arreu.whoami(p_hash) and id = any (p_ids)
$$;

create or replace function arreu.photo_ids(p_hash bytea) returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(id), '[]') from arreu.photo where user_id = arreu.whoami(p_hash)
$$;

-- ------------------------------------------------------------ shared passport

create or replace function arreu.share_mine(p_hash bytea) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('token', token, 'updatedAt', updated_at) from arreu.share where user_id = arreu.whoami(p_hash)
$$;

/** Publishing again keeps the address. Null means there is no session. */
create or replace function arreu.share_put(p_hash bytea, p_token text, p_name text, p_been int, p_lang text, p_cover bytea, p_passport bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := arreu.whoami(p_hash); s arreu.share;
begin
  if u is null then return null; end if;
  insert into arreu.share (user_id, token, name, been, lang, cover, passport)
    values (u, p_token, p_name, p_been, p_lang, p_cover, p_passport)
    on conflict (user_id) do update set name = excluded.name, been = excluded.been, lang = excluded.lang,
      cover = excluded.cover, passport = excluded.passport, updated_at = now()
    returning * into s;
  return jsonb_build_object('token', s.token, 'updatedAt', s.updated_at);
end $$;

create or replace function arreu.share_drop(p_hash bytea) returns void
language sql security definer set search_path = '' as $$ delete from arreu.share where user_id = arreu.whoami(p_hash) $$;

/** These two need no session: the token is the permission. */
create or replace function arreu.share_page(p_token text) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('name', name, 'been', been, 'lang', lang, 'version', floor(extract(epoch from updated_at) * 1000)) from arreu.share where token = p_token
$$;

create or replace function arreu.share_image(p_token text, p_which text) returns text
language sql security definer set search_path = '' as $$
  select encode(case when p_which = 'cover' then cover else passport end, 'base64') from arreu.share where token = p_token
$$;

/** Removes the person from Neon Auth; everything above goes with them. */
create or replace function arreu.delete_account(p_hash bytea) returns void
language sql security definer set search_path = '' as $$
  delete from neon_auth."user" where id = arreu.whoami(p_hash)
$$;

-- ------------------------------------------------------------ permissions

do $$ begin
  if not exists (select from pg_roles where rolname = 'arreu_api') then create role arreu_api login; end if;
end $$;
revoke all on schema arreu from public;
revoke all on all tables in schema arreu from public, arreu_api;
revoke all on all functions in schema arreu from public;
grant usage on schema arreu to arreu_api;
grant execute on all functions in schema arreu to arreu_api;
