import type { Metadata } from "next";
import Link from "next/link";
import { HomeLogoLink } from "@/components/HomeLogoLink";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How HouseSync collects, uses and protects your personal data.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="safe-top sticky top-0 z-30 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-3.5">
          <HomeLogoLink logoClassName="text-lg" />
          <Link href="/" className="btn-ghost text-sm">
            ← Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-12">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Privacy Policy</h1>
        <p className="mt-2 text-sm text-slate-400">Last updated: 26 December 2026</p>

        <p className="mt-6 text-[15px] leading-relaxed text-slate-600">
          HouseSync (&ldquo;we&rdquo;, &ldquo;us&rdquo;) helps housemates split bills, track chores
          and manage rent. This policy explains what personal data we collect, how we use it, and
          your rights. We&rsquo;re based in the United Kingdom and follow UK GDPR and the Data
          Protection Act 2018.
        </p>

        <div className="mt-8 space-y-8">
          <Section title="Who we are">
            <p>
              HouseSync is operated from the United Kingdom and is the controller of your personal
              data. For any privacy question or request, contact us at{" "}
              <a className="text-brand-600 underline" href="mailto:hello@housesync.co.uk">hello@housesync.co.uk</a>.
            </p>
          </Section>

          <Section title="What we collect">
            <p className="font-medium text-slate-700">Information you give us:</p>
            <ul className="ml-5 list-disc space-y-1">
              <li>
                <strong>Account</strong>: your name, email address and a password (or, if you use
                Google or Apple sign-in, the basic profile info they share).
              </li>
              <li>
                <strong>Profile</strong>: a display name, and the avatar and colour you pick.
              </li>
              <li>
                <strong>House content</strong>: the houses you create or join, expenses, bills,
                chores, shopping lists, notices, settle-up records, receipts you upload, and
                messages you send in your house chat.
              </li>
              <li>
                <strong>Preferences</strong>: your notification choices, like which email and push
                reminders you want.
              </li>
              <li>
                <strong>Payment details</strong>: optionally, payment links (Monzo, PayPal, Revolut)
                you add so housemates can pay you back. You control in Settings whether your house
                can see them, we only ever show them to members of your house, we never use them to
                move money, and you can edit or remove them at any time.
              </li>
              <li>
                <strong>Waiting list</strong>: your email address, if you joined our waiting list.
              </li>
            </ul>
            <p className="mt-3 font-medium text-slate-700">From your housemates:</p>
            <p>
              What they add, like expenses, bills, chores and messages, can include your name and
              what you owe or have paid.
            </p>
            <p className="mt-3 font-medium text-slate-700">Collected automatically:</p>
            <ul className="ml-5 list-disc space-y-1">
              <li>
                <strong>Technical data</strong> needed to run the app: your sign-in session and
                standard server logs from our hosting provider.
              </li>
              <li>
                <strong>When you last opened HouseSync</strong>, so we can tell you what you missed
                if you&rsquo;ve been away, and count how many people use it.
              </li>
              <li>
                <strong>Your device&rsquo;s notification address</strong>, if you turn notifications
                on. It&rsquo;s a code that lets us reach that phone or browser.
              </li>
              <li>
                <strong>Error reports</strong>: when something goes wrong, what went wrong, the page,
                and the type of phone or browser.
              </li>
              <li>
                <strong>Counts of tries</strong>, to stop abuse, such as somebody sending too many
                requests. They&rsquo;re kept under a scrambled code made from an account or IP address.
              </li>
              <li>
                <strong>Visit counts</strong>: the page visited, the site you came from, your country,
                and your type of device and browser. To count visitors without knowing who they are, we
                turn the IP address and browser into a scrambled code that changes every day. We
                don&rsquo;t keep the IP address, use cookies for this, or link it to your account.
              </li>
              <li>
                <strong>Page speed</strong>: how quickly pages load, with the page address, your
                country, connection speed, and type of device and browser. This also uses a scrambled code
                that changes every day, no cookies, and isn&rsquo;t linked to your account.
              </li>
            </ul>
            <p className="mt-3">
              We do <strong>not</strong> collect payment card details. HouseSync doesn&rsquo;t take
              payments.
            </p>
            <p>
              You need to give us your email address and a name to use HouseSync. The rest is up to
              you.
            </p>
          </Section>

          <Section title="How we use it">
            <ul className="ml-5 list-disc space-y-1">
              <li>
                To provide the app: create/join houses, split and track expenses, manage chores,
                show balances, and power the house chat.
              </li>
              <li>
                To send emails and notifications about your account and your house, such as bills that
                are due. You choose which reminders you get in Settings.
              </li>
              <li>
                To send occasional news from HouseSync (new features, tips and the odd quick
                survey). You can turn this off in Settings, or with the unsubscribe link in any of
                these emails.
              </li>
              <li>
                To keep the service secure and working, find and fix problems, improve it, and
                respond to your support requests.
              </li>
            </ul>
          </Section>

          <Section title="Legal bases (UK GDPR)">
            <ul className="ml-5 list-disc space-y-1">
              <li>
                <strong>Contract</strong>: to provide the service you sign up for.
              </li>
              <li>
                <strong>Legitimate interests</strong>: to keep the app secure, fix problems, count
                visits, improve HouseSync, remind you about your house, and tell you our news. You can
                object to any of these.
              </li>
              <li>
                <strong>Consent</strong>: for notifications on your phone or browser, which you can
                turn off at any time.
              </li>
            </ul>
          </Section>

          <Section title="Who can see your data">
            <p>
              <strong>Your housemates</strong> can see the shared content of houses you&rsquo;re in,
              your name, avatar, the expenses, bills and chores you add, balances, and your chat
              messages. Any housemate can also download the house&rsquo;s shared content, including
              the chat history and expenses statement. Please don&rsquo;t put anything in a house
              that you wouldn&rsquo;t want your housemates to see.
            </p>
            <p className="mt-2">
              <strong>Your notification preferences are private</strong>: other housemates cannot
              see them.
            </p>
            <p className="mt-2">
              <strong>We</strong> can see account details, houses and what&rsquo;s been added to them,
              when we need to run HouseSync, fix a problem or help you.
            </p>
          </Section>

          <Section title="Service providers">
            <p>
              We use trusted providers to run HouseSync. They only process your data to provide their
              service to us:
            </p>
            <ul className="ml-5 list-disc space-y-1">
              <li>
                <strong>Supabase</strong>: database, authentication and file storage (your account,
                house data and receipts).
              </li>
              <li>
                <strong>Vercel</strong>: application hosting (London region) and measuring page speed.
              </li>
              <li>
                <strong>Resend</strong>: sends our emails, with <strong>Brevo</strong> as a backup.
              </li>
              <li>
                <strong>Namecheap</strong>: hosts our email inbox (hello@housesync.co.uk).
              </li>
            </ul>
            <p className="mt-2">These companies also handle some data, under their own privacy policies:</p>
            <ul className="ml-5 list-disc space-y-1">
              <li>
                <strong>Google and Apple</strong>: if you choose to sign in with them, and to deliver
                notifications to your phone.
              </li>
              <li>
                <strong>Your browser&rsquo;s maker</strong> (Google, Apple, Mozilla or Microsoft):
                delivers notifications if you turn them on in a browser.
              </li>
            </ul>
          </Section>

          <Section title="Cookies">
            <p>
              We use essential cookies only, to keep you signed in and to secure your session. We
              don&rsquo;t use advertising or third-party tracking cookies.
            </p>
          </Section>

          <Section title="International transfers">
            <p>
              Your data is processed mainly in the UK and the EU. Resend processes some of it in the
              United States, under the European Commission&rsquo;s standard contractual clauses and
              the UK&rsquo;s International Data Transfer Addendum. If another provider processes data
              outside the UK, similar approved safeguards apply. You can ask us for a copy of these.
            </p>
          </Section>

          <Section title="How long we keep it">
            <p>
              We keep your data while your account is active. You can delete your account at any time
              in <strong>Settings → Email &amp; account → Delete my account</strong>.
            </p>
            <p>
              <strong>What goes:</strong> your account, profile, chat messages, payment details,
              settings, notification addresses and your share of each cost. Some records may stay in
              backups for a short time before being overwritten.
            </p>
            <p>
              <strong>What stays for your housemates:</strong> the expenses, bills, chores, notices,
              shopping items and receipts you added, no longer linked to you. The house&rsquo;s history
              can still mention your name, such as &ldquo;confirmed Sam paid £20&rdquo;. If you want any
              of this removed too, email us.
            </p>
            <p>We also keep:</p>
            <ul className="ml-5 list-disc space-y-1">
              <li>
                <strong>Error reports</strong>: for as long as they help us fix problems.
              </li>
              <li>
                <strong>Visit counts</strong>: with nothing in them that says who you are.
              </li>
              <li>
                <strong>Counts of tries</strong>: cleared regularly, usually within a few days.
              </li>
              <li>
                <strong>Why you left</strong>, if you tell us: your reason, any comment, and roughly how
                much you used HouseSync, with no link to you.
              </li>
              <li>
                <strong>Waiting list emails</strong>: until you ask us to remove yours.
              </li>
              <li>
                <strong>Emails you send us</strong>: for as long as we need them to help you.
              </li>
            </ul>
          </Section>

          <Section title="Your rights">
            <p>
              Under UK GDPR you can access your data, correct it (edit your profile in the app),
              delete it (delete your account), object to or restrict certain processing, and request a
              copy. You can get a copy yourself in <strong>Settings → Your data → Download your
              data</strong>. To exercise any other right, email{" "}
              <a className="text-brand-600 underline" href="mailto:hello@housesync.co.uk">hello@housesync.co.uk</a>.
            </p>
          </Section>

          <Section title="If you want to complain">
            <p>
              If you&rsquo;re unhappy with how we&rsquo;ve used your data, tell us at{" "}
              <a className="text-brand-600 underline" href="mailto:hello@housesync.co.uk">hello@housesync.co.uk</a>
              , in any words you like. We&rsquo;ll reply within 30 days to say we&rsquo;ve got it, look
              into it, and tell you the outcome.
            </p>
            <p>
              You can also complain to the UK&rsquo;s data protection regulator, the ICO, at{" "}
              <a className="text-brand-600 underline" href="https://ico.org.uk/make-a-complaint/">ico.org.uk/make-a-complaint</a>.
            </p>
          </Section>

          <Section title="Security">
            <p>
              Data is encrypted in transit (HTTPS). Passwords are securely hashed by our
              authentication provider. We never see or store your raw password. Other people
              using HouseSync can only read a house&rsquo;s data if they&rsquo;re a member of it.
            </p>
          </Section>

          <Section title="Children">
            <p>
              HouseSync is intended for people aged 16 and over. We don&rsquo;t knowingly collect data
              from children under 16.
            </p>
          </Section>

          <Section title="Changes">
            <p>
              We may update this policy from time to time. We&rsquo;ll post the new version here and
              update the date above, and we&rsquo;ll tell you by email or in the app before we start
              using your data in a new way.
            </p>
          </Section>

          <Section title="Contact">
            <p>
              Questions or requests:{" "}
              <a className="text-brand-600 underline" href="mailto:hello@housesync.co.uk">
                hello@housesync.co.uk
              </a>
              .
            </p>
          </Section>
        </div>
      </main>

      <footer className="border-t border-slate-100 py-8">
        <div className="mx-auto max-w-3xl px-5 text-center text-sm text-slate-400">
          <Link href="/" className="hover:text-slate-600">
            HouseSync
          </Link>{" "}
          · © {new Date().getFullYear()}
        </div>
      </footer>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-slate-600">{children}</div>
    </section>
  );
}
