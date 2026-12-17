import type { SupabaseClient } from "@supabase/supabase-js";
import { sendPushToUsers } from "@/lib/push";
import { GRACE_DAYS, MAX_MISSES, STALE_DAYS, composeChorePush } from "@/lib/choreRota";

// The chore rota's daily step, run from the reminders cron:
// 1. Missed turns move on. One database call (pass_missed_chores, migration
//    0059) closes every repeating turn still open past its grace days and
//    starts the next person's turn on the next scheduled date, with each turn
//    locked, so a tick at the same moment can't make a second next turn.
// 2. Everyone with a chore due today gets ONE private push listing them,
//    behind their "Chores" switch (notify_push_chore). Nobody else is told
//    anything, and nobody is ever told about someone else's missed turn.
// Like the other day-keyed pushes, running the cron twice in one day would
// send the reminders twice (the passing-on itself is safe to repeat), so
// never trigger it by hand in production.

const PAGE = 500;
const CHUNK = 100;
const CONCURRENCY = 4;

/* eslint-disable @typescript-eslint/no-explicit-any */

async function readAllPages(
  build: (after: string | null) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<any[]> {
  const rows: any[] = [];
  let after: string | null = null;
  for (let i = 0; i < 2000; i++) {
    const { data, error } = await build(after);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as { id: string }[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
    after = page[page.length - 1].id;
  }
  throw new Error("pagination limit reached");
}

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export type ChoreRotaResult = { passed: number; reminded: number; deferred: number; errors: string[] };

/**
 * `today` is the UTC calendar day of the run (yyyy-mm-dd). Nobody new is
 * pushed after `deadline` (ms epoch); anyone left over is counted in
 * `deferred` and logged, because tomorrow their chore is no longer "today".
 */
export async function runChoreRota(db: SupabaseClient, today: string, deadline: number): Promise<ChoreRotaResult> {
  const errors: string[] = [];

  // 1. Missed turns move on. Done before the reminders, so a turn that
  //    passes onto today's date is in today's push.
  let passed = 0;
  const { data: res, error: passErr } = await db.rpc("pass_missed_chores", {
    p_today: today,
    p_grace: GRACE_DAYS,
    p_max_misses: MAX_MISSES,
    p_stale_days: STALE_DAYS,
  });
  if (passErr) {
    errors.push(`chore rota: ${passErr.message}`);
  } else {
    passed = Number((res as any)?.passed ?? 0);
    const failed = Number((res as any)?.failed ?? 0);
    if (failed > 0) {
      errors.push(`chore rota: ${failed} turn(s) couldn't move on, tried again tomorrow (${(res as any)?.first_error ?? "no detail"})`);
    }
    if ((res as any)?.more) errors.push("chore rota: more late turns than one run takes, the rest move on tomorrow");
  }

  // 2. Who has a chore due today. Only people still in that chore's house.
  let due: { id: string; house_id: string; title: string; assigned_to: string }[];
  try {
    due = await readAllPages((after) => {
      let q = db
        .from("chores")
        .select("id, house_id, title, assigned_to")
        .eq("status", "todo")
        .eq("due_date", today)
        .not("assigned_to", "is", null)
        .order("id", { ascending: true })
        .limit(PAGE);
      if (after) q = q.gt("id", after);
      return q;
    });
  } catch (e) {
    errors.push(`chore reminders: ${e instanceof Error ? e.message : "read failed"}`);
    return { passed, reminded: 0, deferred: 0, errors };
  }
  if (due.length === 0) return { passed, reminded: 0, deferred: 0, errors };

  const members = new Set<string>(); // `${house_id}:${user_id}`
  for (const part of chunks([...new Set(due.map((c) => c.house_id))], CHUNK)) {
    const { data, error } = await db.from("house_members").select("house_id, user_id").in("house_id", part);
    if (error) {
      // Never guess who is still in the house: those houses wait a day.
      errors.push(`chore reminders: members read failed: ${error.message}`);
      continue;
    }
    for (const m of (data ?? []) as any[]) members.add(`${m.house_id}:${m.user_id}`);
  }

  const titlesFor = new Map<string, string[]>();
  for (const c of due) {
    if (!members.has(`${c.house_id}:${c.assigned_to}`)) continue;
    titlesFor.set(c.assigned_to, [...(titlesFor.get(c.assigned_to) ?? []), c.title]);
  }

  // 3. One push each, a few at a time, nobody new after the deadline.
  const people = [...titlesFor.entries()];
  let reminded = 0;
  let next = 0;
  const worker = async () => {
    while (next < people.length) {
      if (Date.now() >= deadline) return;
      const [userId, titles] = people[next++];
      try {
        await sendPushToUsers([userId], composeChorePush(titles), "notify_push_chore");
        reminded++;
      } catch (e) {
        errors.push(`chore reminder ${userId}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const deferred = people.length - Math.min(next, people.length);
  if (deferred > 0) errors.push(`chore reminders: ${deferred} not sent today (time budget)`);
  return { passed, reminded, deferred, errors };
}
