"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { todayISO } from "@/lib/recurrence";
import { CHORE_REPEATS, type ChoreRepeat, type MemberWithProfile } from "@/lib/types";
import { Select } from "@/components/Select";

// When present, the form edits an existing chore instead of creating one.
export type ChoreEditInit = {
  choreId: string;
  title: string;
  assignedTo: string;
  dueDate: string;
  repeat: ChoreRepeat;
};

export function AddChoreForm({
  houseId,
  currentUserId,
  members,
  edit,
}: {
  houseId: string;
  currentUserId: string;
  members: MemberWithProfile[];
  edit?: ChoreEditInit;
}) {
  const router = useRouter();
  const supabase = createClient();

  const [title, setTitle] = useState(edit?.title ?? "");
  const [assignedTo, setAssignedTo] = useState(edit?.assignedTo ?? currentUserId);
  const [dueDate, setDueDate] = useState(edit?.dueDate ?? todayISO());
  const [repeat, setRepeat] = useState<ChoreRepeat>(edit?.repeat ?? "weekly");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      // Edit mode: update the chore in place.
      if (edit) {
        const { error: updErr } = await supabase
          .from("chores")
          .update({
            title: title.trim(),
            assigned_to: assignedTo || null,
            due_date: dueDate || null,
            repeat,
            // An edit restarts a paused rota (missed three times in a row).
            missed_in_a_row: 0,
          })
          .eq("id", edit.choreId);
        if (updErr) throw updErr;

        await supabase.from("activity").insert({
          house_id: houseId,
          user_id: currentUserId,
          type: "chore_edited",
          message: `edited the chore “${title.trim()}”`,
        });

        router.push("/chores");
        router.refresh();
        return;
      }

      const { error: insErr } = await supabase.from("chores").insert({
        house_id: houseId,
        title: title.trim(),
        assigned_to: assignedTo || null,
        due_date: dueDate || null,
        repeat,
        status: "todo",
        created_by: currentUserId,
      });
      if (insErr) throw insErr;

      await supabase.from("activity").insert({
        house_id: houseId,
        user_id: currentUserId,
        type: "chore_added",
        message: `added a chore: “${title.trim()}”`,
      });

      // Notify the assignee (best-effort), unless it's unassigned or yourself.
      if (assignedTo && assignedTo !== currentUserId) {
        void fetch("/api/push/notify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            type: "chore",
            houseId,
            title: title.trim(),
            toUserId: assignedTo,
          }),
        });
      }

      router.push("/chores");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the chore.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="card space-y-4 p-5">
        <div>
          <label className="label" htmlFor="title">
            Chore
          </label>
          <input
            id="title"
            className="input"
            placeholder="e.g. Take the bins out"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div>
          <label className="label" htmlFor="assigned">
            Assigned to
          </label>
          <Select
            id="assigned"
            ariaLabel="Assigned to"
            value={assignedTo}
            onChange={setAssignedTo}
            options={[
              { value: "", label: "Anyone" },
              ...members.map((m) => ({
                value: m.user_id,
                label: m.user_id === currentUserId ? "You" : m.profile?.name ?? "Housemate",
              })),
            ]}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="due">
              Due date
            </label>
            <input
              id="due"
              type="date"
              className="input"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="repeat">
              Repeat
            </label>
            <Select
              id="repeat"
              ariaLabel="Repeat"
              value={repeat}
              onChange={(v) => setRepeat(v as ChoreRepeat)}
              options={CHORE_REPEATS.map((r) => ({ value: r.value, label: r.label }))}
            />
          </div>
        </div>
        {repeat !== "once" && (
          <p className="text-xs text-slate-500">
            Ticking it off passes it to the next housemate. If nobody ticks it within{" "}
            {repeat === "monthly" ? "a week" : "3 days"}, it moves on by itself.
          </p>
        )}
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <button type="submit" disabled={loading} className="btn-primary btn-block">
        {loading ? "Saving…" : edit ? "Save changes" : "Add chore"}
      </button>
    </form>
  );
}
