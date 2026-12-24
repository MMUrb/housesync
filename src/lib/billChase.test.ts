import { describe, expect, it } from "vitest";
import { billChasePushes, oweWords, type BillChase } from "./billChase";
import { fakeLedgerDb, house, settlement, share } from "./moneyCheck.fixtures";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const opts = { siteUrl: "https://x.test", today: "2026-12-24", nameOf: cap };
const chase = (o: Partial<BillChase> = {}): BillChase => ({
  houseId: "h1", billId: "b1", billTitle: "Rent", cycleId: "rent", cycleDue: "2027-01-01", payer: "sam", currency: "GBP",
  members: ["sam", "adam", "priya"], ...o,
});

describe("billChasePushes, itemised", () => {
  const h = house("h1", "itemised");
  it("reminds each person who hasn't paid, with their own amount, exactly as before", async () => {
    const { db } = fakeLedgerDb({
      houses: [h],
      shares: [
        share({ id: "1", expense: "rent", house: h, payer: "sam", user: "adam", amount: 300 }),
        share({ id: "2", expense: "rent", house: h, payer: "sam", user: "adam", amount: 150 }), // the rest of a part payment
        share({ id: "3", expense: "rent", house: h, payer: "sam", user: "priya", amount: 450, status: "paid" }),
        share({ id: "4", expense: "rent", house: h, payer: "sam", user: "gone", amount: 450 }), // left the house
      ],
    });
    const { pushes, asked, errors } = await billChasePushes(db, [chase()], opts);
    expect(errors).toEqual([]);
    expect(asked.size).toBe(0);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].to).toBe("adam");
    expect(pushes[0].payload.title).toMatch(/^Rent is due /);
    expect(pushes[0].payload).toMatchObject({
      body: "Your £450.00 to Sam is still unpaid.",
      url: "https://x.test/bills",
      tag: "hs-bill-b1-2027-01-01",
    });
  });
});

describe("billChasePushes, simplified", () => {
  const h = house("h1", "simplified");
  const rent = [
    share({ id: "1", expense: "rent", house: h, payer: "sam", user: "adam", amount: 450 }),
    share({ id: "2", expense: "rent", house: h, payer: "sam", user: "priya", amount: 450 }),
  ];

  it("leaves out someone who has paid, confirmed or not", async () => {
    for (const status of ["pending", "confirmed"] as const) {
      const { db } = fakeLedgerDb({
        houses: [h],
        shares: rent,
        settlements: [settlement({ id: "p", house_id: "h1", from_user: "adam", to_user: "sam", amount: 450, status })],
      });
      const { pushes } = await billChasePushes(db, [chase()], opts);
      expect(pushes.map((p) => p.to)).toEqual(["priya"]);
    }
  });

  it("says what the House tab says, and sends people there to pay", async () => {
    const shares = [...rent, share({ id: "3", expense: "shop", house: h, payer: "sam", user: "adam", amount: 12, created_at: "2026-12-02T10:00:00Z" })];
    const { pushes, asked } = await billChasePushes(fakeLedgerDb({ houses: [h], shares }).db, [chase()], opts);
    const adam = pushes.find((p) => p.to === "adam")!.payload;
    expect(adam.body).toBe("You still owe Sam £462.00. Tap to settle up.");
    expect(adam.url).toBe("https://x.test/housemates");
    expect(asked).toEqual(new Set(["h1|adam", "h1|priya"]));
  });

  it("two bills due means one reminder, not the same total twice", async () => {
    const shares = [...rent, share({ id: "3", expense: "wifi", house: h, payer: "sam", user: "adam", amount: 8 })];
    const { pushes } = await billChasePushes(
      fakeLedgerDb({ houses: [h], shares }).db,
      [chase(), chase({ billId: "b2", billTitle: "Wi-Fi", cycleId: "wifi" })],
      opts,
    );
    const adam = pushes.filter((p) => p.to === "adam");
    expect(adam).toHaveLength(1);
    expect(adam[0].payload.title).toBe("2 bills are due soon");
    expect(adam[0].payload.body).toBe("You still owe Sam £458.00. Tap to settle up.");
  });

  it("sends nothing when the house can't be read", async () => {
    const { pushes, errors } = await billChasePushes(fakeLedgerDb({ houses: [h], shares: rent, fail: ["settlements"] }).db, [chase()], opts);
    expect(pushes).toEqual([]);
    expect(errors).toHaveLength(1);
  });

  it("reads nothing when there's nothing to chase", async () => {
    const { db, reads } = fakeLedgerDb({ houses: [h], shares: rent });
    expect((await billChasePushes(db, [], opts)).pushes).toEqual([]);
    expect(reads).toEqual([]);
  });
});

describe("oweWords", () => {
  it("names one or two people, and adds up three or more", () => {
    expect(oweWords([{ to: "sam", amount: 12 }], "GBP", cap)).toBe("Sam £12.00");
    expect(oweWords([{ to: "sam", amount: 12 }, { to: "priya", amount: 4.5 }], "GBP", cap)).toBe("Sam £12.00 and Priya £4.50");
    expect(oweWords([{ to: "sam", amount: 0.1 }, { to: "priya", amount: 0.2 }, { to: "jo", amount: 3 }], "GBP", cap)).toBe("3 housemates £3.30 in total");
  });
});
