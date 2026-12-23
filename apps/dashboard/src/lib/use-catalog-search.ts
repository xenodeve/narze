"use client";

import type { SearchResponse, SearchSource } from "@narze/shared";
import { useEffect, useState } from "react";
import { searchCatalog } from "./catalog";

export const isLink = (text: string) => /^https?:\/\//i.test(text.trim());

const isEmpty = (r: SearchResponse) => r.tracks.length === 0 && r.artists.length === 0 && r.albums.length === 0;

/**
 * The Catalog's answer to what is typed, asked for 250 ms after the last key. `found` stays up while the
 * next search runs, so there is something to read; `none` is an answer with nothing in it.
 */
export function useCatalogSearch(query: string, source: SearchSource) {
  const [result, setResult] = useState<SearchResponse | null | "failed">(null);
  const [searching, setSearching] = useState(false);
  // Bumped by a retry: runs the same search again.
  const [attempt, setAttempt] = useState(0);

  // An older search is aborted, so its answer, however late, never replaces a newer one's (#190).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` exists only to run this again
  useEffect(() => {
    const text = query.trim();
    if (!text || isLink(text)) {
      setResult(null);
      setSearching(false);
      return;
    }
    const abort = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      void searchCatalog(text, source, abort.signal).then((found) => {
        if (abort.signal.aborted) return;
        setResult(found ?? "failed");
        setSearching(false);
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, source, attempt]);

  const answer = result === "failed" ? null : result;
  return {
    found: answer && !isEmpty(answer) ? answer : null,
    none: answer && isEmpty(answer) ? answer : null,
    failed: result === "failed",
    searching,
    retry: () => setAttempt((n) => n + 1),
  };
}
