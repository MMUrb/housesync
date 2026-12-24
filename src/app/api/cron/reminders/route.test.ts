import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type Tables } from "@/lib/fakeDb.fixtures";
import { buildPlan, netCents } from "@/lib/settle";

// The whole daily job, on a made-up house: who hears about money, and what
// they're told. The point of every test here: nobody who has paid is asked.

/* eslint-disable @typescript-eslint/no-explicit-any */

let db: any;
let T: Tables;
let pushes: { to: string; title: string; body: string; pref?: string }[] = [];
let mails: { to: string; subject: string }[] = [];

vi.mock("@/lib/supabase/admin", () => ({ isAdminConfigured: true, createAdminClient: () => db }));
vi.mock("@/lib/push", () => ({
  sendPushToUsers: async (ids: string[], p: { title: string; body: string }, pref?: string) => {
    const s = T.account_settings.find((x) => x.user_id === ids[0]);
    if (!pref || s?.[pref] !== false) pushes.push({ to: ids[0], title: p.title, body: p.body, pref });
  },
}));
vi.mock("@/lib/email", () => ({
  isEmailConfigured: true,
  sendEmail: async (m: { to: string; subject: string }) => void mails.push({ to: m.to, subject: m.subject }),
  emailLayout: (s: string) => s,
  escapeHtml: (s: string) => s,
}));
vi.mock("@/lib/errorLog", () => ({ logError: async () => {} }));
vi.mock("@/lib/choreNudges", () => ({ runChoreRota: async () => ({ passed: 0, reminded: 0, deferred: 0, errors: [] }) }));

import { GET } from "./route";

const THURSDAY = "2026-12-24";
const MONDAY = "2026-12-28";

async function runJob() {
  pushes = [];
  mails = [];
  db = fakeDb(T, { rpc: () => ({ data: { status: "stale" }, error: null }) }).db;
  const res = await GET(new Request("http://localhost", { headers: { authorization: "Bearer test" } }));
  const body = await res.json();
  expect(body.errors ?? []).toEqual([]);
}

let n = 0;
const id = () => String(++n).padStart(8, "0");

function newHouse(mode: "simplified" | "itemised", people: string[]) {
  T = {
    houses: [{ id: "H", name: "Flat 4", currency: "GBP", settle_mode: mode }],
    expenses: [],
    expense_splits: [],
    settlements: [],
    house_members: people.map((p) => ({ id: id(), house_id: "H", user_id: p, joined_at: "2026-09-01T00:00:00Z" })),
    profiles: people.map((p) => ({ id: p, name: p, email: `${p}@test`, last_active_at: `${THURSDAY}T00:00:00Z` })),
    account_settings: [],
    recurring_bills: [],
    bill_splits: [],
    messages: [],
  };
}
function expense(key: string, by: string, added: string, shares: Record<string, number>, more: Record<string, unknown> = {}) {
  T.expenses.push({ id: key, house_id: "H", title: key, paid_by: by, created_by: by, created_at: `${added}T10:00:00Z`, date: added, ...more });
  for (const [who, amount] of Object.entries(shares))
    T.expense_splits.push({ id: id(), expense_id: key, user_id: who, amount_owed: amount, status: "unpaid" });
}
/** A bill already requested, due `due`, with a reminder on the day. */
function requestedBill(title: string, by: string, due: string, shares: Record<string, number>) {
  T.recurring_bills.push({
    id: title, house_id: "H", title, amount: 100, frequency: "monthly", next_due_date: "2027-01-25",
    paid_by: by, created_by: by, reminder_enabled: true, reminder_days: [7, 0], active: true,
  });
  T.house_members.forEach((m, i) =>
    T.bill_splits.push({ id: id(), bill_id: title, user_id: m.user_id, share_type: "amount", value: i ? 0 : 100 }),
  );
  expense(`${title}-cycle`, by, "2026-12-17", shares, { bill_id: title, auto_cycle: true, cycle_due: due });
}
const pay = (from: string, to: string, amount: number, status = "confirmed") =>
  T.settlements.push({ id: id(), house_id: "H", from_user: from, to_user: to, amount, status, absorbed: false });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "test");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${THURSDAY}T08:00:00Z`));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("a Simplified house", () => {
  it("says nothing to someone who has paid, on the bill's day and on Monday", async () => {
    for (const day of [THURSDAY, MONDAY]) {
      vi.setSystemTime(new Date(`${day}T08:00:00Z`));
      newHouse("simplified", ["Sam", "Adam"]);
      requestedBill("Rent", "Sam", day, { Adam: 450 });
      expense("Shop", "Sam", "2026-12-17", { Adam: 12 }, { nudge_on: day });
      pay("Adam", "Sam", 462, "pending");
      await runJob();
      expect({ day, pushes, mails }).toEqual({ day, pushes: [], mails: [] });
    }
  });

  it("asks once for one total when a bill and a nudge land on the same day", async () => {
    newHouse("simplified", ["Sam", "Adam"]);
    requestedBill("Rent", "Sam", THURSDAY, { Adam: 450 });
    expense("Shop", "Sam", "2026-12-17", { Adam: 12 }, { nudge_on: THURSDAY });
    await runJob();
    expect(pushes).toEqual([
      { to: "Adam", title: "Rent is due today", body: "You still owe Sam £462.00. Tap to settle up.", pref: "notify_push_bill" },
    ]);
  });

  it("still nudges someone who has bill reminders switched off", async () => {
    newHouse("simplified", ["Sam", "Adam"]);
    T.account_settings.push({ user_id: "Adam", notify_push_bill: false });
    requestedBill("Rent", "Sam", THURSDAY, { Adam: 450 });
    expense("Shop", "Sam", "2026-12-17", { Adam: 12 }, { nudge_on: THURSDAY });
    await runJob();
    expect(pushes.map((p) => [p.to, p.pref])).toEqual([["Adam", "notify_push_paid"]]);
    expect(pushes[0].body).toContain("£462.00");
  });

  it("doesn't say the rent is due to someone who only has something older left", async () => {
    newHouse("simplified", ["Sam", "Adam"]);
    expense("Shop", "Sam", "2026-12-01", { Adam: 12 });
    requestedBill("Rent", "Sam", THURSDAY, { Adam: 450 });
    pay("Adam", "Sam", 450);
    await runJob();
    expect(pushes).toEqual([
      { to: "Adam", title: "Still to settle up", body: "You still owe Sam £12.00. Tap to settle up.", pref: "notify_push_bill" },
    ]);
  });

  it("still names the rent when they've only paid part, or are owed a little themselves", async () => {
    newHouse("simplified", ["Sam", "Adam"]);
    requestedBill("Rent", "Sam", THURSDAY, { Adam: 450 });
    pay("Adam", "Sam", 10);
    await runJob();
    expect(pushes.map((p) => [p.title, p.body])).toEqual([["Rent is due today", "You still owe Sam £440.00. Tap to settle up."]]);

    newHouse("simplified", ["Sam", "Adam", "Priya"]);
    expense("Milk", "Adam", "2026-12-20", { Priya: 2 });
    requestedBill("Rent", "Sam", THURSDAY, { Adam: 450 });
    await runJob();
    expect(pushes.map((p) => [p.to, p.title, p.body])).toEqual([["Adam", "Rent is due today", "You still owe Sam £448.00. Tap to settle up."]]);
  });

  it("only ever asks people who owe, once, for what the House tab says", async () => {
    let asked = 0;
    let silent = 0;
    for (let seed = 1; seed <= 250; seed++) {
      let s = seed;
      const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const day = rnd() < 0.4 ? MONDAY : THURSDAY;
      vi.setSystemTime(new Date(`${day}T08:00:00Z`));
      const people = ["Sam", "Adam", "Priya", "Jo"].slice(0, 2 + Math.floor(rnd() * 3));
      newHouse("simplified", people);
      const anyone = () => people[Math.floor(rnd() * people.length)];
      const split = (by: string) =>
        Object.fromEntries(people.filter((p) => p !== by && rnd() < 0.8).map((p) => [p, Math.floor(rnd() * 9000 + 1) / 100]));
      for (let e = 0; e < 6; e++) {
        const by = anyone();
        const added = `2026-12-${String(1 + Math.floor(rnd() * 20)).padStart(2, "0")}`;
        expense(`e${e}`, by, added, split(by), { nudge_on: rnd() < 0.5 ? day : null });
      }
      for (const title of ["Rent", "Wi-Fi"]) {
        const by = anyone();
        requestedBill(title, by, day, split(by));
      }
      const plan = () => buildPlan(netCents(T.expenses as any, T.expense_splits as any, T.settlements as any));
      const everyonePaid = rnd() < 0.4;
      for (const t of plan()) {
        const part = Math.max(0.01, Math.round(t.amount * rnd() * 100) / 100);
        if (everyonePaid || rnd() < 0.4) pay(t.from, t.to, everyonePaid ? t.amount : part, rnd() < 0.5 ? "pending" : "confirmed");
      }
      const owes = new Map<string, number>();
      for (const t of plan()) owes.set(t.from, (owes.get(t.from) ?? 0) + Math.round(t.amount * 100));

      await runJob();
      const money = pushes.filter((p) => p.pref !== "notify_push_away");
      expect(new Set(money.map((p) => p.to)).size, `seed ${seed}`).toBe(money.length);
      for (const p of money) {
        const said = [...p.body.matchAll(/£([\d,]+\.\d\d)/g)].reduce((t, m) => t + Math.round(Number(m[1].replace(/,/g, "")) * 100), 0);
        expect(said, `seed ${seed}: ${p.to} ${p.body}`).toBe(owes.get(p.to));
      }
      for (const m of mails) {
        const c = owes.get(m.to.replace("@test", "")) ?? 0;
        expect(m.subject.replace(/,/g, ""), `seed ${seed}`).toContain((c / 100).toFixed(2));
      }
      asked += money.length + mails.length;
      if (everyonePaid) {
        expect(money.length + mails.length, `seed ${seed}`).toBe(0);
        silent++;
      }
    }
    expect(asked).toBeGreaterThan(100);
    expect(silent).toBeGreaterThan(50);
  }, 60_000);
});

describe("someone who's been away a week", () => {
  it("is asked to check a payment that's waiting, not told it's still owed", async () => {
    for (const mode of ["itemised", "simplified"] as const) {
      newHouse(mode, ["Sam", "Adam"]);
      T.profiles.find((p) => p.id === "Adam")!.last_active_at = "2026-12-17T12:00:00Z";
      expense("Shop", "Adam", "2026-12-01", { Sam: 40 });
      if (mode === "itemised") T.expense_splits[0].status = "paid";
      else pay("Sam", "Adam", 40, "pending");
      await runJob();
      expect(pushes.map((p) => [p.to, p.body])).toEqual([["Adam", "£40.00 is waiting for you to confirm. Tap to check it's arrived."]]);
    }
  });
});

describe("an Itemised house", () => {
  it("reminds about the bill by name, and leaves out anyone who has marked it paid", async () => {
    newHouse("itemised", ["Sam", "Adam", "Priya"]);
    requestedBill("Rent", "Sam", THURSDAY, { Adam: 450, Priya: 450 });
    T.expense_splits.find((s) => s.user_id === "Priya")!.status = "paid";
    await runJob();
    expect(pushes).toEqual([
      { to: "Adam", title: "Rent is due today", body: "Your £450.00 to Sam is still unpaid.", pref: "notify_push_bill" },
    ]);
  });

  it("doesn't email someone on Monday about money they've already sent", async () => {
    vi.setSystemTime(new Date(`${MONDAY}T08:00:00Z`));
    newHouse("itemised", ["Sam", "Adam", "Priya"]);
    expense("Shop", "Sam", "2026-12-20", { Adam: 40, Priya: 15 });
    T.expense_splits.find((s) => s.user_id === "Adam")!.status = "paid";
    await runJob();
    expect(mails).toEqual([{ to: "Priya@test", subject: "You owe £15.00 in Flat 4" }]);
  });
});
