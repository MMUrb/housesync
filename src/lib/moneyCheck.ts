import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlan, netCents } from "@/lib/settle";
import type { Expense, ExpenseSplit, Settlement, SettleMode } from "@/lib/types";

// The one check every automatic money reminder goes through before it's sent:
// does this person still have something to pay?
//
// A share's own status can't answer that on its own:
// - in a Simplified house a payment is a row in `settlements`, and every share
//   stays "unpaid" until the whole house reaches zero, so somebody who has
//   paid everything still has unpaid shares;
// - in an Itemised house a share marked "paid" is waiting on the other
//   person's confirm. The payer has done their bit.
// So money already on its way is never asked for again, in either mode.
//
// If a house's records can't be read, its reminders are skipped and logged: a
// missed reminder is better than chasing someone who has paid.

/** An open (not confirmed) share, with the expense facts the check needs. */
export type OpenShare = Pick<ExpenseSplit, "id" | "expense_id" | "user_id" | "amount_owed" | "status"> & {
  paid_by: string | null;
  created_at: string;
};
type Payment = Pick<Settlement, "from_user" | "to_user" | "amount" | "status" | "absorbed">;
export type HouseLedger = { mode: SettleMode; shares: OpenShare[]; payments: Payment[] };
export type ToPay = { to: string; amount: number };

const cents = (n: number | string) => Math.round(Number(n) * 100);

function nets(l: HouseLedger): Record<string, number> {
  return netCents(
    l.shares.map((s) => ({ id: s.expense_id, paid_by: s.paid_by })) as Expense[],
    l.shares as unknown as ExpenseSplit[],
    l.payments as Settlement[],
  );
}

/**
 * Who this person still has to pay, and how much, exactly as the House tab
 * shows it: the fewest-payments plan in a Simplified house, their unpaid
 * shares added up per person in an Itemised one. Biggest first.
 */
export function stillToPay(l: HouseLedger, userId: string): ToPay[] {
  if (l.mode === "simplified") {
    return buildPlan(nets(l))
      .filter((t) => t.from === userId && t.amount > 0)
      .map((t) => ({ to: t.to, amount: t.amount }))
      .sort((a, b) => b.amount - a.amount);
  }
  const owed = new Map<string, number>();
  for (const s of l.shares) {
    if (s.status !== "unpaid" || s.user_id !== userId || !s.paid_by || s.paid_by === userId) continue;
    owed.set(s.paid_by, (owed.get(s.paid_by) ?? 0) + cents(s.amount_owed));
  }
  return [...owed]
    .filter(([, c]) => c > 0)
    .map(([to, c]) => ({ to, amount: c / 100 }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Is this person's share of this expense still unpaid?
 *
 * A payment in a Simplified house isn't tied to an expense, so it's taken to
 * clear the oldest first (by when each was added). The share is still open
 * only if they owe more than everything added after it: someone who paid up
 * last week isn't chased about last week's shop because of yesterday's.
 */
export function shareStillOpen(l: HouseLedger, userId: string, expenseId: string): boolean {
  const mine = l.shares.filter((s) => s.user_id === userId && s.paid_by && s.paid_by !== userId);
  const target = mine.filter((s) => s.expense_id === expenseId);
  if (l.mode !== "simplified") return target.some((s) => s.status === "unpaid" && cents(s.amount_owed) > 0);
  if (target.length === 0) return false;
  const { created_at: when } = target[0];
  const addedAfter = mine
    .filter((s) => s.created_at > when || (s.created_at === when && s.expense_id > expenseId))
    .reduce((t, s) => t + cents(s.amount_owed), 0);
  return -(nets(l)[userId] ?? 0) > addedAfter;
}

/**
 * This person's overall position in the house for a reminder: negative means
 * they owe. Shares marked paid but not confirmed yet don't count against
 * whoever paid them, so nobody is told they owe money they've already sent.
 * Someone who is owed isn't told it's still owed either. (Someone who owes
 * overall and has money waiting on their own confirm still has it counted for
 * them, so they're told less than the House tab says, never more.)
 */
export function netForReminder(l: HouseLedger, userId: string): number {
  const net = nets(l)[userId] ?? 0;
  let sent = 0;
  let coming = 0;
  for (const s of l.shares) {
    if (s.status !== "paid" || !s.paid_by || s.paid_by === s.user_id) continue;
    if (s.user_id === userId) sent += cents(s.amount_owed);
    if (s.paid_by === userId) coming += cents(s.amount_owed);
  }
  if (net < 0) return Math.min(0, net + sent) / 100;
  return Math.max(0, net - coming) / 100;
}

const PAGE = 500;
const CHUNK = 50;

/** Payments to this person that are waiting for them to confirm. */
export function waitingOnConfirm(l: HouseLedger, userId: string): number {
  let c = 0;
  for (const s of l.shares) if (s.status === "paid" && s.paid_by === userId && s.user_id !== userId) c += cents(s.amount_owed);
  for (const p of l.payments) if (p.status === "pending" && p.to_user === userId) c += cents(p.amount);
  return c / 100;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

async function readAll(
  build: (after: string | null) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<any[]> {
  const rows: any[] = [];
  let after: string | null = null;
  for (let i = 0; i < 2000; i++) {
    const { data, error } = await build(after);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as { id: string }[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
    after = page[page.length - 1].id;
  }
  throw new Error("pagination limit reached");
}

/**
 * Everything still open in these houses. A house whose records couldn't be
 * read is missing from the map and named in `errors`: send it nothing.
 */
export async function loadLedgers(
  db: SupabaseClient,
  houseIds: string[],
): Promise<{ ledgers: Map<string, HouseLedger>; errors: string[] }> {
  const ledgers = new Map<string, HouseLedger>();
  const errors: string[] = [];
  const ids = [...new Set(houseIds)];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const readPayments = () =>
      readAll((after) => {
        let q = db
          .from("settlements")
          .select("id, house_id, from_user, to_user, amount, status, absorbed")
          .in("house_id", part)
          .eq("absorbed", false)
          .order("id", { ascending: true })
          .limit(PAGE);
        if (after) q = q.gt("id", after);
        return q;
      });
    try {
      // Someone may be paying while we read. Payments are read on both sides
      // of the shares: a new one simply counts, but one that has gone means
      // the house may just have settled up (the sweep confirms the shares and
      // absorbs the payments together), so our shares are out of date.
      const [{ data: houses, error }, before] = await Promise.all([
        db.from("houses").select("id, settle_mode").in("id", part),
        readPayments(),
      ]);
      if (error) throw new Error(error.message);
      const shares = await readAll((after) => {
        let q = db
          .from("expense_splits")
          .select("id, expense_id, user_id, amount_owed, status, expenses!inner(house_id, paid_by, created_at)")
          .in("expenses.house_id", part)
          .neq("status", "confirmed")
          .order("id", { ascending: true })
          .limit(PAGE);
        if (after) q = q.gt("id", after);
        return q;
      });
      const payments = await readPayments();
      const stillThere = new Set(payments.map((p) => p.id));
      const settling = new Set(before.filter((p) => !stillThere.has(p.id)).map((p) => p.house_id));
      const found = new Map<string, HouseLedger>();
      for (const h of (houses ?? []) as any[]) {
        found.set(h.id, { mode: h.settle_mode === "simplified" ? "simplified" : "itemised", shares: [], payments: [] });
      }
      for (const s of shares) {
        found.get(s.expenses.house_id)?.shares.push({
          id: s.id,
          expense_id: s.expense_id,
          user_id: s.user_id,
          amount_owed: Number(s.amount_owed),
          status: s.status,
          paid_by: s.expenses.paid_by,
          created_at: s.expenses.created_at,
        });
      }
      for (const p of payments) found.get(p.house_id)?.payments.push({ ...p, amount: Number(p.amount) });
      for (const [id, l] of found) {
        if (settling.has(id)) errors.push(`money check: house ${id} settled up while being read, no reminders today`);
        else ledgers.set(id, l);
      }
    } catch (e) {
      errors.push(`money check: ${part.length} house(s) not read: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  return { ledgers, errors };
}
