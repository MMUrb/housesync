"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { InviteLink } from "@/components/house/InviteLink";
import { confirmSheet } from "@/components/app/ConfirmSheet";
import { formatDate } from "@/lib/format";
import { createInvite, INVITE_DAYS, turnOffInvites, type Invite } from "@/lib/invites";

const DAY = 24 * 60 * 60 * 1000;

/**
 * The house admin's invite link: one at a time, good for a week, and theirs to
 * turn off. Everyone else sees who to ask.
 */
export function InviteBox({
  houseId,
  houseName,
  canCreate,
  adminName,
  current = null,
}: {
  houseId: string;
  houseName?: string;
  /** True for the house admin (houses.created_by); only they can make links. */
  canCreate: boolean;
  adminName?: string | null;
  /** The link that's already live, if there is one. */
  current?: Invite | null;
}) {
  const router = useRouter();
  const [invite, setInvite] = useState<Invite | null>(current);
  const [turnedOff, setTurnedOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Milliseconds left; null until mounted, so the server and the first paint
  // agree. Counted down from the server's own figure, so a phone with the wrong
  // time can't hide a working link. The app can stay open for days, so it's
  // looked at again whenever they come back.
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!invite) return setLeft(null);
    const ends = Date.now() + invite.ttlSeconds * 1000;
    const look = () => setLeft(ends - Date.now());
    look();
    const t = window.setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, [invite]);

  // Made, topped up or turned off somewhere else (another screen or phone).
  const currentCode = current?.code ?? null;
  const currentEnds = current?.expiresAt ?? null;
  const latest = useRef(current);
  latest.current = current;
  useEffect(() => {
    setInvite(latest.current);
    if (currentCode) setTurnedOff(false);
  }, [currentCode, currentEnds]);

  if (!canCreate) {
    return (
      <p className="text-sm leading-relaxed text-slate-500">
        Only {adminName?.trim() || "the house admin"} can invite people. Ask them to send a link.
      </p>
    );
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setInvite(await createInvite(houseId));
      setTurnedOff(false);
      router.refresh(); // the other screens show this link too
    } catch {
      setError("Couldn't make a link just now. Try again in a moment.");
    }
    setBusy(false);
  }

  async function turnOff() {
    const ok = await confirmSheet({
      title: "Turn off this invite link?",
      body: "Anyone who hasn't joined yet will need a new one.",
      confirmLabel: "Turn off link",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await turnOffInvites(houseId);
      setInvite(null);
      setTurnedOff(true);
      router.refresh();
    } catch {
      setError("Couldn't turn the link off just now. Try again in a moment.");
    }
    setBusy(false);
  }

  if (!invite || (left !== null && left <= 0)) {
    return (
      <div className="space-y-2">
        {(turnedOff || invite) && (
          <p className="text-sm font-medium text-slate-600" role="status">
            {turnedOff ? "That link is off. Nobody can join with it now." : "Your last link has run out."}
          </p>
        )}
        <button type="button" onClick={create} disabled={busy} className="btn-primary btn-block">
          {busy ? "Making a link…" : turnedOff || invite ? "Create a new link" : "Create invite link"}
        </button>
        <p className="text-xs leading-relaxed text-slate-400">
          A link works for {INVITE_DAYS} days, or until someone leaves the house. You can turn it
          off any time.
        </p>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <InviteLink invite={invite} houseName={houseName}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs leading-relaxed text-slate-400">
          Works until{" "}
          <span className="font-semibold text-slate-600">{formatDate(invite.expiresAt)}</span>, or
          until someone leaves the house.
          {left !== null && left < 2 * DAY && (
            <>
              {" "}
              <button
                type="button"
                onClick={create}
                disabled={busy}
                className="font-semibold text-brand-600 hover:underline disabled:opacity-50"
              >
                Give it a fresh {INVITE_DAYS} days
              </button>
            </>
          )}
        </p>
        <button
          type="button"
          onClick={turnOff}
          disabled={busy}
          className="-my-1 shrink-0 py-1 text-xs font-semibold text-red-600 hover:underline disabled:opacity-50"
        >
          Turn off
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </InviteLink>
  );
}
