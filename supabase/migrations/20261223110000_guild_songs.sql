-- #195, #197: the songs played in a Guild, for all of its members. What may be shown is decided here
-- and nowhere else: guild_songs says which songs, and its functions say whose name goes with them.
-- Additive: nothing that reads or writes the older tables changes.

-- Each user's own choice whether others see which songs they played. No row means yes. It is not a
-- column of public.users, so a choice made is kept when that row is missing or made again.
create table public.song_sharing (
  discord_id text primary key check (discord_id ~ '^[0-9]+$'),
  shared boolean not null,
  updated_at timestamptz not null default now()
);

-- Songs from before members could see them stay private: the moment this migration ran, in epoch ms
-- like played_at. One row; without it no song is shown.
create table public.guild_songs_start (
  only_row boolean primary key default true check (only_row),
  played_from bigint not null
);
insert into public.guild_songs_start (played_from) values ((extract(epoch from now()) * 1000)::bigint);

-- A name for a song that tells nothing: session_id and seq would show that songs were left out.
alter table public.listening_session_tracks add column id uuid not null default gen_random_uuid();

-- The songs a Guild's members may see. The person is still in here: every reader checks `shared`.
create view public.guild_songs with (security_invoker = true) as
  select t.id, t.guild_id, t.title, t.author, t.uri, t.thumbnail, t.duration_ms, t.played_at,
         t.requester_id, t.requester_name, t.requester_avatar_url,
         coalesce(s.shared, true) as shared
  from public.listening_session_tracks t
  left join public.song_sharing s on s.discord_id = t.requester_id
  where t.channel_visible
    and t.played_at >= (select b.played_from from public.guild_songs_start b);

-- One page, newest first, from just below (p_before_at, p_before_id): a song that starts meanwhile
-- is above every later page, so it neither repeats a song nor hides one.
create function public.guild_songs_page(
  p_guild text,
  p_limit integer,
  p_before_at bigint default 9223372036854775807,
  p_before_id uuid default 'ffffffff-ffff-ffff-ffff-ffffffffffff'
)
returns table (
  id uuid, title text, author text, uri text, thumbnail text, duration_ms bigint, played_at bigint,
  requester_id text, requester_name text, requester_avatar_url text
) language sql stable security invoker set search_path = '' as $$
  select g.id, g.title, g.author, g.uri, g.thumbnail, g.duration_ms, g.played_at,
         case when g.shared then g.requester_id end,
         case when g.shared then g.requester_name end,
         case when g.shared then g.requester_avatar_url end
  from public.guild_songs g
  where g.guild_id = p_guild
    and (g.played_at, g.id) < (p_before_at, p_before_id)
  order by g.played_at desc, g.id desc
  limit p_limit;
$$;

alter table public.song_sharing enable row level security;
alter table public.guild_songs_start enable row level security;
revoke all on public.song_sharing, public.guild_songs_start, public.guild_songs from anon, authenticated;
revoke execute on function public.guild_songs_page(text, integer, bigint, uuid) from public, anon, authenticated;
-- The Backend. Said here because a project may no longer grant new objects by default (#194).
grant select, insert, update, delete on public.song_sharing to service_role;
grant select on public.guild_songs_start, public.guild_songs to service_role;
grant execute on function public.guild_songs_page(text, integer, bigint, uuid) to service_role;
