import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ getSiteUrl: () => "https://housesync.co.uk" }));

import { inAppPath } from "./pushPath";
import { safeNextPath } from "./safeRedirect";

describe("where a tapped notification goes", () => {
  it("turns a full address into the page the app will open", () => {
    expect(inAppPath("https://housesync.co.uk/housemates")).toBe("/housemates");
    expect(inAppPath("https://housesync.co.uk/bills?in=h1#bill-2")).toBe("/bills?in=h1#bill-2");
    expect(inAppPath("https://housesync.co.uk")).toBe("/");
    expect(inAppPath("/chores")).toBe("/chores");
    expect(inAppPath(undefined)).toBeUndefined();
  });

  it("never makes another site's address openable", () => {
    for (const url of ["https://evil.example/housemates", "https://housesync.co.uk.evil.example/x", "http://housesync.co.uk/x", "//evil.example", "javascript:alert(1)"])
      expect(safeNextPath(inAppPath(url), "")).toBe("");
    // A path that would leave the site stays refused after the change.
    expect(safeNextPath(inAppPath("https://housesync.co.uk//evil.example"), "")).toBe("");
  });
});
