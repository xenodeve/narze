-- #196: the song each of these people played most in a Guild. Counted from the songs its members may
-- see (guild_songs), not from play_history, which does not know which voice channels were hidden.
-- People who turned sharing off are left out.
create index listening_session_tracks_requester on public.listening_session_tracks (guild_id, requester_id)
  where channel_visible;

create function public.guild_most_played(p_guild text, p_users text[])
returns table (
  requester_id text, title text, author text, uri text, thumbnail text, duration_ms bigint, play_count bigint
) language sql stable security invoker set search_path = '' as $$
  -- One row per person: the most plays, and of equals the one played last.
  select distinct on (c.requester_id)
         c.requester_id, c.title, c.author, c.uri, c.thumbnail, c.duration_ms, c.play_count
  from (
    -- One song is one title and artist, whatever its source (trackKey); its newest play describes it.
    select g.requester_id, g.title, g.author,
           count(*) as play_count,
           max(g.played_at) as last_played_at,
           (array_agg(g.uri order by g.played_at desc, g.id desc))[1] as uri,
           (array_agg(g.thumbnail order by g.played_at desc, g.id desc))[1] as thumbnail,
           (array_agg(g.duration_ms order by g.played_at desc, g.id desc))[1] as duration_ms
    from public.guild_songs g
    where g.guild_id = p_guild
      and g.requester_id = any (p_users)
      and g.shared
    group by g.requester_id, g.title, g.author
  ) c
  order by c.requester_id, c.play_count desc, c.last_played_at desc, c.title, c.author;
$$;

revoke execute on function public.guild_most_played(text, text[]) from public, anon, authenticated;
grant execute on function public.guild_most_played(text, text[]) to service_role;
