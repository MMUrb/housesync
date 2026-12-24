export const NO_ANSWER = "Couldn't reach HouseSync. Check your signal and try again.";

/**
 * What went wrong, in words. Errors from the database library are plain
 * objects, not Errors, so String(err) would show people "[object Object]".
 * Empty when there's nothing to say.
 */
export function errorText(err: unknown): string {
  const message = typeof err === "string" ? err : (err as { message?: unknown } | null | undefined)?.message;
  if (typeof message !== "string") return "";
  if (/failed to fetch|fetch failed|load failed|networkerror|network request failed|connection was lost|appears to be offline|abort|timed? ?out/i.test(message)) {
    return NO_ANSWER;
  }
  return message;
}
