import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: { ids: string[]; payload: { title: string; body: string }; pref?: string }[] = [];
vi.mock("@/lib/push", () => ({
  sendPushToUsers: vi.fn(async (ids: string[], payload: { title: string; body: string }, pref?: string) => {
    sent.push({ ids, payload, pref });
  }),
}));

import { runNudges } from "./nudges";
import { fakeLedgerDb, house, share, settlement } from "./moneyCheck.fixtures";

const today = new Date().toISOString().slice(0, 10);

beforeEach(() => {
  sent.length = 0;
});

describe("runNudges, itemised house", () => {
  it("reminds someone about an unpaid share", async () => {
    const h = house("h1", "itemised");
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: [share({ id: "s1", expense: "e1", house: h, payer: "sam", user: "adam", amount: 12, nudge_on: today })],
    });
    const res = await runNudges(db);
    expect(res).toEqual({ nudged: 1, errors: [] });
    expect(sent[0].ids).toEqual(["adam"]);
    expect(sent[0].payload.body).toContain("£12.00 to Sam");
  });
});

describe("runNudges, simplified house", () => {
  const h = house("h1", "simplified");

  it("says nothing to someone who has already paid", async () => {
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: [
        share({ id: "s1", expense: "e1", house: h, payer: "sam", user: "adam", amount: 12, nudge_on: today }),
        share({ id: "s2", expense: "e1", house: h, payer: "sam", user: "priya", amount: 12, nudge_on: today }),
      ],
      settlements: [settlement({ id: "p1", house_id: "h1", from_user: "adam", to_user: "sam", amount: 12, status: "confirmed" })],
    });
    const res = await runNudges(db);
    expect(res.errors).toEqual([]);
    expect(sent.map((s) => s.ids[0])).toEqual(["priya"]);
  });

  it("says the House tab's total once, even with two shares due today", async () => {
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: [
        share({ id: "s1", expense: "e1", house: h, payer: "sam", user: "adam", amount: 12, nudge_on: today }),
        share({ id: "s2", expense: "e2", house: h, payer: "sam", user: "adam", amount: 8, nudge_on: today }),
        share({ id: "s3", expense: "e3", house: h, payer: "sam", user: "adam", amount: 5 }),
      ],
    });
    await runNudges(db);
    expect(sent).toHaveLength(1);
    expect(sent[0].payload.body).toBe("Your £25.00 to Sam is still waiting. Two taps and it's gone.");
  });

  it("stays quiet about yesterday's shop once last week's is paid", async () => {
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: [
        share({ id: "s1", expense: "e1", house: h, payer: "sam", user: "adam", amount: 12, nudge_on: today }),
        share({ id: "s2", expense: "e2", house: h, payer: "sam", user: "adam", amount: 30, created_at: "2026-12-09T10:00:00Z" }),
      ],
      settlements: [settlement({ id: "p1", house_id: "h1", from_user: "adam", to_user: "sam", amount: 12 })],
    });
    await runNudges(db);
    expect(sent).toEqual([]);
  });

  it("doesn't repeat a total a bill reminder already gave today", async () => {
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: [share({ id: "s1", expense: "e1", house: h, payer: "sam", user: "adam", amount: 12, nudge_on: today })],
    });
    await runNudges(db, new Set(["h1|adam"]));
    expect(sent).toEqual([]);
  });

  it("a house that can't be read gets no reminder, and other houses still do", async () => {
    const other = house("h2", "itemised");
    const { db } = fakeLedgerDb({
      houses: [h, other],
      shares: [
        share({ id: "s1", expense: "e1", house: h, payer: "sam", user: "adam", amount: 12, nudge_on: today }),
        share({ id: "s2", expense: "e2", house: other, payer: "kim", user: "jo", amount: 3, nudge_on: today }),
      ],
      fail: ["settlements"],
    });
    const res = await runNudges(db);
    expect(sent.map((s) => s.ids[0])).toEqual(["jo"]);
    expect(res.errors).toHaveLength(1);
  });
});
