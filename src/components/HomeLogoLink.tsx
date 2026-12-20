"use client";

import Link from "next/link";
import { Logo, LogoMark } from "@/components/Logo";
import { confirmLeave } from "@/lib/leaveGuard";

/**
 * The HouseSync wordmark, always linking home, with a leave-confirm guard.
 * `markOnly` shows just the app-icon mark (used large on the sign-in page).
 */
export function HomeLogoLink({
  className = "",
  logoClassName = "",
  markOnly = false,
}: {
  className?: string;
  logoClassName?: string;
  markOnly?: boolean;
}) {
  return (
    <Link
      href="/"
      aria-label="HouseSync home"
      className={className}
      onClick={(e) => {
        if (!confirmLeave()) e.preventDefault();
      }}
    >
      {markOnly ? (
        <LogoMark className={logoClassName || "h-14 w-14"} />
      ) : (
        <Logo className={logoClassName} />
      )}
    </Link>
  );
}
