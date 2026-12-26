/** The database answers with 1,000 rows at most, and says nothing when there are more. */
export const PAGE_ROWS = 1000;

/**
 * Every row, a page at a time. `page` must order by id and, when given one,
 * start after it: rows added halfway through are then neither missed nor
 * read twice. Throws if any page fails: an error screen is better than a
 * balance worked out from half a list.
 */
export async function everyRow<T extends { id: string }>(
  page: (after: string | null) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  size: number = PAGE_ROWS,
): Promise<T[]> {
  const rows: T[] = [];
  let after: string | null = null;
  for (;;) {
    const { data, error } = await page(after);
    if (error) throw new Error(error.message);
    const got = (data ?? []) as T[];
    rows.push(...got);
    if (got.length < size) return rows;
    after = got[got.length - 1].id;
  }
}
