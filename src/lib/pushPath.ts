import { getSiteUrl } from "@/lib/env";

/**
 * The part of an address after the site's own name. The apps and the service
 * worker only open in-app paths ("/housemates"), so a full address on a push
 * would open nothing (an app) or the front page (a browser).
 */
export function inAppPath(url: string | undefined): string | undefined {
  if (!url || url.startsWith("/")) return url;
  try {
    const to = new URL(url);
    if (to.origin === new URL(getSiteUrl()).origin) return `${to.pathname}${to.search}${to.hash}`;
  } catch {
    /* not an address: leave it for the app's own check */
  }
  return url;
}
