import type { PushPayload } from "@/lib/push";
import { addDaysISO, daysBetweenISO } from "@/lib/recurrence";
import type { Chore, MemberWithProfile } from "@/lib/types";

// The chore rota's rules, in one place. The daily job passes them to the
// database (pass_missed_chores, migration 0059), and the Chores page uses
// them to say what will happen to a late turn, so the two can't disagree.

/** Days a turn stays open after its due date before it passes to the next person. */
export const GRACE_DAYS: Record<string, number> = { weekly: 3, fortnightly: 3, monthly: 7 };
/** After this many misses in a row the chore waits until someone ticks or edits it. */
export const MAX_MISSES = 3;
/** A turn later than this is left alone rather than revived by surprise. */
export const STALE_DAYS = 30;
/** The daily job (vercel.json, "0 8 * * *") runs at this hour, UTC. */
export const ROTA_RUN_HOUR_UTC = 8;

/** The UTC day of the daily job's next run: a late turn can't pass on before it. */
export function nextRotaRun(now: Date): string {
  const today = now.toISOString().slice(0, 10);
  return now.getUTCHours() < ROTA_RUN_HOUR_UTC ? today : addDaysISO(today, 1);
}

/**
 * Who the rota hands a turn to: members in the order they joined (the order
 * the database uses too). Nobody assigned stays nobody; someone who has left
 * hands over to the first member.
 */
export function nextAssignee(members: MemberWithProfile[], current: string | null): string | null {
  if (members.length === 0) return null;
  if (!current) return null;
  const idx = members.findIndex((m) => m.user_id === current);
  if (idx < 0) return members[0].user_id;
  return members[(idx + 1) % members.length].user_id;
}

type RotaChore = Pick<Chore, "repeat" | "due_date" | "status"> & {
  missed_in_a_row?: number | null;
  created_at?: string | null;
};

/**
 * What happens next to a late repeating turn: the day it passes on, "paused"
 * when the daily job will leave it alone, or null when it isn't a late
 * repeating turn at all. Mirrors pass_missed_chores (migration 0060): the
 * grace days run from the due date, or from the day the turn was created
 * (UTC) if that was later. `nextRun` (see nextRotaRun) is the earliest day
 * it can actually happen.
 */
export function passesOn(chore: RotaChore, today: string, nextRun: string = today): string | "paused" | null {
  if (chore.status !== "todo" || chore.repeat === "once" || !chore.due_date) return null;
  if (chore.due_date >= today) return null;
  if ((chore.missed_in_a_row ?? 0) >= MAX_MISSES) return "paused";
  if (daysBetweenISO(chore.due_date, today) > STALE_DAYS) return "paused";
  const created = chore.created_at ? chore.created_at.slice(0, 10) : "";
  const start = created > chore.due_date ? created : chore.due_date;
  const day = addDaysISO(start, GRACE_DAYS[chore.repeat] ?? 3);
  return day < nextRun ? nextRun : day;
}

const clip = (s: string, n = 60) => {
  const t = s.trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** The one private push someone gets on the morning their chores are due. */
export function composeChorePush(titles: string[]): PushPayload {
  const list = [...new Set(titles.map((t) => clip(t)).filter(Boolean))];
  const base = { url: "/chores", tag: "hs-chore-today" };
  if (list.length <= 1) {
    return {
      ...base,
      title: `Your chore today: ${list[0] ?? "check the rota"}`,
      body: "Tap to tick it off once it's done.",
    };
  }
  const named =
    list.length === 2
      ? `${list[0]} and ${list[1]}`
      : list.length === 3
        ? `${list[0]}, ${list[1]} and ${list[2]}`
        : `${list[0]}, ${list[1]} and ${list.length - 2} more`;
  return {
    ...base,
    title: `${list.length} chores for you today`,
    body: `${named}. Tap to tick them off once they're done.`,
  };
}
