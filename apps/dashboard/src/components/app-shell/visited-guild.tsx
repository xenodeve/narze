"use client";

import { GuildIcon } from "@/components/guild-icon";
import { getAdminGuild, useAdminRole, useLoad } from "@/lib/admin";
import styles from "./guild-switch.module.css";

/**
 * The name of a server an Admin opened without being in it (#186): it is not in their own list, so
 * the Bot is asked, as the admin pages do. Only a name: the Current Guild stays another one.
 * Anyone else gets nothing, since the server's page tells them they are not a member.
 */
export function VisitedGuild({ guildId }: { guildId: string }) {
  const role = useAdminRole();
  return role === null || role === "loading" ? null : <Name guildId={guildId} />;
}

function Name({ guildId }: { guildId: string }) {
  const guild = useLoad(() => getAdminGuild(guildId), guildId);
  if (guild === null || guild === "failed") return null;
  return (
    <span className={styles.visited} data-guild-name data-testid="visited-guild">
      <GuildIcon guildId={guildId} name={guild.name} iconUrl={guild.iconUrl} size={24} />
      <span className={styles.name}>{guild.name}</span>
    </span>
  );
}
