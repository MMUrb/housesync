// An invite link works for a week, so its code must not sit in full in visit
// counts, error reports or alert emails. The first four characters stay: enough
// to tell two links apart when counting, useless for getting in. Also catches
// the code inside a sign-in address (?next=%2Fhouse%2Fjoin%2F...).
const INVITE_PATH = /(house(?:\/|%2F)join(?:\/|%2F)[a-z0-9]{4})[a-z0-9]+/gi;

export function hideInviteCode(text: string): string {
  return text.replace(INVITE_PATH, "$1***");
}
