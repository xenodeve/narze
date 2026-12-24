-- #209: a signed-in user may read their own rows in these tables, and nothing else. The first
-- migrations took away insert, update and delete by name, which leaves what Supabase grants besides
-- them; from here on it is everything, then the one right that is meant.
revoke all on public.users, public.user_guilds, public.playlists, public.playlist_tracks, public.likes
  from anon, authenticated;
grant select on public.users, public.user_guilds, public.playlists, public.playlist_tracks, public.likes
  to authenticated;
