import { describe, expect, it } from "vitest";
import { composeChorePush, GRACE_DAYS, MAX_MISSES, nextAssignee, nextRotaRun, passesOn, STALE_DAYS } from "./choreRota";
import type { MemberWithProfile } from "./types";

const member = (user_id: string): MemberWithProfile =>
  ({ id: `m-${user_id}`, house_id: "h", user_id, role: "member", move_in_date: null, move_out_date: null, joined_at: "", profile: null }) as MemberWithProfile;
const house = ["jess", "adam", "priya", "sam"].map(member);
const todo = (due_date: string | null, repeat: "once" | "weekly" | "fortnightly" | "monthly" = "weekly", missed_in_a_row = 0) => ({
  status: "todo" as const,
  repeat,
  due_date,
  missed_in_a_row,
});

describe("nextAssignee", () => {
  it("goes round the house in joining order", () => {
    expect(nextAssignee(house, "jess")).toBe("adam");
    expect(nextAssignee(house, "sam")).toBe("jess");
  });
  it("keeps 'Anyone' as 'Anyone' and hands a leaver's turn to the first member", () => {
    expect(nextAssignee(house, null)).toBeNull();
    expect(nextAssignee(house, "gone")).toBe("jess");
    expect(nextAssignee([], "jess")).toBeNull();
  });
});

describe("passesOn", () => {
  const today = "2026-12-17";
  it("says when a late weekly turn passes on: 3 days after it was due", () => {
    expect(passesOn(todo("2026-12-15"), today)).toBe("2026-12-18");
    expect(passesOn(todo("2026-12-14"), today)).toBe("2026-12-17");
  });
  it("gives monthly chores a week", () => {
    expect(GRACE_DAYS.monthly).toBe(7);
    expect(passesOn(todo("2026-12-15", "monthly"), today)).toBe("2026-12-22");
  });
  it("never says a day in the past (the job runs each morning)", () => {
    expect(passesOn(todo("2026-12-01"), today)).toBe(today);
  });
  it("is paused after three misses in a row", () => {
    expect(MAX_MISSES).toBe(3);
    expect(passesOn(todo("2026-12-15", "weekly", 2), today)).toBe("2026-12-18");
    expect(passesOn(todo("2026-12-15", "weekly", 3), today)).toBe("paused");
  });
  it("is paused when more than 30 days late, the same line the job draws", () => {
    expect(STALE_DAYS).toBe(30);
    expect(passesOn(todo("2026-11-17"), today)).toBe(today); // exactly 30 days: still passes
    expect(passesOn(todo("2026-11-16"), today)).toBe("paused");
  });
  it("says nothing for turns that aren't late repeating ones", () => {
    expect(passesOn(todo("2026-12-17"), today)).toBeNull();
    expect(passesOn(todo("2026-12-20"), today)).toBeNull();
    expect(passesOn(todo("2026-12-01", "once"), today)).toBeNull();
    expect(passesOn(todo(null), today)).toBeNull();
    expect(passesOn({ ...todo("2026-12-01"), status: "done" }, today)).toBeNull();
  });
  it("gives a turn created already late its full grace from the day it was created", () => {
    const bornLate = { ...todo("2026-12-07"), created_at: "2026-12-16T19:30:00.000+00:00" };
    expect(passesOn(bornLate, today)).toBe("2026-12-19");
    const normal = { ...todo("2026-12-15"), created_at: "2026-12-08T08:00:00.000+00:00" };
    expect(passesOn(normal, today)).toBe("2026-12-18");
  });
  it("never says a day before the job's next run", () => {
    // Late turns already past their day, seen after this morning's run.
    expect(passesOn(todo("2026-12-01"), today, "2026-12-18")).toBe("2026-12-18");
    expect(passesOn(todo("2026-12-15"), today, "2026-12-18")).toBe("2026-12-18");
    expect(passesOn(todo("2026-12-14"), today, "2026-12-17")).toBe("2026-12-17");
  });
  it("treats rows from before the migration as no misses", () => {
    expect(passesOn({ status: "todo", repeat: "weekly", due_date: "2026-12-15" }, today)).toBe("2026-12-18");
  });
});

describe("nextRotaRun", () => {
  it("is today before 08:00 UTC and tomorrow after", () => {
    expect(nextRotaRun(new Date("2026-12-17T07:59:00Z"))).toBe("2026-12-17");
    expect(nextRotaRun(new Date("2026-12-17T08:00:00Z"))).toBe("2026-12-18");
    // 00:30 in UK summer time is still the previous UTC day, after its run.
    expect(nextRotaRun(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
  });
});

describe("composeChorePush", () => {
  it("names a single chore in the title", () => {
    expect(composeChorePush(["Take the bins out"])).toEqual({
      title: "Your chore today: Take the bins out",
      body: "Tap to tick it off once it's done.",
      url: "/chores",
      tag: "hs-chore-today",
    });
  });
  it("lists two or three", () => {
    expect(composeChorePush(["Bins", "Bathroom"]).body).toBe("Bins and Bathroom. Tap to tick them off once they're done.");
    const three = composeChorePush(["Bins", "Bathroom", "Hoovering"]);
    expect(three.title).toBe("3 chores for you today");
    expect(three.body).toBe("Bins, Bathroom and Hoovering. Tap to tick them off once they're done.");
  });
  it("keeps a long list short", () => {
    expect(composeChorePush(["A", "B", "C", "D", "E"]).body).toBe("A, B and 3 more. Tap to tick them off once they're done.");
  });
  it("counts the same chore once and trims very long names", () => {
    expect(composeChorePush(["Bins", "Bins "]).title).toBe("Your chore today: Bins");
    const long = composeChorePush(["x".repeat(100)]).title;
    expect(long.length).toBeLessThan(85);
    expect(long.endsWith("…")).toBe(true);
  });
});
