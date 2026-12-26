// Test data and a small stand-in for the database, shared by the reminder
// tests. Only imported by *.test.ts files.

import { fakeDb } from "./fakeDb.fixtures";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type TestHouse = { id: string; currency: string; settle_mode: "itemised" | "simplified" };

export const house = (id: string, settle_mode: TestHouse["settle_mode"], currency = "GBP"): TestHouse => ({
  id,
  currency,
  settle_mode,
});

/** One expense_splits row, with its expense and house embedded like PostgREST. */
export function share(o: {
  id: string;
  expense: string;
  house: TestHouse;
  payer: string | null;
  user: string;
  amount: number;
  status?: "unpaid" | "paid" | "confirmed";
  created_at?: string;
  nudge_on?: string | null;
  paid_at?: string | null;
}) {
  return {
    id: o.id,
    expense_id: o.expense,
    user_id: o.user,
    amount_owed: o.amount,
    status: o.status ?? "unpaid",
    paid_at: o.paid_at ?? null,
    expenses: {
      id: o.expense,
      house_id: o.house.id,
      paid_by: o.payer,
      created_at: o.created_at ?? "2026-12-01T10:00:00Z",
      nudge_on: o.nudge_on ?? null,
    },
  };
}

export const settlement = (o: {
  id: string;
  house_id: string;
  from_user: string;
  to_user: string;
  amount: number;
  status?: "pending" | "confirmed";
  absorbed?: boolean;
}) => ({
  status: "pending" as "pending" | "confirmed",
  absorbed: false,
  created_at: "2026-12-02T10:00:00Z",
  confirmed_at: null,
  ...o,
});

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The strict stand-in database (fakeDb.fixtures.ts), filled from share() rows. */
export function fakeLedgerDb(data: { houses: TestHouse[]; shares: any[]; settlements?: any[]; fail?: string[]; notLiving?: string[] }) {
  const people = new Set<string>();
  const living = new Set<string>(); // "house|person": everybody on a cost, bar notLiving
  const expenses = new Map<string, any>();
  for (const s of data.shares) {
    for (const who of [s.user_id, s.expenses.paid_by]) {
      if (!who) continue;
      people.add(who);
      if (!data.notLiving?.includes(who)) living.add(`${s.expenses.house_id}|${who}`);
    }
    expenses.set(s.expenses.id, s.expenses);
  }
  return fakeDb(
    {
      houses: data.houses,
      expenses: [...expenses.values()],
      expense_splits: data.shares,
      settlements: data.settlements ?? [],
      house_members: [...living].map((k, i) => ({ id: `m${i}`, house_id: k.split("|")[0], user_id: k.split("|")[1], role: "member", joined_at: "2026-09-01T00:00:00Z" })),
      profiles: [...people].map((id) => ({ id, name: cap(id) })),
    },
    { fail: data.fail },
  );
}
