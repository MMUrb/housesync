"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";
import { hideInviteCode } from "@/lib/hideInviteCode";

/** Vercel's page-speed numbers, without sending it anyone's invite code. */
export function PageSpeed() {
  return <SpeedInsights beforeSend={(e) => ({ ...e, url: hideInviteCode(e.url) })} />;
}
