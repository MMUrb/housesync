import Link from "next/link";
import {
  getExpensesAndSplits,
  getHouseCategories,
  getDepartureReminders,
  getLiveInvite,
  getRemovedHousemates,
  getSettlements,
  getVisiblePaymentDetails,
  requireHouse,
} from "@/lib/data";
import { computeBalances } from "@/lib/balances";
import { buildCatLookup } from "@/lib/categories";
import { netCents, buildPlan, countPairwiseDebts, houseIsSquare, sweepTargets } from "@/lib/settle";
import { formatMoney, formatDate, ukToday } from "@/lib/format";
import { PageTitle } from "@/components/app/PageTitle";
import { Avatar } from "@/components/Avatar";
import { InviteBox } from "@/components/house/InviteBox";
import { SettleActions, type SettleVM } from "@/components/housemates/SettleActions";
import { SimplifySettle } from "@/components/housemates/SimplifySettle";
import { payId } from "@/lib/payId";
import { RemovedHousemates } from "@/components/housemates/RemovedHousemates";
import { DepartureReminders } from "@/components/housemates/DepartureReminders";
import { IconBroom, IconCart } from "@/components/icons";

export const metadata = { title: "Housemates" };
export const dynamic = "force-dynamic";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export default async function HousematesPage() {
  const { user, house, members } = await requireHouse();
  const simplified = house.settle_mode === "simplified";
  // Admin powers key off houses.created_by (it moves with an admin handover).
  const isAdmin = house.created_by === user.id;
  const memberIds = members.map((m) => m.user_id);
  const [{ expenses, splits }, payMap, settlements, houseCats, removed, departures, liveInvite] = await Promise.all([
    getExpensesAndSplits(house.id),
    getVisiblePaymentDetails(),
    simplified ? getSettlements(house.id) : Promise.resolve([]),
    getHouseCategories(house.id),
    isAdmin ? getRemovedHousemates(house.id) : Promise.resolve([]),
    isAdmin ? getDepartureReminders(house.id, memberIds) : Promise.resolve([]),
    isAdmin ? getLiveInvite(house.id) : Promise.resolve(null),
  ]);
  const adminName = members.find((m) => m.user_id === house.created_by)?.profile?.name ?? null;
  const firstNames = Object.fromEntries(
    members.map((m) => [m.user_id, m.profile?.name?.trim().split(/\s+/)[0] || "A housemate"]),
  );
  const balances = computeBalances(expenses, splits, user.id, settlements);

  const profileOf = (id: string) => members.find((m) => m.user_id === id)?.profile;
  const nameOf = (id: string) =>
    id === user.id ? "You" : profileOf(id)?.name ?? "Housemate";

  // Build directional settle view-models from raw splits.
  const payerOf = new Map(expenses.map((e) => [e.id, e.paid_by]));
  const me = user.id;
  const vmMap: Record<string, SettleVM> = {};
  const ensure = (uid: string): SettleVM =>
    (vmMap[uid] ??= {
      userId: uid,
      name: profileOf(uid)?.name ?? "Housemate",
      color: profileOf(uid)?.avatar_color ?? "#6f53f5",
      owe: 0,
      owePending: 0,
      owed: 0,
      owedPending: 0,
      markPaidIds: [],
      confirmIds: [],
      undoIds: [],
      // RLS only returns rows the housemate has chosen to share.
      pay: {
        monzo: payMap.get(uid)?.monzo ?? null,
        paypal: payMap.get(uid)?.paypal ?? null,
        revolut: payMap.get(uid)?.revolut ?? null,
      },
    });

  for (const s of splits) {
    if (s.status === "confirmed") continue;
    const payer = payerOf.get(s.expense_id) ?? null;
    if (!payer) continue;
    const amt = Number(s.amount_owed);
    if (s.user_id === me && payer !== me) {
      const vm = ensure(payer);
      if (s.status === "unpaid") {
        vm.owe += amt;
        vm.markPaidIds.push(s.id);
      } else if (s.status === "paid") {
        vm.owePending += amt;
        // Your own claim awaiting their confirmation — undoable.
        vm.undoIds.push(s.id);
        // Oldest claim's timestamp, so the row can say how long it's waited.
        if (s.paid_at && (!vm.pendingWaitingSince || s.paid_at < vm.pendingWaitingSince)) {
          vm.pendingWaitingSince = s.paid_at;
        }
      }
    } else if (payer === me && s.user_id !== me) {
      const vm = ensure(s.user_id);
      if (s.status === "unpaid") {
        vm.owed += amt;
      } else if (s.status === "paid") {
        vm.owedPending += amt;
        vm.confirmIds.push(s.id);
        if (s.paid_at && (!vm.confirmWaitingSince || s.paid_at < vm.confirmWaitingSince)) {
          vm.confirmWaitingSince = s.paid_at;
        }
      }
    }
  }

  const settleItems = Object.values(vmMap)
    .map((vm) => ({
      ...vm,
      owe: round2(vm.owe),
      owePending: round2(vm.owePending),
      owed: round2(vm.owed),
      owedPending: round2(vm.owedPending),
    }))
    .filter((vm) => vm.owe + vm.owePending + vm.owed + vm.owedPending > 0.004)
    .sort((a, b) => b.owe + b.owePending - (a.owe + a.owePending));

  // What each direction is made of, per expense, for the person sheet.
  // oweItems mirrors vm.owe (your unpaid rows on their expenses); owedItems
  // mirrors vm.owed + vm.owedPending (their open rows on yours).
  const catOf = buildCatLookup(houseCats);
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const oweLists = new Map<string, Map<string, number>>();
  const owedLists = new Map<string, Map<string, number>>();
  for (const s of splits) {
    if (s.status === "confirmed") continue;
    const payer = payerOf.get(s.expense_id) ?? null;
    if (!payer) continue;
    const amt = Number(s.amount_owed);
    if (s.user_id === me && payer !== me && s.status === "unpaid") {
      const m = oweLists.get(payer) ?? new Map<string, number>();
      m.set(s.expense_id, (m.get(s.expense_id) ?? 0) + amt);
      oweLists.set(payer, m);
    } else if (payer === me && s.user_id !== me) {
      const m = owedLists.get(s.user_id) ?? new Map<string, number>();
      m.set(s.expense_id, (m.get(s.expense_id) ?? 0) + amt);
      owedLists.set(s.user_id, m);
    }
  }
  const toBreakdown = (m: Map<string, number> | undefined) =>
    m
      ? [...m.entries()]
          .map(([expenseId, amt]) => {
            const e = expenseById.get(expenseId);
            return {
              title: e?.title ?? "Expense",
              emoji: catOf(e?.category ?? "").emoji,
              amount: round2(amt),
            };
          })
          .sort((a, b) => b.amount - a.amount)
      : [];
  // Whole days a claim has waited, computed HERE so the client never touches
  // Date.now() during render (the September #418 hydration lesson).
  const nowMs = Date.now();
  const waitingDays = (iso?: string | null): number => {
    if (!iso) return 0;
    const d = Math.floor((nowMs - new Date(iso).getTime()) / 86_400_000);
    return d > 0 ? d : 0;
  };
  const settleItemsDetailed = settleItems.map((vm) => ({
    ...vm,
    oweItems: toBreakdown(oweLists.get(vm.userId)),
    owedItems: toBreakdown(owedLists.get(vm.userId)),
    confirmWaitingDays: waitingDays(vm.confirmWaitingSince),
    pendingWaitingDays: waitingDays(vm.pendingWaitingSince),
  }));

  // Housemates you finished with today keep a brief "Settled today ✓" line,
  // so a fresh settle doesn't just vanish from the list.
  const today = ukToday();
  const activeIds = new Set(settleItems.map((i) => i.userId));
  const settledTodayIds = new Set<string>();
  for (const s of splits) {
    if (s.status !== "confirmed" || !s.confirmed_at?.startsWith(today)) continue;
    const payer = payerOf.get(s.expense_id) ?? null;
    if (!payer) continue;
    if (s.user_id === me && payer !== me) settledTodayIds.add(payer);
    else if (payer === me && s.user_id !== me) settledTodayIds.add(s.user_id);
  }
  const settledToday = [...settledTodayIds]
    .filter((uid) => !activeIds.has(uid))
    .map((uid) => ({
      userId: uid,
      name: profileOf(uid)?.name ?? "Housemate",
      color: profileOf(uid)?.avatar_color ?? "#6f53f5",
    }));

  // Simplified mode: fewest-payments plan instead of per-person rows.
  const nets = simplified ? netCents(expenses, splits, settlements) : {};
  const plan = simplified ? buildPlan(nets) : [];
  const square = simplified ? houseIsSquare(nets, settlements) : false;
  const pending = settlements.filter((s) => !s.absorbed && s.status === "pending");
  const payOf = (uid: string) => ({
    monzo: payMap.get(uid)?.monzo ?? null,
    paypal: payMap.get(uid)?.paypal ?? null,
    revolut: payMap.get(uid)?.revolut ?? null,
  });
  const simplifyVM = simplified
    ? {
        houseId: house.id,
        currentUserId: user.id,
        currency: house.currency,
        myOut: plan
          .filter((t) => t.from === me)
          .map((t) => ({
            payId: payId(house.id, me, t.to, settlements),
            toId: t.to,
            name: profileOf(t.to)?.name ?? "Housemate",
            color: profileOf(t.to)?.avatar_color ?? "#6f53f5",
            amount: t.amount,
            pay: payOf(t.to),
          })),
        myIn: plan
          .filter((t) => t.to === me)
          .map((t) => ({
            fromId: t.from,
            name: profileOf(t.from)?.name ?? "Housemate",
            color: profileOf(t.from)?.avatar_color ?? "#6f53f5",
            amount: t.amount,
          })),
        pendingOut: pending
          .filter((s) => s.from_user === me)
          .map((s) => ({
            id: s.id,
            toId: s.to_user,
            name: profileOf(s.to_user)?.name ?? "Housemate",
            amount: Number(s.amount),
          })),
        pendingIn: pending
          .filter((s) => s.to_user === me)
          .map((s) => ({
            id: s.id,
            name: profileOf(s.from_user)?.name ?? "Housemate",
            amount: Number(s.amount),
          })),
        rawPairs: balances.pairwise.map((p) => ({
          userId: p.userId,
          name: profileOf(p.userId)?.name ?? "Housemate",
          color: profileOf(p.userId)?.avatar_color ?? "#6f53f5",
          amount: p.amount,
          direction: p.direction,
        })),
        planCount: plan.length,
        pairCount: countPairwiseDebts(expenses, splits),
        // A square house with open splits or unabsorbed settlements means a
        // confirm landed but its sweep call never ran; the client asks the DB
        // to finish it on mount (settle_sweep is atomic and idempotent).
        sweepDue:
          square &&
          (sweepTargets(splits, settlements).splitIds.length > 0 ||
            sweepTargets(splits, settlements).settlementIds.length > 0),
        square,
      }
    : null;

  return (
    <div className="space-y-6">
      <PageTitle
        title={house.name}
        subtitle={`${members.length} housemate${members.length === 1 ? "" : "s"}`}
      />

      {/* Admin only: someone left or was removed and the house still counts
          them in (bill splits, bills they paid, money not settled). */}
      {departures.length > 0 && (
        <DepartureReminders
          houseId={house.id}
          viewerId={user.id}
          currency={house.currency}
          payerNames={firstNames}
          reminders={departures}
        />
      )}

      {/* A one-person house doesn't work yet, so the House tab always carries
          the invite until someone joins (the dashboard card's x points here). */}
      {members.length === 1 && (
        <section className="card space-y-3 p-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Invite your housemates</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              {house.name} is just you so far. Add the others and HouseSync starts splitting
              everything between you.
            </p>
          </div>
          <InviteBox
            houseId={house.id}
            houseName={house.name}
            canCreate={isAdmin}
            adminName={adminName}
            current={liveInvite}
          />
        </section>
      )}

      {/* House hub: quick links to the other shared-house sections */}
      <section className="grid grid-cols-2 gap-3">
        <Link
          href="/chores"
          className="card flex items-center gap-3 p-4 transition hover:bg-slate-50 dark:hover:bg-white/[0.04]"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">
            <IconBroom className="h-5 w-5" />
          </span>
          <span className="text-sm font-medium text-slate-900">Chores</span>
        </Link>
        <Link
          href="/shopping"
          className="card flex items-center gap-3 p-4 transition hover:bg-slate-50 dark:hover:bg-white/[0.04]"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">
            <IconCart className="h-5 w-5" />
          </span>
          <span className="text-sm font-medium text-slate-900">Shopping</span>
        </Link>
      </section>

      {/* Settle up */}
      <section className="space-y-2">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-sm font-semibold text-slate-900">Settle up</h2>
          {!simplifyVM && settleItems.length > 0 && (
            <p className="text-xs text-slate-400">
              {settleItems.length} to sort out
            </p>
          )}
        </div>
        {simplifyVM ? (
          <SimplifySettle {...simplifyVM} />
        ) : (
          <SettleActions
            items={settleItemsDetailed}
            houseId={house.id}
            currentUserId={user.id}
            currency={house.currency}
            houseName={house.name}
            settledToday={settledToday}
          />
        )}
      </section>

      {/* Members */}
      <section className="space-y-2">
        <h2 className="px-1 text-sm font-semibold text-slate-900">Everyone</h2>
        <ul className="card divide-y divide-slate-100">
          {members.map((m) => {
            const net = round2(balances.netByUser[m.user_id] ?? 0);
            return (
              <li key={m.user_id}>
                <Link
                  href={`/housemates/${m.user_id}`}
                  className="flex items-center gap-3 p-3.5 transition hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                >
                  <Avatar name={m.profile?.name} color={m.profile?.avatar_color} avatarUrl={m.profile?.avatar_url} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {nameOf(m.user_id)}
                      {m.role === "admin" && (
                        <span className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          admin
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-400">Joined {formatDate(m.joined_at)}</p>
                  </div>
                  <div className="shrink-0 text-right text-sm font-medium">
                    {Math.abs(net) < 0.005 ? (
                      <span className="text-slate-400">settled</span>
                    ) : net > 0 ? (
                      <span className="text-mint-600">
                        is owed {formatMoney(net, house.currency)}
                      </span>
                    ) : (
                      <span className="text-red-600">owes {formatMoney(-net, house.currency)}</span>
                    )}
                  </div>
                  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true">
                    <path d="M8 5l5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="px-1 text-xs text-slate-400">
          Balances are shown neutrally, it&apos;s about keeping the house clear, not keeping score.
        </p>
      </section>

      {/* Removed: admin only. The invite link alone won't let these people back. */}
      {isAdmin && removed.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-semibold text-slate-900">Removed</h2>
          <RemovedHousemates houseId={house.id} houseName={house.name} people={removed} />
        </section>
      )}

      {/* Invite. A house of one already has it at the top of the page. */}
      {members.length > 1 && (
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-semibold text-slate-900">Invite a housemate</h2>
          <div className="card p-4">
            <InviteBox
              houseId={house.id}
              houseName={house.name}
              canCreate={isAdmin}
              adminName={adminName}
              current={liveInvite}
            />
          </div>
        </section>
      )}
    </div>
  );
}
