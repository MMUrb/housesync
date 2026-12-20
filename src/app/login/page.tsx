import { Suspense } from "react";
import { LoginForm } from "@/components/auth/LoginForm";
import { NotConfigured } from "@/components/NotConfigured";
import { HomeLogoLink } from "@/components/HomeLogoLink";
import { BackHomeButton } from "@/components/BackHomeButton";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata = { title: "Sign in" };

/*
 * Layout ("style 7", approved 20/12/2026): a large app-icon mark, the welcome line, the email form
 * first, then Apple and Google as two logo buttons. On phones (and in the iOS/Android apps, which
 * load this page) the Create account link and the terms are pinned to the bottom of the screen; on
 * wider screens everything sits together in the middle.
 */
export default function LoginPage() {
  if (!isSupabaseConfigured) return <NotConfigured />;

  return (
    <main className="relative mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-[calc(1rem_+_env(safe-area-inset-bottom))] pt-[calc(3.75rem_+_env(safe-area-inset-top))] sm:justify-center sm:py-10">
      <BackHomeButton className="absolute left-4 [top:calc(1rem_+_env(safe-area-inset-top))]" />
      <HomeLogoLink className="mx-auto" markOnly />

      <Suspense fallback={<div className="mt-8 h-96 animate-pulse rounded-2xl bg-slate-100" />}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
