import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INVITE_DAYS, inviteMessage, inviteUrl, readInvite } from "./invites";

describe("invite links", () => {
  it("promises the same number of days the database gives", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/0065_week_long_invites.sql"),
      "utf8",
    );
    const days = Number(/v_days int := (\d+);/.exec(sql)?.[1]);
    expect(days).toBe(INVITE_DAYS);
  });

  it("names the house, and puts no time limit in a message people may read late", () => {
    expect(inviteMessage("The Burrow")).toContain('"The Burrow"');
    expect(inviteMessage()).toContain("our house");
    expect(inviteMessage("The Burrow")).not.toMatch(/minute|hour|day|expire/i);
  });

  it("points at the join page", () => {
    expect(inviteUrl("a1b2c3d4e5f6")).toMatch(/\/house\/join\/a1b2c3d4e5f6$/);
  });

  it("reads the database's answer, and treats anything else as no link", () => {
    expect(readInvite({ code: "a1", expires_at: "2026-12-30T23:59:59Z", ttl_seconds: 60 })).toEqual({
      code: "a1",
      expiresAt: "2026-12-30T23:59:59Z",
      ttlSeconds: 60,
    });
    for (const bad of [null, undefined, {}, { code: "a1" }, { code: "a1", expires_at: "x" }]) {
      expect(readInvite(bad)).toBeNull();
    }
  });
});
