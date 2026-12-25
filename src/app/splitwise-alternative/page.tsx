import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { HomeLogoLink } from "@/components/HomeLogoLink";
import { ThemeIconButton } from "@/components/ThemeIconButton";
import { StoreBadges } from "@/components/StoreBadges";

// Every line about Splitwise was checked on the date below against the pages in
// SOURCES. UK rules on comparative adverts want claims that are true, current
// and checkable, so if one changes, change it here and move the date.
const CHECKED = "24 December 2026";

const SOURCES = [
  { label: "Splitwise on the UK App Store", href: "https://apps.apple.com/gb/app/splitwise/id458023433" },
  { label: "Splitwise Pro", href: "https://www.splitwise.com/pro" },
  { label: "Wise", href: "https://wise.com/gb/blog/splitwise-vs-wise" },
  {
    label: "Which?",
    href: "https://www.which.co.uk/news/article/monzo-launches-bill-splitting-feature-aHhw80T1YDyN",
  },
];

const ROWS: { what: string; us: string; them: string }[] = [
  { what: "Adding expenses", us: "No daily limit", them: "Daily limit" },
  { what: "Ads", us: "None", them: "Yes" },
  { what: "Searching old expenses", us: "Included", them: "Full search needs Pro" },
  { what: "Rent and repeating bills", us: "Yes", them: "Yes" },
  { what: "Chore rota", us: "Yes", them: "No" },
  { what: "Shared shopping list", us: "Yes", them: "No" },
  { what: "House chat", us: "Yes", them: "Comments on expenses only" },
  { what: "Paying a housemate", us: "Monzo, PayPal and Revolut links", them: "Pay by bank in the app" },
  { what: "Receipts", us: "Add a photo", them: "Scanning needs Pro" },
];

const title = "A free Splitwise alternative for shared houses";
const description =
  "HouseSync and Splitwise side by side for UK shared houses: limits, ads, search, bills, chores, shopping and paying each other back.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/splitwise-alternative" },
  openGraph: { title, description, url: "/splitwise-alternative" },
};

export default function SplitwiseAlternativePage() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="safe-top sticky top-0 z-30 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3.5">
          <HomeLogoLink logoClassName="text-lg" />
          <div className="flex items-center gap-2">
            <ThemeIconButton />
            <Link href="/login" className="hidden whitespace-nowrap text-sm btn-ghost sm:inline-flex">
              Sign in
            </Link>
            <Link href="/login" className="whitespace-nowrap text-sm btn-primary">
              <span className="sm:hidden">Get started</span>
              <span className="hidden sm:inline">Create your house</span>
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand-50 to-white dark:hidden" />
          <div className="relative mx-auto max-w-3xl px-5 py-14 text-center md:py-20">
            <span className="chip bg-brand-100 text-brand-700">HouseSync and Splitwise compared</span>
            <h1 className="mt-4 text-4xl font-extrabold leading-tight tracking-tight text-slate-900 [text-wrap:balance] sm:text-5xl">
              {title}
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-lg text-slate-600 [text-wrap:balance]">
              Splitwise splits what you spend. HouseSync does that too, then helps with chores, shopping
              and house chat. No daily limit and no ads.
            </p>
            <div className="mt-7 flex justify-center">
              <Link href="/login" className="btn-primary px-5 py-3 text-base">
                Create your house
              </Link>
            </div>
            <p className="mt-3 text-sm text-slate-400">Free for your whole house. No card needed.</p>
            <StoreBadges className="mt-5 justify-center" />
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-5 py-10">
          <h2 className="text-center text-2xl font-bold text-slate-900 sm:text-3xl">Side by side</h2>
          <p className="mt-2 text-center text-slate-600 [text-wrap:balance]">
            HouseSync and Splitwise&rsquo;s free plan, for people in the UK.
          </p>
          <div className="card mt-7 overflow-hidden">
            <table className="w-full table-fixed text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100">
                  <th scope="col" className="w-[34%] px-3 py-3 sm:px-5">
                    <span className="sr-only">Feature</span>
                  </th>
                  <th scope="col" className="bg-brand-50 px-3 py-3 font-bold text-brand-700 sm:px-5">
                    HouseSync
                  </th>
                  <th scope="col" className="px-3 py-3 font-bold text-slate-600 sm:px-5">
                    Splitwise
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.what} className="border-b border-slate-100 align-top last:border-0">
                    <th scope="row" className="px-3 py-3 font-medium text-slate-600 sm:px-5">
                      {r.what}
                    </th>
                    <td className="bg-brand-50 px-3 py-3 font-semibold text-slate-900 sm:px-5">{r.us}</td>
                    <td className="px-3 py-3 text-slate-600 sm:px-5">{r.them}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-center text-sm text-slate-600 [text-wrap:balance]">
            Splitwise Pro removes the ads and the daily limit. It costs £3.99 a month or £39.99 a year.
          </p>
        </section>

        <section className="mx-auto max-w-3xl px-5 py-10">
          <div className="rounded-3xl border border-slate-100 bg-brand-50 p-7 sm:p-10">
            <h2 className="text-2xl font-bold text-slate-900">When Splitwise is the better choice</h2>
            <ul className="mt-4 space-y-3 text-slate-600">
              <li>
                <strong className="text-slate-900">Trips abroad.</strong> It works with more than 100
                currencies. HouseSync uses one currency for each house.
              </li>
              <li>
                <strong className="text-slate-900">Itemised receipts.</strong> Splitwise Pro can read a
                receipt for you. In HouseSync you add a photo and type in the total.
              </li>
              <li>
                <strong className="text-slate-900">Paying inside the app.</strong> Splitwise has pay by bank.
                HouseSync opens Monzo, PayPal or Revolut for you instead.
              </li>
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-5 py-10">
          <h2 className="text-center text-2xl font-bold text-slate-900 sm:text-3xl">How to switch</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            <Step n="1" title="Square up in Splitwise" text="Pay each other back, or make a note of who owes what." />
            <Step n="2" title="Create your house" text="Give it a name, then send your housemates the invite link." />
            <Step n="3" title="Carry on in HouseSync" text="Add anything still owed as an expense, then add new costs as they come up." />
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-5 py-14 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 [text-wrap:balance]">
            One app for the whole house
          </h2>
          <div className="mt-7 flex justify-center">
            <Link href="/login" className="btn-primary px-6 py-3 text-base">
              Create your house, it&rsquo;s free
            </Link>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-12 text-center text-xs leading-relaxed text-slate-500">
          <p>
            Checked on {CHECKED} against{" "}
            {SOURCES.map((s, i) => (
              <span key={s.href}>
                {i > 0 && (i === SOURCES.length - 1 ? " and " : ", ")}
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-700">
                  {s.label}
                </a>
              </span>
            ))}
            . Prices and features can change, so check with Splitwise before you decide. Spotted something
            out of date? Email{" "}
            <a href="mailto:hello@housesync.co.uk" className="underline hover:text-slate-700">
              hello@housesync.co.uk
            </a>
            .
          </p>
          <p className="mt-2">
            Splitwise is a trademark of its owner. HouseSync isn&rsquo;t connected to or endorsed by Splitwise.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-100 py-8">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-3 px-5 text-sm text-slate-400">
          <Logo className="text-base text-slate-500" />
          <p>The housemate app for bills, chores and rent.</p>
          <p className="text-xs">
            © {new Date().getFullYear()} HouseSync ·{" "}
            <Link href="/privacy" className="transition hover:text-slate-500">
              Privacy
            </Link>{" "}
            ·{" "}
            <Link href="/terms" className="transition hover:text-slate-500">
              Terms
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}

function Step({ n, title, text }: { n: string; title: string; text: string }) {
  return (
    <div className="text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-brand-600 text-lg font-bold text-white">
        {n}
      </div>
      <h3 className="mt-4 font-semibold text-slate-900">{title}</h3>
      <p className="mx-auto mt-1 max-w-xs text-sm text-slate-600 [text-wrap:balance]">{text}</p>
    </div>
  );
}
