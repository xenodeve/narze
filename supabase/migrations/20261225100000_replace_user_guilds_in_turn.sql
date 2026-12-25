-- #226: two sign-ins of one user at the same moment both deleted the old rows and then both inserted,
-- so one of them failed on the primary key. Now the second one waits for the first at the user's row.

create or replace function public.replace_user_guilds(p_discord_id text, p_guilds jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  select 1 from public.users where discord_id = p_discord_id for update;
  delete from public.user_guilds where discord_id = p_discord_id;
  insert into public.user_guilds (discord_id, guild_id, name, icon_url, is_owner)
  select p_discord_id, g ->> 'id', g ->> 'name', g ->> 'iconUrl', coalesce((g ->> 'isOwner')::boolean, false)
  from jsonb_array_elements(p_guilds) as g;
$$;
