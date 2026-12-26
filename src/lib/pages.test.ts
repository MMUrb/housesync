import { describe, expect, it } from "vitest";
import { everyRow, PAGE_ROWS } from "./pages";

const table = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(6, "0") }));
const reader = (rows: { id: string }[]) => {
  const asked: (string | null)[] = [];
  const page = async (after: string | null) => {
    asked.push(after);
    return { data: rows.filter((r) => after === null || r.id > after).slice(0, PAGE_ROWS), error: null };
  };
  return { page, asked };
};

describe("everyRow", () => {
  it("asks once for a normal house", async () => {
    const { page, asked } = reader(table(40));
    expect(await everyRow(page)).toHaveLength(40);
    expect(asked).toEqual([null]);
  });

  it("gets every share past the database's 1,000 row limit, once each", async () => {
    for (const n of [999, 1000, 1001, 2500]) {
      const rows = await everyRow(reader(table(n)).page);
      expect(rows).toHaveLength(n);
      expect(new Set(rows.map((r) => r.id)).size).toBe(n);
    }
  });

  it("fails rather than answer with half a list", async () => {
    const good = reader(table(1500)).page;
    const page = async (after: string | null) => (after ? { data: null, error: { message: "timed out" } } : good(after));
    await expect(everyRow(page)).rejects.toThrow("timed out");
  });
});
