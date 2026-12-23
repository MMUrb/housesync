import { describe, expect, it } from "vitest";
import { hideInviteCode } from "./hideInviteCode";

const CODE = "a1b2c3d4e5f60718";

describe("hideInviteCode", () => {
  it("keeps only the first four characters of a code", () => {
    expect(hideInviteCode(`/house/join/${CODE}`)).toBe("/house/join/a1b2***");
    expect(hideInviteCode(`https://housesync.co.uk/house/join/${CODE}?x=1#y`)).toBe(
      "https://housesync.co.uk/house/join/a1b2***?x=1#y",
    );
  });

  it("finds it inside a sign-in address and inside a longer message", () => {
    expect(hideInviteCode(`/login?next=%2Fhouse%2Fjoin%2F${CODE}&mode=signup`)).toBe(
      "/login?next=%2Fhouse%2Fjoin%2Fa1b2***&mode=signup",
    );
    expect(hideInviteCode(`Failed at /house/join/${CODE.toUpperCase()}: boom`)).toBe(
      "Failed at /house/join/A1B2***: boom",
    );
  });

  it("leaves every other address alone", () => {
    for (const p of ["/", "/housemates", "/house/create", "/house/invite", "/house/join/", "/house/join/[code]"]) {
      expect(hideInviteCode(p)).toBe(p);
    }
  });
});
