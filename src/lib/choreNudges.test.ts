import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: { ids: string[]; payload: { title: string; body: string; url?: string }; pref?: string }[] = [];
vi.mock("@/lib/push", () => ({
  sendPushToUsers: vi.fn(async (ids: string[], payload: { title: string; body: string }, pref?: string) => {
    sent.push({ ids, payload, pref });
  }),
}));

import { runChoreRota } from "./choreNudges";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Just enough of the supabase-js client for runChoreRota, over arrays.
function fakeDb(tables: Record<string, any[]>, opts: { rpcError?: string; rpcReply?: any; failMembers?: boolean } = {}) {
  const rpcCalls: { fn: string; args: any }[] = [];
  const db = {
    rpc(fn: string, args: any) {
      rpcCalls.push({ fn, args });
      return Promise.resolve(
        opts.rpcError
          ? { data: null, error: { message: opts.rpcError } }
          : { data: opts.rpcReply ?? { passed: 2, closed: 0, more: false }, error: null },
      );
    },
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let lim = Infinity;
      const b: any = {
        select: () => b,
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), b),
        not: (c: string, op: string, v: unknown) => ((rows = op === "is" && v === null ? rows.filter((r) => r[c] != null) : rows), b),
        gt: (c: string, v: string) => ((rows = rows.filter((r) => r[c] > v)), b),
        in: (c: string, vs: unknown[]) => ((rows = rows.filter((r) => vs.includes(r[c]))), b),
        order: (c: string) => ((rows = rows.sort((x, y) => String(x[c]).localeCompare(String(y[c])))), b),
        limit: (n: number) => ((lim = n), b),
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          if (table === "house_members" && opts.failMembers) {
            return Promise.resolve({ data: null, error: { message: "boom" } }).then(resolve, reject);
          }
          return Promise.resolve({ data: rows.slice(0, lim), error: null }).then(resolve, reject);
        },
      };
      return b;
    },
  };
  return { db: db as any, rpcCalls };
}

const TODAY = "2026-12-22";
const tables = () => ({
  chores: [
    { id: "c1", house_id: "h1", title: "Take the bins out", assigned_to: "priya", due_date: TODAY, status: "todo" },
    { id: "c2", house_id: "h1", title: "Clean the bathroom", assigned_to: "priya", due_date: TODAY, status: "todo" },
    { id: "c3", house_id: "h1", title: "Hoover the lounge", assigned_to: "sam", due_date: TODAY, status: "todo" },
    // Not today, already done, or nobody's: no push
    { id: "c4", house_id: "h1", title: "Recycling", assigned_to: "jess", due_date: "2026-12-23", status: "todo" },
    { id: "c5", house_id: "h1", title: "Mop", assigned_to: "jess", due_date: TODAY, status: "done" },
    { id: "c6", house_id: "h1", title: "Windows", assigned_to: null, due_date: TODAY, status: "todo" },
    // Assigned to someone who has since left the house: no push
    { id: "c7", house_id: "h1", title: "Oven", assigned_to: "gone", due_date: TODAY, status: "todo" },
    // Another house
    { id: "c8", house_id: "h2", title: "Bins", assigned_to: "kim", due_date: TODAY, status: "todo" },
  ],
  house_members: [
    { house_id: "h1", user_id: "jess" },
    { house_id: "h1", user_id: "priya" },
    { house_id: "h1", user_id: "sam" },
    { house_id: "h2", user_id: "kim" },
  ],
});

beforeEach(() => {
  sent.length = 0;
});

describe("runChoreRota", () => {
  it("passes missed turns on with the app's rules, before the reminders", async () => {
    const { db, rpcCalls } = fakeDb(tables());
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(rpcCalls).toEqual([
      {
        fn: "pass_missed_chores",
        args: { p_today: TODAY, p_grace: { weekly: 3, fortnightly: 3, monthly: 7 }, p_max_misses: 3, p_stale_days: 30 },
      },
    ]);
    expect(res.passed).toBe(2);
    expect(res.errors).toEqual([]);
  });

  it("sends each person ONE private push for today's chores, behind the Chores switch", async () => {
    const { db } = fakeDb(tables());
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(res.reminded).toBe(3);
    const byUser = Object.fromEntries(sent.map((s) => [s.ids.join(), s]));
    expect(Object.keys(byUser).sort()).toEqual(["kim", "priya", "sam"]);
    expect(sent.every((s) => s.ids.length === 1 && s.pref === "notify_push_chore")).toBe(true);
    expect(byUser.priya.payload.title).toBe("2 chores for you today");
    expect(byUser.priya.payload.body).toBe("Take the bins out and Clean the bathroom. Tap to tick them off once they're done.");
    expect(byUser.sam.payload.title).toBe("Your chore today: Hoover the lounge");
    expect(byUser.sam.payload.url).toBe("/chores");
  });

  it("still sends the reminders when passing on fails, and says so", async () => {
    const { db } = fakeDb(tables(), { rpcError: "function missing" });
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(res.passed).toBe(0);
    expect(res.reminded).toBe(3);
    expect(res.errors).toEqual(["chore rota: function missing"]);
  });

  it("reports a run that couldn't pass everything on", async () => {
    const { db } = fakeDb(tables(), { rpcReply: { passed: 5000, closed: 0, more: true } });
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(res.errors[0]).toMatch(/the rest move on tomorrow/);
  });

  it("reports turns that couldn't move on", async () => {
    const { db } = fakeDb(tables(), { rpcReply: { passed: 3, closed: 0, failed: 2, first_error: "boom", more: false } });
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(res.passed).toBe(3);
    expect(res.errors).toEqual(["chore rota: 2 turn(s) couldn't move on, tried again tomorrow (boom)"]);
  });

  it("never guesses who is in a house: no member list, no push", async () => {
    const { db } = fakeDb(tables(), { failMembers: true });
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(res.reminded).toBe(0);
    expect(sent).toEqual([]);
    expect(res.errors[0]).toMatch(/members read failed/);
  });

  it("starts nobody new after the deadline and counts who was left", async () => {
    const { db } = fakeDb(tables());
    const res = await runChoreRota(db, TODAY, Date.now() - 1);
    expect(res.reminded).toBe(0);
    expect(res.deferred).toBe(3);
    expect(res.errors).toEqual(["chore reminders: 3 not sent today (time budget)"]);
  });

  it("does nothing more when no chore is due today", async () => {
    const { db } = fakeDb({ chores: [], house_members: [] });
    const res = await runChoreRota(db, TODAY, Date.now() + 60_000);
    expect(res).toEqual({ passed: 2, reminded: 0, deferred: 0, errors: [] });
  });
});
