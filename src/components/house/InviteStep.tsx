"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { InviteLink } from "@/components/house/InviteLink";
import { SetupDots } from "@/components/house/SetupDots";
import { createInvite, INVITE_DAYS, type Invite } from "@/lib/invites";

/**
 * The last step of set-up. A house of one can't split anything, and most
 * people who don't invite anyone on day one never come back, so the link is
 * ready to send before they reach the app. Always skippable.
 */
export function InviteStep({
  houseId,
  houseName,
  onDone,
}: {
  houseId: string;
  houseName: string;
  /** Defaults to the home screen. */
  onDone?: () => void;
}) {
  const router = useRouter();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let gone = false;
    setFailed(false);
    createInvite(houseId).then(
      (i) => !gone && setInvite(i),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [houseId, attempt]);

  function done() {
    if (onDone) return onDone();
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <div>
      <SetupDots step={3} />
      <h1 className="mt-8 text-[27px] font-extrabold leading-tight tracking-tight text-slate-900">
        Who do you live with?
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        Drop this in the group chat and they can join you in{" "}
        <span className="font-semibold text-slate-700">{houseName}</span>.
      </p>

      {/* You, and a row of places that runs off the edge: a house has no size limit. */}
      <div
        className="mt-6 flex gap-2.5 overflow-hidden [mask-image:linear-gradient(to_right,black_45%,transparent)]"
        aria-hidden="true"
      >
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">
          You
        </span>
        {Array.from({ length: 8 }, (_, i) => (
          <span
            key={i}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 border-dashed border-slate-300 text-slate-300 dark:border-white/20 dark:text-white/25"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z" />
            </svg>
          </span>
        ))}
      </div>

      <div className="mt-6">
        {invite ? (
          <InviteLink
            invite={invite}
            houseName={houseName}
            layout="stacked"
            onShared={() => setSent(true)}
          >
            <p className="text-xs leading-relaxed text-slate-400">
              One link for everyone, however many of you there are. It works for {INVITE_DAYS} days,
              and you can turn it off any time in the House tab.
            </p>
          </InviteLink>
        ) : failed ? (
          <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-white/5">
            Couldn&apos;t make your link just now.{" "}
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="font-semibold text-brand-600 hover:underline"
            >
              Try again
            </button>
            , or invite them later from the House tab.
          </div>
        ) : (
          <div className="space-y-2.5" role="status" aria-label="Making your link">
            <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-white/10" />
            <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-white/10" />
            <div className="h-11 animate-pulse rounded-xl bg-slate-100 dark:bg-white/10" />
          </div>
        )}
      </div>

      {sent ? (
        <button type="button" onClick={done} className="btn-primary btn-block mt-6 py-3">
          <span className="max-w-[16rem] truncate">Go to {houseName}</span> →
        </button>
      ) : (
        <button
          type="button"
          onClick={done}
          className="mx-auto mt-5 block px-4 py-2 text-sm font-semibold text-slate-400 hover:text-slate-600"
        >
          Skip for now
        </button>
      )}
    </div>
  );
}
