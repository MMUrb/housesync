import type { SupabaseClient } from "@supabase/supabase-js";
import type { PushPayload } from "@/lib/push";
import { formatMoney, relativeDay } from "@/lib/format";
import { loadLedgers, shareStillOpen, stillToPay } from "@/lib/moneyCheck";

// "Rent is due tomorrow. Your £450.00 to Sam is still unpaid." The reminders
// that follow a bill HouseSync has already requested, on its later reminder
// days, to whoever hasn't paid yet. The daily job sends them.

export type BillChase = {
  houseId: string;
  billId: string;
  billTitle: string;
  cycleId: string; // the expense the bill created
  cycleDue: string;
  payer: string;
  currency: string;
  members: string[];
};
export type ChasePush = { to: string; payload: PushPayload; label: string };

/** "house|person", for one person's position in one house. */
export const chaseKey = (houseId: string, userId: string) => `${houseId}|${userId}`;

/** "Sam £12.00", "Sam £12.00 and Priya £4.50", or a total for three or more. */
export function oweWords(
  toPay: { to: string; amount: number }[],
  currency: string,
  nameOf: (id: string) => string,
): string {
  if (toPay.length > 2) {
    const total = toPay.reduce((t, p) => t + Math.round(p.amount * 100), 0) / 100;
    return `${toPay.length} housemates ${formatMoney(total, currency)} in total`;
  }
  return toPay.map((p) => `${nameOf(p.to)} ${formatMoney(p.amount, currency)}`).join(" and ");
}

/**
 * Who to remind about these bills, and what to say.
 *
 * In a Simplified house people pay one amount to clear everything, often to
 * somebody other than the bill's payer. So the reminder says what the House
 * tab says, and somebody with two bills due hears about it once, not twice
 * with the same total. `asked` names who that covers today.
 */
export async function billChasePushes(
  db: SupabaseClient,
  chases: BillChase[],
  opts: { siteUrl: string; today: string; nameOf: (id: string) => string },
): Promise<{ pushes: ChasePush[]; asked: Set<string>; errors: string[] }> {
  const pushes: ChasePush[] = [];
  const asked = new Set<string>();
  if (chases.length === 0) return { pushes, asked, errors: [] };
  const { ledgers, errors } = await loadLedgers(db, chases.map((c) => c.houseId));

  const together = new Map<string, { userId: string; chases: BillChase[] }>();
  for (const c of chases) {
    const ledger = ledgers.get(c.houseId);
    if (!ledger) continue; // not read: already in errors
    const people = new Set(ledger.shares.filter((s) => s.expense_id === c.cycleId).map((s) => s.user_id));
    for (const uid of people) {
      if (uid === c.payer || !c.members.includes(uid)) continue;
      if (!shareStillOpen(ledger, uid, c.cycleId)) continue;
      if (ledger.mode === "simplified") {
        const key = chaseKey(c.houseId, uid);
        const entry = together.get(key) ?? { userId: uid, chases: [] };
        entry.chases.push(c);
        together.set(key, entry);
        continue;
      }
      // Part payments leave several rows per person: one push, added up.
      const owed =
        ledger.shares
          .filter((s) => s.expense_id === c.cycleId && s.user_id === uid && s.status === "unpaid")
          .reduce((t, s) => t + Math.round(Number(s.amount_owed) * 100), 0) / 100;
      pushes.push({
        to: uid,
        payload: {
          title: `${c.billTitle} is due ${relativeDay(c.cycleDue)}`,
          body: `Your ${formatMoney(owed, c.currency)} to ${opts.nameOf(c.payer)} is still unpaid.`,
          url: `${opts.siteUrl}/bills`,
          tag: `hs-bill-${c.billId}-${c.cycleDue}`,
        },
        label: `chase push ${c.billId}`,
      });
    }
  }

  for (const [key, { userId, chases: due }] of together) {
    const first = due[0];
    const toPay = stillToPay(ledgers.get(first.houseId)!, userId);
    if (toPay.length === 0) continue;
    asked.add(key);
    // They've paid at least what these bills come to and still owe less than
    // them, so it's something else that's left: "Rent is due today" would read
    // as if the rent never arrived.
    const ledger = ledgers.get(first.houseId)!;
    const shares = ledger.shares.filter((s) => s.user_id === userId);
    const billed = due.reduce(
      (t, c) => t + shares.filter((s) => s.expense_id === c.cycleId).reduce((u, s) => u + Math.round(s.amount_owed * 100), 0),
      0,
    );
    const paid = ledger.payments.filter((p) => p.from_user === userId).reduce((t, p) => t + Math.round(p.amount * 100), 0);
    const owed = toPay.reduce((t, p) => t + Math.round(p.amount * 100), 0);
    const somethingElse = paid >= billed && owed < billed;
    pushes.push({
      to: userId,
      payload: {
        title: somethingElse
          ? "Still to settle up"
          : due.length === 1
            ? `${first.billTitle} is due ${relativeDay(first.cycleDue)}`
            : `${due.length} bills are due soon`,
        body: `You still owe ${oweWords(toPay, first.currency, opts.nameOf)}. Tap to settle up.`,
        url: `${opts.siteUrl}/housemates`,
        tag:
          due.length === 1
            ? `hs-bill-${first.billId}-${first.cycleDue}`
            : `hs-bills-${first.houseId}-${opts.today}`,
      },
      label: `chase push ${due.map((c) => c.billId).join("+")}`,
    });
  }
  return { pushes, asked, errors };
}
