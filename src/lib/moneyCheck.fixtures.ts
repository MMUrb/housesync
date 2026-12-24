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
export function fakeLedgerDb(data: { houses: TestHouse[]; shares: any[]; settlements?: any[]; fail?: string[] }) {
  const people = new Set<string>();
  const expenses = new Map<string, any>();
  for (const s of data.shares) {
    people.add(s.user_id);
    if (s.expenses.paid_by) people.add(s.expenses.paid_by);
    expenses.set(s.expenses.id, s.expenses);
  }
  return fakeDb(
    {
      houses: data.houses,
      expenses: [...expenses.values()],
      expense_splits: data.shares,
      settlements: data.settlements ?? [],
      profiles: [...people].map((id) => ({ id, name: cap(id) })),
    },
    { fail: data.fail },
  );
}
