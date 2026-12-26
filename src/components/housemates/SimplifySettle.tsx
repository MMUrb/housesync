"use client";

import { remindHousemate, remindToast } from "@/lib/remind";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { errorText } from "@/lib/errorText";
import { showToast } from "@/components/app/Toast";
import { confirmSheet } from "@/components/app/ConfirmSheet";
import { formatMoney } from "@/lib/format";
import { Avatar } from "@/components/Avatar";
import { haptic } from "@/lib/haptics";
import { PayLinks, type SettleVM } from "@/components/housemates/SettleActions";
import { SettleExplainer } from "@/components/housemates/SettleExplainer";
import { backgroundSignal } from "@/lib/saveWatch";

// Simplified settle up (house.settle_mode === "simplified"). Payments are
// settlement rows, not split-status flips, so one transfer can clear debts to
// several people. Split statuses reconcile when the whole house reaches zero,
// via the settle_sweep() Postgres function (migration 0039): it recomputes the
// nets and does both updates in ONE transaction, so an interrupted sweep can
// never leave half the ledger reconciled.

type PayInfo = NonNullable<SettleVM["pay"]>;

/** Friendly copy for the DB guard errors raised by migration 0039. */
function friendlyError(err: unknown): string {
  const msg = errorText(err);
  if (msg.includes("settlement_requires_simplified"))
    return "This house isn't using simplified settle up any more. Refreshing…";
  if (msg.includes("settle_mode_")) return "The house settings changed underneath you. Refreshing…";
  return msg || "Something went wrong.";
}

export interface SimplifyVM {
  houseId: string;
  currentUserId: string;
  currency: string;
  /** My outgoing transfers from the plan (what I still need to pay). payId: see lib/payId.ts. */
  myOut: { payId: string; toId: string; name: string; color: string; amount: number; pay: PayInfo }[];
  /** Plan transfers coming my way (what others still owe me). */
  myIn: { fromId: string; name: string; color: string; amount: number }[];
  /** My pending settlements awaiting the recipient's confirm (undoable). */
  pendingOut: { id: string; toId: string; name: string; amount: number }[];
  /** Pending settlements to me awaiting MY confirm. */
  pendingIn: { id: string; name: string; amount: number }[];
  /** Raw per-person debts (the itemised view), for the disclosure. */
  rawPairs: {
    userId: string;
    name: string;
    color: string;
    amount: number;
    direction: "you_owe" | "owes_you";
  }[];
  /** House-wide counts for the "5 payments into 3" footnote. */
  planCount: number;
  pairCount: number;
  /**
   * Self-heal: the server saw a square house that still has open splits or
   * unabsorbed settlements (a confirm landed but the sweep call never ran).
   */
  sweepDue: boolean;
  square: boolean;
}

// A payment has been recorded that this screen hasn't shown yet. Kept outside
// the component: changing tab throws the component and its refresh away, and
// coming back shows the old amount from the 30-second page cache, where a
// second tap would record the payment again.
let unseen = false;

export function SimplifySettle(vm: SimplifyVM) {
  const router = useRouter();
  const supabase = createClient();
  const [loading, setLoading] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [partError, setPartError] = useState<string | null>(null);
  const [showHow, setShowHow] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [partFor, setPartFor] = useState<string | null>(null);
  const [partAmount, setPartAmount] = useState("");
  const [reminding, setReminding] = useState<string | null>(null);
  const [reminded, setReminded] = useState<string[]>([]);
  const [nudging, setNudging] = useState<string | null>(null);
  const [nudged, setNudged] = useState<string[]>([]);
  const healed = useRef(false);
  // The payment this screen sent last without hearing back. If the database
  // says it already has that one, our first try landed and only the answer was lost.
  const unheard = useRef<string | null>(null);

  const [catching, catchUp] = useTransition();
  const [behind, setBehind] = useState(unseen);
  const wasCatching = useRef(false);
  useEffect(() => {
    if (unseen) catchUp(() => router.refresh());
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (wasCatching.current && !catching) {
      unseen = false;
      setBehind(false);
    }
    wasCatching.current = catching;
  }, [catching]);
  const { currency } = vm;

  /**
   * Ask the database to reconcile if the house is square. Atomic and
   * idempotent (settle_sweep in migration 0039); returns true only for the
   * caller whose call actually swept, which is who posts the chat note.
   */
  // Background in both callers: nobody waits on it (after a confirm, the
  // confirm itself has already succeeded), and the mount-time self-heal
  // retries it on the next visit, so only a refusal is worth reporting.
  async function sweep(): Promise<boolean> {
    const { data, error } = await supabase
      .rpc("settle_sweep", { p_house_id: vm.houseId })
      .abortSignal(backgroundSignal());
    if (error) throw error;
    return data === true;
  }

  // The chat note ("... the whole house is settled up 🎉"). Only the database
  // may write system notes (migration 0048), and it posts this one only while
  // the house really is settled. Best-effort, like any chat note.
  async function announceSettled(): Promise<void> {
    await supabase
      .rpc("announce_settled", { p_house_id: vm.houseId })
      .abortSignal(backgroundSignal());
  }

  // Self-heal on mount: any member's device can finish an unswept square house.
  useEffect(() => {
    if (healed.current || !vm.sweepDue) return;
    healed.current = true;
    sweep()
      .then(async (swept) => {
        if (swept) await announceSettled();
        router.refresh();
      })
      // A refusal is reported centrally (lib/saveWatch); a dropped connection
      // just means the next visit heals it.
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vm.sweepDue]);

  async function pay(settlementId: string, toId: string, name: string, amount: number): Promise<void> {
    setError(null);
    setPartError(null);
    setLoading(`pay:${toId}`);
    void haptic("light");
    try {
      const attempt = `${settlementId}:${amount}`;
      const retry = unheard.current === attempt;
      unheard.current = attempt;
      const { error } = await supabase.from("settlements").insert({
        id: settlementId,
        house_id: vm.houseId,
        from_user: vm.currentUserId,
        to_user: toId,
        amount,
        status: "pending",
      });
      // 23505 = unique_violation on the id. Our own retry: the first try landed
      // after all, so this is a success. Anything else: this screen is out of
      // date, and the payment it's offering has already been recorded.
      if (error?.code === "23505" && !retry) throw new Error("That payment is already recorded. Refreshing…");
      if (error && error.code !== "23505") throw error;
      unheard.current = null;
      unseen = true;
      await supabase.from("activity").insert({
        house_id: vm.houseId,
        user_id: vm.currentUserId,
        type: "marked_paid",
        message: `paid ${formatMoney(amount, currency)} to ${name} (settle up)`,
      });
      void fetch("/api/push/notify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          type: "paid",
          houseId: vm.houseId,
          toUserId: toId,
          amount: formatMoney(amount, currency),
        }),
      });
      setPartFor(null);
      setPartAmount("");
      catchUp(() => router.refresh());
      showToast({
        message: `Marked ${formatMoney(amount, currency)} as paid to ${name}`,
        actionLabel: "Undo",
        onAction: () => undo(settlementId, name, amount),
      });
    } catch (err) {
      const msg = friendlyError(err);
      setError(msg);
      if (msg.endsWith("Refreshing…")) catchUp(() => router.refresh());
    } finally {
      setLoading("");
    }
  }

  // Take back a mis-tapped payment mark. The status guard means a stale
  // screen can never delete a payment the other side already confirmed.
  async function undo(id: string, name: string, amount: number): Promise<void> {
    setError(null);
    setLoading(`undo:${id}`);
    void haptic("light");
    try {
      const { data: removed, error } = await supabase
        .from("settlements")
        .delete()
        .eq("id", id)
        .eq("status", "pending")
        .select("id");
      if (error) throw error;
      if (!removed || removed.length === 0) {
        setError(`${name} already confirmed this. Refreshing…`);
        router.refresh();
        return;
      }
      await supabase.from("activity").insert({
        house_id: vm.houseId,
        user_id: vm.currentUserId,
        type: "unmarked_paid",
        message: `took back a payment mark of ${formatMoney(amount, currency)} to ${name}`,
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading("");
    }
  }

  async function confirmReceived(id: string, name: string, amount: number): Promise<void> {
    setError(null);
    setLoading(`confirm:${id}`);
    void haptic("success");
    try {
      const { data: updated, error } = await supabase
        .from("settlements")
        .update({ status: "confirmed", confirmed_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "pending")
        .select("id");
      if (error) throw error;
      if (!updated || updated.length === 0) {
        setError("That one's already been handled. Refreshing…");
        router.refresh();
        return;
      }
      await supabase.from("activity").insert({
        house_id: vm.houseId,
        user_id: vm.currentUserId,
        type: "confirmed_paid",
        message: `confirmed ${name} paid ${formatMoney(amount, currency)}`,
      });
      try {
        if (await sweep()) await announceSettled();
      } catch {
        // The confirm itself succeeded; the mount-time self-heal retries the
        // sweep on the next load of this page, by any housemate. A refusal is
        // reported centrally (lib/saveWatch).
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading("");
    }
  }

  async function notReceived(id: string, name: string, amount: number): Promise<void> {
    if (
      !(await confirmSheet({
        title: `Mark ${name}'s ${formatMoney(amount, currency)} as not received?`,
        body: "They'll see it as owed again.",
        confirmLabel: "Not received",
        tone: "danger",
      }))
    )
      return;
    setError(null);
    setLoading(`reject:${id}`);
    try {
      const { data: removed, error } = await supabase
        .from("settlements")
        .delete()
        .eq("id", id)
        .eq("status", "pending")
        .select("id");
      if (error) throw error;
      if (!removed || removed.length === 0) {
        setError("That one's already been handled. Refreshing…");
        router.refresh();
        return;
      }
      await supabase.from("activity").insert({
        house_id: vm.houseId,
        user_id: vm.currentUserId,
        type: "payment_rejected",
        message: `marked ${name}'s ${formatMoney(amount, currency)} as not received`,
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading("");
    }
  }

  // A HouseSync notification to them, nothing to pass on (lib/remind.ts).
  async function remind(fromId: string, name: string): Promise<void> {
    if (reminding || reminded.includes(fromId)) return;
    setReminding(fromId);
    void haptic("light");
    const result = await remindHousemate(vm.houseId, fromId);
    setReminding(null);
    if (result === "sent") setReminded((r) => [...r, fromId]);
    if (result === "nothing_owed") router.refresh();
    showToast({ message: remindToast(result, name) });
  }

  // Your payment to them is waiting on their confirm: a HouseSync
  // notification asking them to (lib/remind.ts, kind "confirm").
  async function remindToConfirm(toId: string, name: string): Promise<void> {
    if (nudging || nudged.includes(toId)) return;
    setNudging(toId);
    void haptic("light");
    const result = await remindHousemate(vm.houseId, toId, "confirm");
    setNudging(null);
    if (result === "sent") setNudged((r) => [...r, toId]);
    if (result === "nothing_pending") router.refresh();
    showToast({ message: remindToast(result, name) });
  }

  // Off until the screen has caught up as well: the old amount is still
  // showing until then, and a second tap would record it twice.
  const busy = loading !== "" || catching || behind;
  const nothingForMe =
    vm.myOut.length === 0 && vm.myIn.length === 0 && vm.pendingOut.length === 0 && vm.pendingIn.length === 0;

  // "Settles Alex and Priya too": only when one payment covers several people.
  const alsoCovers =
    vm.myOut.length === 1
      ? vm.rawPairs
          .filter((p) => p.userId !== vm.myOut[0].toId)
          .map((p) => p.name)
      : [];

  return (
    <div className="space-y-3">
      {vm.square ? (
        <div className="card p-5 text-center text-sm text-slate-500">
          You&apos;re all settled up. Nothing to pay or chase 🎉
        </div>
      ) : (
        <>
          {/* The simplified plan card */}
          {(vm.myOut.length > 0 || vm.pendingOut.length > 0) && (
            <div className="rounded-2xl bg-gradient-to-br from-brand-600 to-brand-500 p-4 shadow-soft">
              <span className="inline-block rounded-full bg-white/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                ✦ Simplified
              </span>
              {vm.myOut.length > 0 && (
                <h3 className="mt-2.5 text-lg font-bold leading-snug text-white">
                  {vm.myOut.length === 1 && vm.rawPairs.length > 1
                    ? "Clear everything with one payment"
                    : vm.myOut.length === 1
                      ? "One payment and you're square"
                      : `${vm.myOut.length} payments and you're square`}
                </h3>
              )}

              {vm.myOut.map((t) => (
                <div key={t.toId} className="mt-3">
                  <div className="flex items-center gap-2.5 rounded-xl bg-white/15 p-2.5">
                    <Avatar name={t.name} color={t.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">Pay {t.name}</p>
                      {t.toId === vm.myOut[0].toId && alsoCovers.length > 0 && (
                        <p className="truncate text-xs text-[#e7e5ff]">
                          Settles things with {alsoCovers.join(" and ")} too
                        </p>
                      )}
                    </div>
                    <p className="shrink-0 text-base font-bold text-white">
                      {formatMoney(t.amount, currency)}
                    </p>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-2">
                    <PayLinks pay={t.pay} amount={t.amount} />
                  </div>

                  {/* Everything on this purple card uses arbitrary-value colours:
                      the dark remap layer rewrites bg-white, text-brand-*, the
                      .input class etc., and this card must read the same in
                      both themes. */}
                  <button
                    onClick={() => pay(t.payId, t.toId, t.name, t.amount)}
                    disabled={busy}
                    className="btn btn-block mt-2 bg-[#ffffff] text-[#4f31bd] hover:bg-[#f2f1ff]"
                  >
                    {loading === `pay:${t.toId}`
                      ? "Saving…"
                      : `I've paid ${t.name} ${formatMoney(t.amount, currency)}`}
                  </button>

                  {partFor === t.toId ? (
                    <div className="mt-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0.01"
                          max={t.amount}
                          step="0.01"
                          placeholder={`Up to ${t.amount.toFixed(2)}`}
                          value={partAmount}
                          onChange={(e) => setPartAmount(e.target.value)}
                          aria-label={`Amount to pay ${t.name}`}
                          className="w-full flex-1 rounded-xl border border-[#d2ceff] bg-[#ffffff] px-3.5 py-2.5 text-[15px] text-[#15151c] outline-none placeholder:text-[#94a3b8] focus:ring-4 focus:ring-[#ffffff]/40"
                        />
                        <button
                          onClick={() => {
                            const n = Math.round(Number(partAmount) * 100) / 100;
                            if (!Number.isFinite(n) || n <= 0 || n > t.amount + 0.005) {
                              setPartError(`Enter an amount up to ${formatMoney(t.amount, currency)}.`);
                              return;
                            }
                            void pay(t.payId, t.toId, t.name, n);
                          }}
                          disabled={busy}
                          className="btn shrink-0 bg-white/20 text-white hover:bg-white/30"
                        >
                          Save
                        </button>
                      </div>
                      {partError && (
                        <p className="mt-1.5 rounded-lg bg-[#ffffff]/15 px-2.5 py-1.5 text-xs font-medium text-white">
                          {partError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setPartFor(t.toId);
                        setPartAmount("");
                        setPartError(null);
                      }}
                      className="mt-1 w-full py-1.5 text-center text-xs font-semibold text-[#e7e5ff] underline decoration-[#b3aaff] underline-offset-2"
                    >
                      Pay part of it
                    </button>
                  )}
                </div>
              ))}

              {vm.pendingOut.map((p) => (
                <div
                  key={p.id}
                  className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-white/15 px-3 py-2.5 text-xs font-medium text-white"
                >
                  <span>
                    {formatMoney(p.amount, currency)} on its way to {p.name}, waiting for them to
                    confirm.
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void remindToConfirm(p.toId, p.name)}
                      disabled={nudging === p.toId || nudged.includes(p.toId)}
                      className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/25 disabled:opacity-60"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="h-3.5 w-3.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
                        <path d="M13.7 20a2 2 0 0 1-3.4 0" />
                      </svg>
                      {nudging === p.toId ? "Sending…" : nudged.includes(p.toId) ? "Reminded" : "Remind"}
                    </button>
                    <button
                      onClick={() => undo(p.id, p.name, p.amount)}
                      disabled={busy}
                      className="font-bold underline underline-offset-2 disabled:opacity-50"
                    >
                      {loading === `undo:${p.id}` ? "…" : "Undo"}
                    </button>
                  </div>
                </div>
              ))}

              {vm.pairCount > vm.planCount && (
                <p className="mt-3 text-center text-[11px] font-medium text-[#e7e5ff]">
                  Across the house this turns {vm.pairCount} payments into {vm.planCount}
                </p>
              )}
              <button
                onClick={() => setShowHow(true)}
                className="mt-1 w-full pb-0.5 text-center text-xs font-semibold text-[#e7e5ff] underline underline-offset-2"
              >
                How does this work?
              </button>
            </div>
          )}

          {/* Payments coming to me */}
          {(vm.pendingIn.length > 0 || vm.myIn.length > 0) && (
            <ul className="space-y-3">
              {vm.pendingIn.map((p) => (
                <li key={p.id} className="card p-4">
                  <p className="text-sm font-semibold text-slate-900">
                    {p.name} says they&apos;ve paid you {formatMoney(p.amount, currency)}
                  </p>
                  <button
                    onClick={() => confirmReceived(p.id, p.name, p.amount)}
                    disabled={busy}
                    className="btn-primary btn-block mt-3"
                  >
                    {loading === `confirm:${p.id}`
                      ? "Confirming…"
                      : `Confirm ${formatMoney(p.amount, currency)} received`}
                  </button>
                  <button
                    onClick={() => notReceived(p.id, p.name, p.amount)}
                    disabled={busy}
                    className="btn-ghost btn-block mt-1 text-xs text-slate-400"
                  >
                    {loading === `reject:${p.id}` ? "…" : "Not received?"}
                  </button>
                </li>
              ))}
              {vm.myIn.map((t) => (
                <li key={t.fromId} className="card flex items-center gap-3 p-4">
                  <Avatar name={t.name} color={t.color} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">{t.name}</p>
                    <p className="text-xs text-slate-500">Will pay you</p>
                  </div>
                  <p className="shrink-0 text-xl font-bold text-mint-600">
                    {formatMoney(t.amount, currency)}
                  </p>
                  <button
                    onClick={() => void remind(t.fromId, t.name)}
                    disabled={reminding === t.fromId || reminded.includes(t.fromId)}
                    className="btn-ghost shrink-0 px-3 py-1.5 text-xs"
                  >
                    {reminding === t.fromId
                      ? "Sending…"
                      : reminded.includes(t.fromId)
                        ? "Reminded"
                        : "Remind"}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {nothingForMe && (
            <div className="card p-5 text-center text-sm text-slate-500">
              You&apos;re square. The rest of the house is still settling up between themselves.
            </div>
          )}

          {/* Original debts, always one tap away */}
          {vm.rawPairs.length > 0 && (
            <div className="card overflow-hidden">
              <button
                onClick={() => setShowRaw((v) => !v)}
                className="flex w-full items-center gap-2 p-4 text-left text-sm font-semibold text-slate-700"
              >
                Original debts
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  className={`ml-auto h-4 w-4 shrink-0 text-slate-400 transition-transform ${showRaw ? "rotate-90" : ""}`}
                  aria-hidden="true"
                >
                  <path
                    d="M8 5l5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {showRaw && (
                <>
                  <ul className="divide-y divide-slate-100 border-t border-slate-100">
                    {vm.rawPairs.map((p) => (
                      <li key={p.userId} className="flex items-center gap-3 px-4 py-3">
                        <Avatar name={p.name} color={p.color} size="sm" />
                        <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">
                          {p.name}
                        </p>
                        <p
                          className={`shrink-0 text-sm font-bold ${p.direction === "you_owe" ? "text-red-600" : "text-mint-600"}`}
                        >
                          {formatMoney(p.amount, currency)}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500">
                    These are the raw debts behind the plan above. Expense ticks clear when the
                    whole house is square.
                  </p>
                </>
              )}
            </div>
          )}
        </>
      )}

      {error && <p className="px-1 text-xs text-red-600">{error}</p>}

      <SettleExplainer open={showHow} onClose={() => setShowHow(false)} />
    </div>
  );
}
