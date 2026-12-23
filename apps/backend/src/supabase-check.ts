/** Throws a Supabase error with what was being done, so a failed read is never an empty answer. */
export const check = (what: string, error: { message: string } | null): void => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

const PAGE = 1000;
/**
 * Every row of a read that can be longer than PostgREST's `max_rows` (1000) per request: a playlist
 * holds up to 5000 tracks, a session has no limit. `page` must sort, or pages overlap.
 */
export async function allRows<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    check(what, error);
    rows.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}
