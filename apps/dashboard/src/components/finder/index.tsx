"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { extra, inPlace } from "@/components/part";
import { SearchField } from "@/components/search-field";
import styles from "./finder.module.css";
import { Waiting } from "./waiting";

// Most visits only read what is under the field (#140).
const Found = inPlace(dynamic(() => import("./found").then((m) => m.Found), { ssr: false, loading: Waiting }));
const VoiceControl = extra(dynamic(() => import("@/components/voice").then((m) => m.VoiceControl), { ssr: false }));

/**
 * The one field that adds a song to a Guild's Queue (#207): what is typed takes the place of `children`,
 * which are hidden meanwhile, not removed. `searchable` is false on the Search page, which has the larger
 * field; what was typed here is kept for the next page. Mount it per Guild (`key`).
 */
export function Finder({
  guildId,
  label,
  locked,
  searchable = true,
  className,
  under,
  children,
}: {
  guildId: string;
  label: string;
  locked: boolean;
  searchable?: boolean;
  /** Of the field. */
  className?: string;
  /** Between the field and the songs. */
  under?: ReactNode;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const text = searchable ? query.trim() : "";
  return (
    <>
      {searchable ? (
        <SearchField value={query} onChange={setQuery} label={label} disabled={locked} className={className}>
          <VoiceControl guildId={guildId} />
        </SearchField>
      ) : null}
      {under}
      {text ? <Found guildId={guildId} query={text} /> : null}
      <div className={styles.rest} hidden={text !== ""}>
        {children}
      </div>
    </>
  );
}
