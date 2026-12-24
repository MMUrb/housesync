import { describe, expect, it } from "vitest";
import { loadLedgers, netForReminder, shareStillOpen, stillToPay, waitingOnConfirm, type HouseLedger, type OpenShare } from "./moneyCheck";
import { fakeLedgerDb, house, settlement, share } from "./moneyCheck.fixtures";

const s = (
  id: string,
  expense_id: string,
  paid_by: string | null,
  user_id: string,
  amount_owed: number,
  day = 1,
  status: OpenShare["status"] = "unpaid",
): OpenShare => ({ id, expense_id, paid_by, user_id, amount_owed, status, created_at: `2026-12-${String(day).padStart(2, "0")}T10:00:00+00:00` });
const pay = (from_user: string, to_user: string, amount: number, status: "pending" | "confirmed" = "confirmed") => ({
  from_user, to_user, amount, status, absorbed: false,
});
const simplified = (shares: OpenShare[], payments: HouseLedger["payments"] = []): HouseLedger => ({ mode: "simplified", shares, payments });
const itemised = (shares: OpenShare[]): HouseLedger => ({ mode: "itemised", shares, payments: [] });

describe("stillToPay", () => {
  it("itemised: adds up unpaid shares per person, and leaves out ones marked paid", () => {
    const l = itemised([
      s("1", "e1", "sam", "adam", 10.1),
      s("2", "e2", "sam", "adam", 0.2),
      s("3", "e3", "priya", "adam", 30),
      s("4", "e4", "sam", "adam", 99, 1, "paid"),
      s("5", "e5", "adam", "sam", 50), // the other way round
      s("6", "e6", null, "adam", 5), // payer's account is gone
    ]);
    expect(stillToPay(l, "adam")).toEqual([{ to: "priya", amount: 30 }, { to: "sam", amount: 10.3 }]);
  });

  it("simplified: is the plan the House tab shows, less what's been paid", () => {
    const shares = [s("1", "e1", "sam", "adam", 20), s("2", "e2", "priya", "adam", 5)];
    expect(stillToPay(simplified(shares), "adam")).toEqual([{ to: "sam", amount: 20 }, { to: "priya", amount: 5 }]);
    expect(stillToPay(simplified(shares, [pay("adam", "sam", 20, "pending"), pay("adam", "priya", 5)]), "adam")).toEqual([]);
  });
});

describe("shareStillOpen, simplified", () => {
  const shares = [s("1", "old", "sam", "adam", 12, 1), s("2", "new", "sam", "adam", 30, 9)];

  it("a payment clears the oldest first", () => {
    const l = simplified(shares, [pay("adam", "sam", 12)]);
    expect(shareStillOpen(l, "adam", "old")).toBe(false);
    expect(shareStillOpen(l, "adam", "new")).toBe(true);
  });

  it("a payment short by a penny leaves it open", () => {
    const l = simplified(shares, [pay("adam", "sam", 11.99)]);
    expect(shareStillOpen(l, "adam", "old")).toBe(true);
  });

  it("being owed money by others counts towards it", () => {
    const l = simplified([s("1", "old", "sam", "adam", 12, 1), s("2", "adams", "adam", "priya", 12, 5)]);
    expect(shareStillOpen(l, "adam", "old")).toBe(false);
  });

  it("goes by when it was added, so a bill dated ahead isn't chased for a later shop", () => {
    const l = simplified([s("1", "rent", "sam", "adam", 450, 1), s("2", "shop", "sam", "adam", 30, 3)], [pay("adam", "sam", 450)]);
    expect(shareStillOpen(l, "adam", "rent")).toBe(false);
    expect(shareStillOpen(l, "adam", "shop")).toBe(true);
  });

  it("counts every part of a split-up share, and is false for someone not on it", () => {
    const l = simplified([s("1", "e", "sam", "adam", 5), s("2", "e", "sam", "adam", 7)], [pay("adam", "sam", 11)]);
    expect(shareStillOpen(l, "adam", "e")).toBe(true);
    expect(shareStillOpen(l, "sam", "e")).toBe(false);
    expect(shareStillOpen(l, "adam", "other")).toBe(false);
  });
});

describe("netForReminder", () => {
  it("itemised: leaves out what they've marked paid", () => {
    expect(netForReminder(itemised([s("1", "e1", "sam", "adam", 24.5, 1, "paid")]), "adam")).toBe(0);
    expect(
      netForReminder(itemised([s("1", "e1", "sam", "adam", 24.5, 1, "paid"), s("2", "e2", "sam", "adam", 6)]), "adam"),
    ).toBe(-6);
  });

  it("itemised: doesn't tell the other person they're still owed it", () => {
    expect(netForReminder(itemised([s("1", "e1", "sam", "adam", 24.5, 1, "paid")]), "sam")).toBe(0);
    expect(netForReminder(itemised([s("1", "e1", "sam", "adam", 24.5)]), "sam")).toBe(24.5);
  });

  it("someone else's unconfirmed payment never makes a person owe more", () => {
    const l = itemised([s("1", "e1", "sam", "adam", 20), s("2", "e2", "adam", "priya", 20, 1, "paid")]);
    expect(netForReminder(l, "adam")).toBe(0);
  });
});

describe("random houses", () => {
  // A small repeatable random number generator, so a failure can be re-run.
  const rng = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const make = (seed: number) => {
    const r = rng(seed);
    const people = Array.from({ length: 2 + Math.floor(r() * 7) }, (_, i) => `p${i}`);
    const shares: OpenShare[] = [];
    for (let e = 0; e < 1 + Math.floor(r() * 12); e++) {
      const payer = people[Math.floor(r() * people.length)];
      for (const u of people) if (r() < 0.7) shares.push(s(`${e}-${u}`, `e${e}`, payer, u, 1 + Math.floor(r() * 20000) / 100, 1 + Math.floor(r() * 28)));
    }
    // Same day for every share of one expense, like the real thing.
    const day = new Map<string, string>();
    for (const x of shares) x.created_at = day.get(x.expense_id) ?? (day.set(x.expense_id, x.created_at), x.created_at);
    return { r, people, shares, expenses: [...new Set(shares.map((x) => x.expense_id))] };
  };

  it("simplified: once everyone pays what they're shown, nobody is chased about anything", () => {
    for (let seed = 1; seed <= 800; seed++) {
      const { r, people, shares, expenses } = make(seed);
      const l = simplified(shares);
      const payments = people.flatMap((p) => stillToPay(l, p).map((t) => pay(p, t.to, t.amount, r() < 0.5 ? "pending" : "confirmed")));
      const after = simplified(shares, payments);
      for (const p of people) {
        expect(stillToPay(after, p), `seed ${seed}`).toEqual([]);
        expect(netForReminder(after, p), `seed ${seed}`).toBe(0);
        for (const e of expenses) expect(shareStillOpen(after, p, e), `seed ${seed}`).toBe(false);
      }
    }
  }, 30_000);

  it("simplified: someone who owes always has a share open, and nobody else does", () => {
    for (let seed = 1; seed <= 800; seed++) {
      const { r, people, shares, expenses } = make(seed);
      const l0 = simplified(shares);
      const some = people.flatMap((p) => (r() < 0.5 ? stillToPay(l0, p).map((t) => pay(p, t.to, Math.max(0.01, Math.round(t.amount * r() * 100) / 100))) : []));
      const l = simplified(shares, some);
      for (const p of people) {
        const owes = stillToPay(l, p).length > 0;
        expect(owes, `seed ${seed}`).toBe(netForReminder(l, p) < 0);
        expect(expenses.some((e) => shareStillOpen(l, p, e)), `seed ${seed} ${p}`).toBe(owes);
      }
    }
  }, 30_000);
});

describe("loadLedgers", () => {
  const h1 = house("h1", "simplified");
  const h2 = house("h2", "itemised");
  const data = {
    houses: [h1, h2],
    shares: [
      share({ id: "s1", expense: "e1", house: h1, payer: "sam", user: "adam", amount: 12 }),
      share({ id: "s2", expense: "e1", house: h1, payer: "sam", user: "priya", amount: 12, status: "confirmed" }),
      share({ id: "s3", expense: "e2", house: h2, payer: "kim", user: "jo", amount: 4 }),
    ],
    settlements: [
      settlement({ id: "p1", house_id: "h1", from_user: "adam", to_user: "sam", amount: 5 }),
      settlement({ id: "p2", house_id: "h1", from_user: "adam", to_user: "sam", amount: 7, status: "confirmed", absorbed: true }),
    ],
  };

  it("reads each house's open shares and live payments, and nothing settled", async () => {
    const { ledgers, errors } = await loadLedgers(fakeLedgerDb(data).db, ["h1", "h2", "h1"]);
    expect(errors).toEqual([]);
    expect(ledgers.get("h1")).toMatchObject({ mode: "simplified", shares: [{ id: "s1", paid_by: "sam" }], payments: [{ id: "p1", amount: 5 }] });
    expect(ledgers.get("h2")).toMatchObject({ mode: "itemised", shares: [{ id: "s3" }], payments: [] });
  }, 30_000);

  it.each(["houses", "expense_splits", "settlements"])("leaves the houses out, and says so, when %s can't be read", async (table) => {
    const { ledgers, errors } = await loadLedgers(fakeLedgerDb({ ...data, fail: [table] }).db, ["h1", "h2"]);
    expect(ledgers.size).toBe(0);
    expect(errors).toEqual(["money check: 2 house(s) not read: boom"]);
  }, 30_000);

  it("leaves out a house that settled up while it was being read", async () => {
    // The sweep lands after the shares are read: the payment has gone, and the
    // shares we hold still say "unpaid".
    const { db } = fakeLedgerDb(data);
    let reads = 0;
    const racing = {
      from(table: string) {
        if (table === "settlements" && ++reads === 2) data.settlements[0].absorbed = true;
        return db.from(table);
      },
    };
    const { ledgers, errors } = await loadLedgers(racing as unknown as typeof db, ["h1", "h2"]);
    data.settlements[0].absorbed = false;
    expect([...ledgers.keys()]).toEqual(["h2"]);
    expect(errors[0]).toContain("h1 settled up while being read");
  }, 30_000);
});

describe("loadLedgers reads everything", () => {
  it("past the first page, and whether a payment is waiting on a confirm", async () => {
    const h = house("h1", "simplified");
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: Array.from({ length: 1203 }, (_, i) =>
        share({ id: String(i).padStart(5, "0"), expense: `e${i}`, house: h, payer: "sam", user: "adam", amount: 1 }),
      ),
      settlements: [settlement({ id: "p1", house_id: "h1", from_user: "adam", to_user: "sam", amount: 3 })],
    });
    const { ledgers, errors } = await loadLedgers(db, ["h1"]);
    expect(errors).toEqual([]);
    expect(stillToPay(ledgers.get("h1")!, "adam")).toEqual([{ to: "sam", amount: 1200 }]);
    expect(waitingOnConfirm(ledgers.get("h1")!, "sam")).toBe(3);
  });
});
