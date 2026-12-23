import Link from "next/link";
import {
  getAccountSettings,
  getActivity,
  getBills,
  getChores,
  getDepartureReminders,
  getLiveInvite,
  getExpensesAndSplits,
  getHouseCategories,
  getNotices,
  getSettlements,
  getShoppingItems,
  hasPushSubscription,
  requireHouse,
} from "@/lib/data";
import { NoticeBoard } from "@/components/notices/NoticeBoard";
import { SoloInvite } from "@/components/house/SoloInvite";
import { DepartureReminders } from "@/components/housemates/DepartureReminders";
import { RentSetupPopup } from "@/components/house/RentSetupPopup";
import { RentSplitNudge } from "@/components/house/RentSplitNudge";
import { RentDayHint } from "@/components/house/RentDayHint";
import { PaymentAlertsPrompt } from "@/components/push/PaymentAlertsPrompt";
import { describePayment, latestPaymentTo, paymentTypesOff } from "@/lib/paymentAlerts";
import { displayDue } from "@/lib/billEngine";
import { todayISO } from "@/lib/recurrence";
import { StarterTemplates } from "@/components/expenses/StarterTemplates";
import { EXPENSE_TEMPLATES, unusedTemplates } from "@/lib/expenseTemplates";
import { buildCatLookup } from "@/lib/categories";
import { CountUp } from "@/components/app/CountUp";
import { computeBalances } from "@/lib/balances";
import { netCents, buildPlan } from "@/lib/settle";
import { getRate } from "@/lib/rates";
import { formatMoney, formatConverted, firstName, ukToday } from "@/lib/format";
import { RelativeDay, TimeAgo } from "@/components/LocalTime";
import { Avatar } from "@/components/Avatar";
import {
  IconArrowRight,
  IconBroom,
  IconCart,
  IconPlus,
  IconReceipt,
  IconRepeat,
} from "@/components/icons";
import type { MemberWithProfile } from "@/lib/types";
import { SpendingPanel } from "@/components/spending/SpendingPanel";
import { BudgetCard } from "@/components/spending/BudgetCard";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { user, profile, house, members } = await requireHouse();
  const simplified = house.settle_mode === "simplified";
  // Admin powers key off houses.created_by (it moves with an admin handover).
  const isAdmin = house.created_by === user.id;
  const [
    { expenses, splits },
    bills,
    chores,
    activity,
    categories,
    account,
    notices,
    shopping,
    settlements,
    departures,
    liveInvite,
    pushElsewhere,
  ] = await Promise.all([
    getExpensesAndSplits(house.id),
    getBills(house.id),
    getChores(house.id),
    getActivity(house.id, 8),
    getHouseCategories(house.id),
    getAccountSettings(),
    getNotices(house.id, 200),
    getShoppingItems(house.id),
    simplified ? getSettlements(house.id) : Promise.resolve([]),
    isAdmin ? getDepartureReminders(house.id, members.map((m) => m.user_id)) : Promise.resolve([]),
    isAdmin && members.length === 1 ? getLiveInvite(house.id) : Promise.resolve(null),
    hasPushSubscription(),
  ]);

  // The user's own share spent in the current calendar month (for the budget).
  const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const dateById = new Map(expenses.map((e) => [e.id, e.date]));
  let spentThisMonth = 0;
  for (const s of splits) {
    if (s.user_id !== user.id) continue;
    const dt = dateById.get(s.expense_id);
    if (dt && new Date(`${dt}T00:00:00`).getTime() >= startOfMonth) {
      spentThisMonth += Number(s.amount_owed);
    }
  }

  const balances = computeBalances(expenses, splits, user.id, settlements);
  const memberOf = (id: string | null): MemberWithProfile | undefined =>
    members.find((m) => m.user_id === id);

  // Simplified settle mode: the headline numbers and the per-person list come
  // from the fewest-payments plan, so the dashboard always agrees with the
  // settle card on Housemates. Pairwise sums would disagree after a rerouted
  // payment (paying Sam can cover what you owed Alex).
  const nets = simplified ? netCents(expenses, splits, settlements) : {};
  const plan = simplified ? buildPlan(nets) : [];
  // Exact pence, the same numbers the settle card and settle_sweep() use.
  const myNetCents = nets[user.id] ?? 0;
  const youOwe = simplified ? Math.max(0, -myNetCents) / 100 : balances.totalYouOwe;
  const youAreOwed = simplified ? Math.max(0, myNetCents) / 100 : balances.totalYouAreOwed;
  const personRows = simplified
    ? plan
        .filter((t) => t.from === user.id || t.to === user.id)
        .map((t) => ({
          userId: t.from === user.id ? t.to : t.from,
          amount: t.amount,
          direction: (t.from === user.id ? "you_owe" : "owes_you") as "you_owe" | "owes_you",
        }))
    : balances.pairwise;

  // Optional per-user second currency: shows an approximate "≈ $X" under house
  // totals. Only fetch a rate when the user picked a currency other than the
  // house's; a failed/absent rate just leaves `display` null (no second line).
  // Defaults to GBP when the user hasn't picked one: HouseSync is UK-first, so
  // a house running in USD still shows pounds without configuring anything.
  const displayCurrency = account?.display_currency ?? "GBP";
  const displayRate =
    displayCurrency !== house.currency ? await getRate(house.currency, displayCurrency) : null;
  const display = displayRate ? { currency: displayCurrency, rate: displayRate } : null;

  // Data for the interactive spending explorer (computed client-side per scope).
  const spendExpenses = expenses.map((e) => ({
    id: e.id,
    amount: Number(e.amount),
    category: e.category,
    date: e.date,
  }));
  const spendSplits = splits.map((s) => ({
    expense_id: s.expense_id,
    user_id: s.user_id,
    amount_owed: Number(s.amount_owed),
  }));
  const spendMembers = members.map((m) => ({
    id: m.user_id,
    name: m.profile?.name ?? "Housemate",
    color: m.profile?.avatar_color ?? "#6f53f5",
  }));
  const spendCategories = categories.map((c) => ({
    code: c.code,
    name: c.name,
    emoji: c.emoji,
    color: c.color,
  }));

  // Same due-date rule as the Bills page: a cycle that already went out and is
  // still ahead is the one people are paying, so count down to that.
  const billToday = todayISO();
  const autoDuesByBill = new Map<string, string[]>();
  for (const e of expenses) {
    if (!e.bill_id || !e.auto_cycle || !e.cycle_due) continue;
    const arr = autoDuesByBill.get(e.bill_id) ?? [];
    arr.push(e.cycle_due);
    autoDuesByBill.set(e.bill_id, arr);
  }
  const upcomingBills = bills
    .filter((b) => b.active && b.next_due_date)
    .map((b) => ({ ...b, shownDue: displayDue(b.next_due_date, autoDuesByBill.get(b.id) ?? [], billToday).due }))
    .sort((a, b) => (a.shownDue ?? "9999").localeCompare(b.shownDue ?? "9999"))
    .slice(0, 3);

  // The house's rent bill (set-up creates one with category "rent"; a manually
  // added one that reads as rent counts too). Only its payer gets the
  // join-reminder sheet, because only they can bring the newcomer into it.
  const rentBill =
    bills.find((b) => b.active && (b.category === "rent" || /\brent\b/i.test(b.title))) ?? null;
  const rentPayerId = rentBill ? rentBill.paid_by : null;

  // The "Don't miss a payment" pop-up's reason: the latest payment someone
  // made this person in the last fortnight, if there is one.
  const latestPayment = latestPaymentTo(user.id, expenses, splits, settlements, Date.now());
  const recentPayment = latestPayment
    ? describePayment(latestPayment, (id) => memberOf(id)?.profile?.name, house.currency, new Date())
    : null;

  const choresDue = chores
    .filter((c) => c.status === "todo")
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"))
    .slice(0, 4);

  // Compact shopping preview: oldest unbought items first (matches /shopping).
  const shoppingToBuy = shopping.filter((i) => !i.checked);
  const shoppingPreview = shoppingToBuy.slice(0, 4);

  return (
    <>
      {/* Fixed overlays live outside the space-y wrapper so mounting them
          never hands the first card a sibling margin (the page would jump). */}
      {/* One-time "Rent's set up" pop-up straight after set-up. */}
      <RentSetupPopup />

      {/* Notifications off, or the payment ones are: one reason, one tap. It
          waits for the pop-ups above and never stacks on another sheet. */}
      <PaymentAlertsPrompt
        userId={user.id}
        userCreatedAt={user.created_at}
        offTypes={paymentTypesOff(account)}
        recent={recentPayment}
        pushElsewhere={pushElsewhere}
      />

      {/* Someone joined and the rent split doesn't include them yet: remind
          the payer once per join. Mounted even while solo so the device
          records the starting roster and the FIRST joiner triggers it too. */}
      {rentBill && rentPayerId === user.id && (
        <RentSplitNudge
          houseId={house.id}
          houseName={house.name}
          currency={house.currency}
          members={members.map((m) => ({
            id: m.user_id,
            name: m.profile?.name ?? "A housemate",
            color: m.profile?.avatar_color ?? null,
            avatarUrl: m.profile?.avatar_url ?? null,
          }))}
          bill={{ id: rentBill.id, amount: Number(rentBill.amount) }}
        />
      )}

    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Hi {firstName(profile?.name)} 👋
        </h1>
        <p className="text-sm text-slate-500">Here&apos;s how {house.name} is doing.</p>
      </div>

      {/* Balance summary */}
      <section className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">You owe</p>
          <p className="mt-1 text-2xl font-bold text-red-600">
            <CountUp value={youOwe} currency={house.currency} />
          </p>
          {display && (
            <p className="mt-0.5 text-xs text-slate-400">
              {formatConverted(youOwe, house.currency, display)}
            </p>
          )}
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium text-slate-500">You&apos;re owed</p>
          <p className="mt-1 text-2xl font-bold text-mint-600">
            <CountUp value={youAreOwed} currency={house.currency} />
          </p>
          {display && (
            <p className="mt-0.5 text-xs text-slate-400">
              {formatConverted(youAreOwed, house.currency, display)}
            </p>
          )}
        </div>
      </section>

      {/* Admin only: someone left or was removed and the house still counts
          them in (bill splits, bills they paid, money not settled). */}
      {departures.length > 0 && (
        <DepartureReminders
          houseId={house.id}
          viewerId={user.id}
          currency={house.currency}
          payerNames={Object.fromEntries(
            members.map((m) => [m.user_id, m.profile?.name?.trim().split(/\s+/)[0] || "A housemate"]),
          )}
          reminders={departures}
        />
      )}

      {/* On your own, the invite is the one thing that makes the app work, so
          it leads the page. Its corner x hides it here; the House tab keeps
          the invite for as long as the house has one member. */}
      {members.length === 1 && (
        <SoloInvite houseId={house.id} houseName={house.name} canCreate={isAdmin} current={liveInvite} />
      )}

      {/* A rent day but no rent bill: rent is neither tracked nor reminded,
          and the day is only a label in Settings. One tap sets it up. */}
      {!rentBill && house.rent_due_day != null && (
        <RentDayHint houseId={house.id} rentDay={house.rent_due_day} />
      )}

      {/* Housemates in but no costs yet: one-tap starters lead the page, so
          the first split lands inside the first minute. After the first few
          expenses, a slimmer nudge offers what's left, then it retires. */}
      {members.length > 1 && expenses.length < 3 && (
        <StarterTemplates
          templates={(expenses.length === 0
            ? EXPENSE_TEMPLATES
            : unusedTemplates(expenses.map((e) => e.title))
          ).map((t) => ({ ...t, emoji: buildCatLookup(categories)(t.category).emoji }))}
          memberCount={members.length}
          variant={expenses.length === 0 ? "fresh" : "follow"}
        />
      )}

      {/* Spending explorer */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-slate-900">Spending</h2>
          <Link href="/insights" className="text-xs font-medium text-brand-600 hover:underline">
            Insights
          </Link>
        </div>
        <BudgetCard
          userId={user.id}
          currency={house.currency}
          spentThisMonth={spentThisMonth}
          initialBudget={account?.monthly_budget ?? null}
          display={display}
        />
        <SpendingPanel
          expenses={spendExpenses}
          splits={spendSplits}
          members={spendMembers}
          categories={spendCategories}
          meId={user.id}
          currency={house.currency}
          today={ukToday()}
          display={display}
        />
      </section>

      {/* Per-person breakdown */}
      {personRows.length > 0 ? (
        <section className="card divide-y divide-slate-100">
          {personRows.map((p) => {
            const m = memberOf(p.userId);
            return (
              <div key={p.userId} className="flex items-center gap-3 p-3.5">
                <Avatar name={m?.profile?.name} color={m?.profile?.avatar_color} avatarUrl={m?.profile?.avatar_url} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {m?.profile?.name ?? "Housemate"}
                  </p>
                  <p className="text-xs text-slate-500">
                    {p.direction === "you_owe" ? "You owe them" : "Owes you"}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={`text-sm font-semibold ${
                      p.direction === "you_owe" ? "text-red-600" : "text-mint-600"
                    }`}
                  >
                    {formatMoney(p.amount, house.currency)}
                  </p>
                  {display && (
                    <p className="text-[11px] text-slate-400">
                      {formatConverted(p.amount, house.currency, display)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          <Link
            href="/housemates"
            className="flex items-center justify-center gap-1 p-3 text-sm font-semibold text-brand-600 hover:bg-slate-50"
          >
            Settle up <IconArrowRight className="h-4 w-4" />
          </Link>
        </section>
      ) : members.length === 1 || expenses.length === 0 ? null : ( // the invite/starter cards above own this slot until there's real history
        <section className="card p-4 text-center text-sm text-slate-500">
          You&apos;re all square. Nothing owed either way 🎉
        </section>
      )}

      {/* Quick actions */}
      <section className="grid grid-cols-3 gap-3">
        <QuickAction href="/expenses/new" label="Add expense" Icon={IconPlus} primary />
        <QuickAction href="/bills/new" label="Add bill" Icon={IconRepeat} />
        <QuickAction href="/chores/new" label="Add chore" Icon={IconBroom} />
      </section>

      {/* House noticeboard */}
      <NoticeBoard
        houseId={house.id}
        currentUserId={user.id}
        initialNotices={notices}
        members={members}
      />

      {/* Upcoming bills */}
      <Section title="Upcoming bills" href="/bills" linkLabel="All bills">
        {upcomingBills.length === 0 ? (
          <Empty icon={<IconRepeat className="h-5 w-5" />} text="No recurring bills yet." />
        ) : (
          <ul className="card divide-y divide-slate-100">
            {upcomingBills.map((b) => (
              <li key={b.id} className="flex items-center gap-3 p-3.5">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-50 text-brand-600">
                  <IconRepeat className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{b.title}</p>
                  <p className="text-xs text-slate-500">
                    {b.shownDue ? (
                      <>
                        Due <RelativeDay date={b.shownDue} />
                      </>
                    ) : (
                      b.frequency
                    )}
                  </p>
                </div>
                <p className="text-sm font-semibold text-slate-700">
                  {formatMoney(Number(b.amount), house.currency)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* Shopping list preview */}
      <Section
        title={
          shoppingToBuy.length > 0 ? `Shopping list (${shoppingToBuy.length} to buy)` : "Shopping list"
        }
        href="/shopping"
        linkLabel="Full list"
      >
        {shoppingPreview.length === 0 ? (
          <Empty icon={<IconCart className="h-5 w-5" />} text="Nothing on the shopping list." />
        ) : (
          <ul className="card divide-y divide-slate-100">
            {shoppingPreview.map((i) => {
              const m = memberOf(i.added_by);
              return (
                <li key={i.id} className="flex items-center gap-3 p-3.5">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-mint-100 text-mint-600">
                    <IconCart className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium text-slate-800">
                      <span className="truncate">{i.name}</span>
                      {i.quantity && (
                        <span className="chip shrink-0 bg-slate-100 text-slate-500">
                          {i.quantity}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500">
                      Added by {m?.profile?.name ?? "a housemate"}
                    </p>
                  </div>
                </li>
              );
            })}
            {shoppingToBuy.length > shoppingPreview.length && (
              <li>
                <Link
                  href="/shopping"
                  className="flex items-center justify-center gap-1 p-3 text-sm font-semibold text-brand-600 hover:bg-slate-50"
                >
                  {shoppingToBuy.length - shoppingPreview.length} more{" "}
                  <IconArrowRight className="h-4 w-4" />
                </Link>
              </li>
            )}
          </ul>
        )}
      </Section>

      {/* Chores due */}
      <Section title="Chores due" href="/chores" linkLabel="All chores">
        {choresDue.length === 0 ? (
          <Empty icon={<IconBroom className="h-5 w-5" />} text="No chores on the rota yet." />
        ) : (
          <ul className="card divide-y divide-slate-100">
            {choresDue.map((c) => {
              const m = memberOf(c.assigned_to);
              const overdue =
                c.due_date && new Date(c.due_date) < new Date(new Date().toDateString());
              return (
                <li key={c.id} className="flex items-center gap-3 p-3.5">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-amber-50 text-amber-600">
                    <IconBroom className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{c.title}</p>
                    <p className="text-xs text-slate-500">
                      {m?.profile?.name ? `${m.profile.name} · ` : ""}
                      {c.due_date ? (
                        <RelativeDay
                          date={c.due_date}
                          className={overdue ? "font-medium text-red-500" : ""}
                        />
                      ) : (
                        "no due date"
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {/* Recent activity */}
      <Section title="Recent activity">
        {activity.length === 0 ? (
          <Empty icon={<IconReceipt className="h-5 w-5" />} text="Nothing has happened yet." />
        ) : (
          <ul className="card divide-y divide-slate-100">
            {activity.map((a) => {
              const m = memberOf(a.user_id);
              return (
                <li key={a.id} className="flex items-center gap-3 p-3.5">
                  <Avatar name={m?.profile?.name} color={m?.profile?.avatar_color} avatarUrl={m?.profile?.avatar_url} size="sm" />
                  <p className="min-w-0 flex-1 text-sm text-slate-700">
                    <span className="font-medium">{m?.profile?.name ?? "Someone"}</span>{" "}
                    {a.message}
                  </p>
                  <TimeAgo date={a.created_at} className="shrink-0 text-xs text-slate-400" />
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
    </>
  );
}

function QuickAction({
  href,
  label,
  Icon,
  primary = false,
}: {
  href: string;
  label: string;
  Icon: (p: { className?: string }) => React.ReactNode;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center text-xs font-semibold shadow-card transition-colors ${
        primary
          ? "border-brand-600 bg-brand-600 text-white hover:bg-brand-700"
          : "border-slate-100 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      <Icon className="h-5 w-5" />
      {label}
    </Link>
  );
}

function Section({
  title,
  href,
  linkLabel,
  children,
}: {
  title: string;
  href?: string;
  linkLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {href && (
          <Link href={href} className="text-xs font-medium text-brand-600 hover:underline">
            {linkLabel}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="card flex items-center gap-3 p-4 text-sm text-slate-500">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-400">
        {icon}
      </span>
      {text}
    </div>
  );
}
