import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { errorText, NO_ANSWER } from "./errorText";

const client = (fetch: typeof globalThis.fetch) => createClient("http://localhost:9", "key", { global: { fetch } });

describe("errorText", () => {
  it("reads what the database library really gives back", async () => {
    const refused = client(async () => new Response(JSON.stringify({ code: "P0001", message: "pay_more_than_owed" }), { status: 400 }));
    expect(errorText((await refused.rpc("x")).error)).toBe("pay_more_than_owed");
    const noSignal = client(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(errorText((await noSignal.rpc("x")).error)).toBe("Couldn't reach HouseSync. Check your signal and try again.");
  });
  it("knows a lost connection however the phone puts it", () => {
    for (const m of ["Load failed", "TypeError: The network connection was lost.", "The Internet connection appears to be offline.", "The operation was aborted.", "Timed out"])
      expect(errorText({ message: m })).toBe(NO_ANSWER);
  });
  it("never shows an object, and says nothing when there's nothing to say", () => {
    expect(errorText(new Error("no"))).toBe("no");
    for (const x of [null, undefined, {}, { message: 4 }, 7]) expect(errorText(x)).toBe("");
  });
});
