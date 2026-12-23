import { formatDate } from "@/lib/format";
import { INVITE_DAYS } from "@/lib/invites";

/** The join page for a link that works. `children` = the join or sign-up buttons. */
export function LiveInviteCard({
  houseName,
  memberCount,
  expiresAt,
  children,
}: {
  houseName: string;
  memberCount: number;
  expiresAt: string | Date | null;
  children: React.ReactNode;
}) {
  return (
    <div className="card p-6 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-100 text-2xl">
        🏠
      </div>
      <p className="mt-3 text-sm text-slate-500">You&apos;ve been invited to join</p>
      <h1 className="text-2xl font-bold text-slate-900">{houseName}</h1>
      <p className="mt-1 text-sm text-slate-600">
        {memberCount} {memberCount === 1 ? "housemate" : "housemates"} already here
      </p>
      <div className="mt-6">{children}</div>
      {expiresAt && (
        <p className="mt-4 text-xs text-slate-400">This link works until {formatDate(expiresAt)}.</p>
      )}
    </div>
  );
}

/** The join page for a link that's run out or been turned off. Never names the house. */
export function EndedInviteCard({ children }: { children?: React.ReactNode }) {
  return (
    <div className="card p-6 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-slate-100 text-2xl">
        ⏱️
      </div>
      <h1 className="mt-3 text-xl font-bold text-slate-900">This invite link has ended</h1>
      <p className="mt-1 text-sm text-slate-600">
        It&apos;s more than {INVITE_DAYS} days old, or it was turned off. Ask the person who sent it
        for a new one.
      </p>
      {children}
    </div>
  );
}
