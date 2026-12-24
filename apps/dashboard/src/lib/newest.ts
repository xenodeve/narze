/**
 * Requests for one thing whose answers may cross (#210): an answer counts unless one that was asked for later
 * already did. A change made here counts too, so that nothing read before it can undo it on the screen.
 */
export function newest() {
  let asked = 0;
  let counted = 0;
  return {
    ask: () => ++asked,
    counts(ask: number): boolean {
      if (ask < counted) return false;
      counted = ask;
      return true;
    },
  };
}

/**
 * Reads of one thing that the server also sends news of (#212). What a read answers may be older than news that
 * came while it was on its way, so it comes back with that news, to be put on top.
 */
export function readsWithNews<News>() {
  const order = newest();
  let last = 0;
  let onTheWay = 0;
  let news: { after: number; item: News }[] = [];
  return {
    tell(item: News): void {
      if (onTheWay > 0) news.push({ after: last, item });
    },
    /** Null when a later read already answered. A read that throws counts for nothing. */
    async read<T>(get: () => Promise<T>): Promise<{ found: T; since: News[] } | null> {
      const ask = order.ask();
      last = ask;
      onTheWay += 1;
      try {
        const found = await get();
        return order.counts(ask) ? { found, since: news.filter((n) => n.after >= ask).map((n) => n.item) } : null;
      } finally {
        onTheWay -= 1;
        if (onTheWay === 0) news = [];
      }
    },
  };
}
