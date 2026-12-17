"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { showToast } from "@/components/app/Toast";
import { confirmSheet } from "@/components/app/ConfirmSheet";
import { firstName } from "@/lib/format";
import { nextAssignee, passesOn } from "@/lib/choreRota";
import { RelativeDay, TimeAgo } from "@/components/LocalTime";
import { Avatar } from "@/components/Avatar";
import { IconCheck } from "@/components/icons";
import { haptic } from "@/lib/haptics";
import { CHORE_REPEATS, type Chore, type MemberWithProfile } from "@/lib/types";

const REPEAT_LABEL = Object.fromEntries(CHORE_REPEATS.map((r) => [r.value, r.label]));

export function ChoreItem({
  chore,
  members,
  currentUserId,
  today,
  rotaDay,
}: {
  chore: Chore;
  members: MemberWithProfile[];
  currentUserId: string;
  // Server's yyyy-mm-dd, so the overdue check is a string compare (no Date math
  // at render time, hence no SSR/hydration mismatch).
  today: string;
  // The daily job's next run (lib/choreRota nextRotaRun): the earliest a late
  // turn can pass on.
  rotaDay?: string;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the options menu on an outside tap.
  useEffect(() => {
    if (!menuOpen) return;
    function onDown(ev: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  const assignee = members.find((m) => m.user_id === chore.assigned_to);
  const done = chore.status === "done";
  const overdue = !done && !!chore.due_date && chore.due_date < today;
  // Who the rota hands this to next — shown in the subtitle so rotation isn't
  // invisible until it happens.
  const upNext =
    !done && chore.repeat !== "once" && chore.assigned_to
      ? members.find((m) => m.user_id === nextAssignee(members, chore.assigned_to))
      : undefined;

  // A late repeating turn says what happens if nobody ticks it: the day it
  // passes on (and to whom), or that it's paused. Same rules as the daily job.
  const passing = passesOn(chore, today, rotaDay ?? today);
  const nextName = !upNext
    ? null
    : upNext.user_id === currentUserId
      ? "you"
      : firstName(upNext.profile?.name);

  async function markDone() {
    setLoading(true);
    setError(null);
    try {
      // One database call closes this turn and creates the next one (for a
      // repeating chore) together, with the turn locked: two people ticking
      // at once, or a tick racing the daily job, can't make two next turns.
      const { data, error: rpcErr } = await supabase.rpc("complete_chore", { p_chore_id: chore.id });
      // The failed call itself is reported centrally (lib/saveWatch).
      if (rpcErr) throw rpcErr;
      const res = (data ?? {}) as { status?: string; next_user?: string | null };
      if (res.status === "missing") throw new Error("This chore has been deleted.");
      if (res.status === "already_done") {
        // Someone else ticked it a moment ago: just show where things are.
        router.refresh();
        return;
      }

      // Tell the next person it's their turn (best-effort).
      if (res.next_user && res.next_user !== currentUserId) {
        void fetch("/api/push/notify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            type: "chore",
            houseId: chore.house_id,
            title: chore.title,
            toUserId: res.next_user,
          }),
        });
      }

      void haptic("success");

      // Timeline entry is nice-to-have — don't fail the tick over it.
      await supabase.from("activity").insert({
        house_id: chore.house_id,
        user_id: currentUserId,
        type: "chore_done",
        message: `ticked off “${chore.title}”`,
      });

      router.refresh();
      showToast({ message: `Done: ${chore.title}`, actionLabel: "Undo", onAction: markUndone });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't mark that as done. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  // Undo an accidental tap: put the chore back to "todo". For a repeating
  // chore the database also removes the next turn this tick created, as long
  // as nobody has ticked that one since.
  async function markUndone() {
    setLoading(true);
    try {
      const { error: rpcErr } = await supabase.rpc("undo_chore", { p_chore_id: chore.id });
      // By the time Undo is tapped this row may have moved tab, so say it in
      // a toast rather than on the row.
      if (rpcErr) showToast({ message: "Couldn't undo that. Please try again." });
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    setMenuOpen(false);
    if (
      !(await confirmSheet({
        title: `Delete “${chore.title}”?`,
        body: "This can't be undone.",
        confirmLabel: "Delete chore",
        tone: "danger",
      }))
    )
      return;
    setLoading(true);
    try {
      await supabase.from("chores").delete().eq("id", chore.id);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <li className="flex items-center gap-3 p-3.5">
      {done ? (
        <button
          onClick={markUndone}
          disabled={loading}
          aria-label="Undo, mark as not done"
          title="Undo"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-mint-100 text-mint-600 transition hover:opacity-80 disabled:opacity-50"
        >
          <IconCheck className="h-5 w-5" />
        </button>
      ) : (
        <button
          onClick={markDone}
          disabled={loading}
          aria-label="Mark as done"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-slate-300 text-transparent transition hover:border-mint-500 hover:text-mint-500 disabled:opacity-50"
        >
          <IconCheck className="h-5 w-5" />
        </button>
      )}

      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-medium ${done ? "text-slate-400 line-through" : "text-slate-900"}`}>
          {chore.title}
        </p>
        <p className="text-xs text-slate-500">
          {done ? (
            <>Done {chore.completed_at && <TimeAgo date={chore.completed_at} />}</>
          ) : (
            chore.due_date && (
              <RelativeDay
                date={chore.due_date}
                className={overdue ? "font-medium text-red-500" : ""}
              />
            )
          )}
          {!done && chore.repeat !== "once" && (
            <span className="text-slate-400">
              {" "}
              · {REPEAT_LABEL[chore.repeat]}
              {!passing && upNext && ` · next: ${firstName(upNext.profile?.name)}`}
            </span>
          )}
        </p>
        {passing && (
          <p className="text-xs text-slate-500">
            {passing === "paused" ? (
              "Paused. Tick it to restart."
            ) : (
              <>
                {nextName && members.length > 1 ? `Passes to ${nextName} ` : "Moves on "}
                <RelativeDay date={passing} />
              </>
            )}
          </p>
        )}
        {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
      </div>

      {assignee ? (
        <Avatar name={assignee.profile?.name} color={assignee.profile?.avatar_color} avatarUrl={assignee.profile?.avatar_url} size="sm" />
      ) : (
        <span className="chip bg-slate-100 text-slate-500">Anyone</span>
      )}

      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Chore options"
          aria-expanded={menuOpen}
          className="grid h-8 w-8 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/[0.06]"
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
            <circle cx="10" cy="4" r="1.5" />
            <circle cx="10" cy="10" r="1.5" />
            <circle cx="10" cy="16" r="1.5" />
          </svg>
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-full z-20 mt-1 w-36 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-soft dark:border-white/10 dark:bg-[#15152b]">
            <Link
              href={`/chores/${chore.id}/edit`}
              className="block px-3.5 py-2.5 text-sm text-slate-700 hover:bg-slate-50 dark:hover:bg-white/[0.06]"
            >
              Edit
            </Link>
            <button
              type="button"
              onClick={handleDelete}
              disabled={loading}
              className="block w-full px-3.5 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 dark:hover:bg-white/[0.06]"
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
