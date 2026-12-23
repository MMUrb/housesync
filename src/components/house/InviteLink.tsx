"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { inviteMessage, inviteUrl, shareInvite, type Invite } from "@/lib/invites";

/**
 * The ways to hand over a live invite link: WhatsApp, the phone's own share
 * sheet, copy, and a QR code for someone in the same room. Used by the last
 * step of set-up ("stacked", WhatsApp leading) and by the House tab.
 */
export function InviteLink({
  invite,
  houseName,
  layout = "row",
  onShared,
  children,
}: {
  invite: Invite;
  houseName?: string;
  layout?: "row" | "stacked";
  /** Called once they've sent or copied it. */
  onShared?: () => void;
  /** Small print, between the link and the QR code. */
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const url = inviteUrl(invite.code);
  const lead = inviteMessage(houseName);
  const stacked = layout === "stacked";

  function flashCopied() {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    onShared?.();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      flashCopied();
    } catch {
      /* clipboard unavailable */
    }
  }

  async function share() {
    const how = await shareInvite(invite, { title: "Join my house on HouseSync", text: lead });
    if (how === "copied") flashCopied();
    else if (how === "shared") onShared?.();
  }

  const whatsapp = (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(`${lead} ${url}`)}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onShared}
      className={`flex items-center justify-center gap-2 rounded-xl bg-[#25d366] font-semibold text-white transition hover:bg-[#1ebe5b] ${
        stacked ? "py-3 text-[15px]" : "py-2.5 text-sm"
      }`}
    >
      <WhatsAppIcon /> {stacked ? "Send on WhatsApp" : "WhatsApp"}
    </a>
  );
  const other = (
    <button
      type="button"
      onClick={share}
      className={
        stacked
          ? "btn-secondary btn-block py-3 text-[15px]"
          : "btn-primary flex items-center justify-center gap-2 py-2.5"
      }
    >
      <ShareIcon /> {stacked ? "Share another way" : "Share"}
    </button>
  );

  return (
    <div className="space-y-3">
      {stacked ? (
        <div className="space-y-2.5">
          {whatsapp}
          {other}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {other}
          {whatsapp}
        </div>
      )}

      <button
        type="button"
        onClick={copy}
        className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition hover:bg-slate-100"
      >
        <LinkIcon />
        <span className="min-w-0 flex-1 truncate text-sm text-slate-600">{url}</span>
        <span
          aria-live="polite"
          className={`shrink-0 text-sm font-semibold ${copied ? "text-mint-600" : "text-brand-600"}`}
        >
          {copied ? "Copied!" : "Copy"}
        </span>
      </button>

      {children}

      <button
        type="button"
        onClick={() => setShowQr((v) => !v)}
        aria-expanded={showQr}
        className="-my-1 py-1 text-xs font-medium text-slate-500 transition hover:text-slate-700"
      >
        {showQr ? "Hide QR code" : "📷 Show a QR code to scan in person"}
      </button>
      {showQr && (
        <div className="flex items-center gap-4 rounded-xl border border-slate-200 p-3">
          <div className="shrink-0 rounded-lg bg-white p-2 ring-1 ring-slate-100">
            <QRCodeSVG value={url} size={92} level="M" />
          </div>
          <div className="text-sm">
            <p className="font-semibold text-slate-700">Scan to join</p>
            <p className="mt-0.5 text-slate-500">
              Point any phone camera at this to open the invite.
            </p>
            <p className="mt-1 text-slate-400">
              Code: <span className="font-mono font-semibold text-slate-600">{invite.code}</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function ShareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
      <path d="M12 16V3M8 7l4-4 4 4" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-slate-400"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
      <path d="M15 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-2-1.2 7.4 7.4 0 0 1-1.4-1.7c-.1-.2 0-.4.1-.5l.4-.4c.1-.2.2-.3.2-.5.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3c-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.3 3.9.6.3 1.1.4 1.5.5.6.2 1.1.2 1.6.1.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2-.1-.1-.2-.2-.5-.3z" />
    </svg>
  );
}
