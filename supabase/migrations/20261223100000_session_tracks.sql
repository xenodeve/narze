-- #194 (#130 item 1): each played song of a Listening Session is its own row. The session row held
-- the whole list and was rewritten at every save, so a 24/7 Guild wrote more with every song.
-- Additive on purpose: listening_sessions.tracks and search_text stay, unused by new code, so a Bot
-- or Backend from before this migration keeps working against it. A later migration drops them.
create table public.listening_session_tracks (
  session_id text not null references public.listening_sessions(id) on delete cascade,
  -- Position in the session, from 0. With session_id it is what makes a repeated save harmless.
  seq integer not null check (seq >= 0),
  guild_id text not null,
  title text not null,
  author text not null,
  uri text not null,
  thumbnail text,
  duration_ms bigint not null default 0,
  played_at bigint not null,
  requester_id text not null,
  requester_name text not null,
  requester_avatar_url text,
  channel_visible boolean,
  primary key (session_id, seq)
);
comment on column public.listening_session_tracks.channel_visible is
  'Whether every member could see the voice channel when the song started. NULL is unknown (songs from before #194, or a channel the Bot could not look up): show a song to the server only when this is TRUE.';
-- A Guild's recent songs, without the ones played in a hidden or unknown channel.
create index listening_session_tracks_recent on public.listening_session_tracks (guild_id, played_at desc)
  where channel_visible;

-- Copies the songs embedded in listening_sessions.tracks. Safe to repeat: run it again once the last
-- Bot from before this migration has stopped, for the sessions it wrote in between.
create function public.backfill_session_tracks()
returns integer language sql security invoker set search_path = '' as $$
  with added as (
    insert into public.listening_session_tracks
      (session_id, seq, guild_id, title, author, uri, thumbnail, duration_ms, played_at,
       requester_id, requester_name, requester_avatar_url)
    select s.id, item.position - 1, s.guild_id,
           coalesce(item.track->>'title', ''), coalesce(item.track->>'author', ''), item.track->>'uri',
           item.track->>'thumbnail',
           case when jsonb_typeof(item.track->'durationMs') = 'number'
             then (item.track->>'durationMs')::numeric::bigint else 0 end,
           (item.track->>'playedAt')::numeric::bigint,
           item.track->'requester'->>'id', coalesce(item.track->'requester'->>'name', ''),
           item.track->'requester'->>'avatarUrl'
    from public.listening_sessions s
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(s.tracks) = 'array' then s.tracks else '[]'::jsonb end
    ) with ordinality as item(track, position)
    -- What no Bot ever wrote, and no page could show: a song without an address, a time or a requester.
    where item.track->>'uri' is not null
      and jsonb_typeof(item.track->'playedAt') = 'number'
      and item.track->'requester'->>'id' is not null
    on conflict (session_id, seq) do nothing
    returning 1
  )
  select count(*)::integer from added;
$$;
select public.backfill_session_tracks();

-- The sessions a user took part in that hold these words: the server name, a person's name, a song's
-- title or its artist, ignoring case. The words are plain text (strpos has no wildcards).
create function public.search_sessions(p_user text, p_words text)
returns setof public.listening_sessions language sql stable security invoker set search_path = '' as $$
  select s.*
  from public.listening_sessions s
  where s.participant_ids @> array[p_user]
    and (
      strpos(lower(s.guild_name), lower(p_words)) > 0
      or exists (
        select 1 from jsonb_array_elements(s.participants) person
        where strpos(lower(person->>'name'), lower(p_words)) > 0
      )
      or exists (
        select 1 from public.listening_session_tracks t
        where t.session_id = s.id
          and (strpos(lower(t.title), lower(p_words)) > 0 or strpos(lower(t.author), lower(p_words)) > 0)
      )
    );
$$;

alter table public.listening_session_tracks enable row level security;
revoke all on public.listening_session_tracks from anon, authenticated;
revoke execute on function public.backfill_session_tracks() from public, anon, authenticated;
revoke execute on function public.search_sessions(text, text) from public, anon, authenticated;
-- The Bot and the Backend. Said here because a project may no longer grant new objects by default.
grant select, insert, update, delete on public.listening_session_tracks to service_role;
grant execute on function public.backfill_session_tracks() to service_role;
grant execute on function public.search_sessions(text, text) to service_role;
