import { Capacitor } from "@capacitor/core";
import { createClient } from "@/lib/supabase/client";
import { getSiteUrl } from "@/lib/env";

/**
 * Invite links (migration 0065): only the house admin can make one, a house
 * has one at a time, and it works for 7 days for anyone who taps it. It ends
 * sooner if the admin turns it off, or anyone leaves or is removed.
 */
export const INVITE_DAYS = 7;

/** What the link arrives with. No countdown in it: people read messages late. */
export function inviteMessage(houseName?: string) {
  return `Join ${houseName ? `"${houseName}"` : "our house"} on HouseSync 🏠 We split rent, bills & chores on here:`;
}

export type Invite = {
  code: string;
  /** When it stops working, by the server's clock. */
  expiresAt: string;
  /** Seconds left when the server answered, for phones whose clock is wrong. */
  ttlSeconds: number;
};

/** What the database sends back for a link. Null when there isn't one. */
export function readInvite(data: unknown): Invite | null {
  const row = data as { code?: string; expires_at?: string; ttl_seconds?: number } | null;
  if (!row?.code || !row.expires_at || typeof row.ttl_seconds !== "number") return null;
  return { code: row.code, expiresAt: row.expires_at, ttlSeconds: row.ttl_seconds };
}

export function inviteUrl(code: string) {
  return `${getSiteUrl()}/house/join/${code}`;
}

/** The house's link: a new one, or the live one with a fresh 7 days. */
export async function createInvite(houseId: string): Promise<Invite> {
  const { data, error } = await createClient().rpc("create_house_invite", { p_house_id: houseId });
  if (error) throw error;
  const invite = readInvite(data);
  if (!invite) throw new Error("No invite link came back");
  return invite;
}

/** Switches off every live link for the house. People already in stay in. */
export async function turnOffInvites(houseId: string): Promise<void> {
  const { error } = await createClient().rpc("turn_off_house_invites", { p_house_id: houseId });
  if (error) throw error;
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/**
 * The phone's own share sheet in the apps, the browser's where it has one,
 * otherwise the link goes on the clipboard. The web share sheet needs a fresh
 * tap, so when it refuses (the tap was spent on a confirm sheet or a network
 * call) we copy instead.
 */
export async function shareInvite(
  invite: Invite,
  opts: { title: string; text: string; dialogTitle?: string },
): Promise<ShareResult> {
  const url = inviteUrl(invite.code);
  if (Capacitor.isNativePlatform()) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({ title: opts.title, text: opts.text, url, dialogTitle: opts.dialogTitle });
      return "shared";
    } catch {
      return "cancelled";
    }
  }
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({ title: opts.title, text: opts.text, url });
      return "shared";
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "NotAllowedError")) return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
