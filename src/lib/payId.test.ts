import { describe, expect, it } from "vitest";
import { payId } from "./payId";

const row = (id: string, from_user = "me", to_user = "alex") => ({ id, from_user, to_user });
const id = (rows: ReturnType<typeof row>[], secret = "s") => payId("h1", "me", "alex", rows, secret);

describe("payId", () => {
  it("is a real uuid", () => {
    expect(id([])).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
  it("stays the same until the payment is on the page, in any order", () => {
    expect(id([row("a"), row("b")])).toBe(id([row("b"), row("a")]));
    const first = id([]);
    expect(id([row(first)])).not.toBe(first);
  });
  it("comes back after Undo, and never repeats one that's saved", () => {
    const first = id([]);
    const second = id([row(first)]);
    expect(id([])).toBe(first);
    // The first is undone while the second stays: a new id, not either of them.
    expect([first, second]).not.toContain(id([row(second)]));
  });
  it("isn't changed by anybody else's payments", () => {
    expect(id([row("x", "sam", "alex"), row("y", "me", "priya"), row("z", "alex", "me")])).toBe(id([]));
  });
  it("differs by house, person and secret", () => {
    const all = [id([]), payId("h2", "me", "alex", [], "s"), payId("h1", "me", "priya", [], "s"), payId("h1", "alex", "me", [], "s"), id([], "t")];
    expect(new Set(all).size).toBe(5);
  });
});
