-- #195: a Guild's most played songs, for all of its members. Counted from the songs they may see
-- (guild_songs), not from play_history, which also counts songs from hidden voice channels and from
-- before members could see them. Every song counts whatever its person's sharing choice: the answer
-- names nobody.
create function public.guild_top_played(p_guild text, p_limit integer)
returns table (
  title text, author text, uri text, thumbnail text, duration_ms bigint, play_count bigint
) language sql stable security invoker set search_path = '' as $$
  -- One song is one title and artist, as in guild_most_played; its newest play describes it.
  select g.title, g.author,
         (array_agg(g.uri order by g.played_at desc, g.id desc))[1],
         (array_agg(g.thumbnail order by g.played_at desc, g.id desc))[1],
         (array_agg(g.duration_ms order by g.played_at desc, g.id desc))[1],
         count(*)
  from public.guild_songs g
  where g.guild_id = p_guild
  group by g.title, g.author
  order by count(*) desc, max(g.played_at) desc, g.title, g.author
  limit p_limit;
$$;

revoke execute on function public.guild_top_played(text, integer) from public, anon, authenticated;
grant execute on function public.guild_top_played(text, integer) to service_role;
