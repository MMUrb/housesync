import { createHmac } from "node:crypto";

// The id a Simplified payment will be saved under, worked out on the server and
// handed to the "I've paid" button.
//
// It stays the same until that payment shows up on the page, so a screen that's
// out of date (another tab, a second phone, a refresh that hasn't landed) can
// only send the same id again, and the database refuses to save it twice. Undo
// takes the payment away, which brings the old id back, so paying again works.
//
// Scrambled with a server secret: housemates can see each other's payment ids,
// and nobody should be able to work out, and use up, somebody else's next one.
export function payId(
  houseId: string,
  from: string,
  to: string,
  settlements: { id: string; from_user: string; to_user: string }[],
  secret: string = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
): string {
  const already = settlements
    .filter((s) => s.from_user === from && s.to_user === to)
    .map((s) => s.id)
    .sort();
  const x = createHmac("sha256", secret).update(["pay", houseId, from, to, ...already].join("|")).digest("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
