import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { CaptureDemo } from "@/components/landing/capture-demo";
import { HeroSky } from "@/components/landing/hero-sky";
import { PlanDemo } from "@/components/landing/plan-demo";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, siteUrl } from "@/lib/site";
import { getSession } from "@/server/session";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  alternates: { canonical: "/" },
};

/** What LifePilot does, said plainly: the words people search for, each backed by a real part of the app. */
const FEATURES = [
  { t: "Tasks", d: "A to-do list that understands “pay rent every month” or “call mum Thursday 6pm”, with priorities, repeats and due dates." },
  { t: "Calendar", d: "Your appointments by day, week or month, side by side with the tasks due around them." },
  { t: "Reminders", d: "In the browser with a sound, or by email, and quiet when you’ve said you don’t want to be disturbed." },
  { t: "Daily checklist", d: "The small things you mean to do every day, ticked off on your Today page." },
  { t: "Notes", d: "Quick notes and longer ones, filed by area of your life, searchable from anywhere." },
  { t: "Documents", d: "IDs, bills, leases and certificates, stored encrypted. LifePilot reads each one and offers to remind you before it expires." },
  { t: "Goals and habits", d: "Track the habits you’re building and the goals you’re working towards, without guilt when a day slips." },
  { t: "Money", d: "What you spent and earned this month, in your own currency, compared with last month." },
  { t: "Household", d: "Share areas like home or bills with the people you live with. Everything else stays private." },
];

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: SITE_NAME, alternateName: "LifePilot personal organizer", url: `${siteUrl()}/` },
    {
      "@type": "WebApplication",
      name: SITE_NAME,
      url: `${siteUrl()}/`,
      description: SITE_DESCRIPTION,
      applicationCategory: "ProductivityApplication",
      operatingSystem: "Any (web browser)",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
  ],
};

const QUESTIONS = [
  { q: "What do I have to do today?", a: "Today's tasks and appointments, with overdue items brought forward instead of buried." },
  { q: "What matters most right now?", a: "One task, chosen by deadline, priority and how often it's been pushed back, with the reason shown." },
  { q: "What's coming up?", a: "The next week of events and deadlines on one short list." },
  { q: "Is anything slipping?", a: "Reminders you haven't handled, tasks you keep postponing, and inbox items still waiting for a day." },
];

const PROMISES = [
  { t: "Nothing moves without your OK", d: "Plans are proposals. Your calendar changes only when you accept them." },
  { t: "Your data leaves with you", d: "Export everything as one file, any time, from Settings." },
  { t: "Delete means delete", d: "Close your account and every task, note and reminder goes with it." },
  { t: "Never used to train AI", d: "What you store in LifePilot is not used to train models. When the assistant arrives, you'll see which service handles what." },
];

export default async function Home() {
  const session = await getSession();
  const signedIn = Boolean(session);

  return (
    <div className="relative">
      <script
        type="application/ld+json"
        // Escaped so the data can never close the script tag early.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA).replace(/</g, "\\u003c") }}
      />
      <header className="sticky top-3 z-40 mx-auto mt-3 flex max-w-[1200px] items-center gap-2 px-3">
        <div className="veil flex h-14 w-full items-center gap-2 !rounded-full pr-2 pl-5">
          <Logo />
          <nav className="ml-8 hidden items-center gap-1 text-[14.5px] text-fg-muted md:flex" aria-label="Page">
            <a href="#capture" className="rounded-full px-3 py-1.5 hover:bg-well hover:text-fg">Capture</a>
            <a href="#plan" className="rounded-full px-3 py-1.5 hover:bg-well hover:text-fg">Planning</a>
            <a href="#features" className="rounded-full px-3 py-1.5 hover:bg-well hover:text-fg">Features</a>
            <a href="#privacy" className="rounded-full px-3 py-1.5 hover:bg-well hover:text-fg">Privacy</a>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            {signedIn ? (
              <Link href="/today" className="inline-flex h-10 items-center rounded-full bg-accent px-5 text-sm font-medium text-accent-fg">
                Open LifePilot
              </Link>
            ) : (
              <>
                <Link href="/sign-in" className="inline-flex h-10 items-center rounded-full px-4 text-sm font-medium text-fg-muted hover:text-fg">
                  Sign in
                </Link>
                <Link href="/sign-up" className="inline-flex h-10 items-center rounded-full bg-accent px-5 text-sm font-medium text-accent-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]">
                  Start free
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="on-sky">
        {/* Hero: the sky is the product */}
        <section className="mx-auto flex min-h-[calc(100svh-80px)] max-w-[1200px] flex-col px-5 pt-[7vh] pb-6 sm:px-8">
          <p className="mb-5 text-[13px] font-semibold tracking-[0.14em] text-fg-muted uppercase">LifePilot · personal organizer</p>
          <h1 className="max-w-[15ch] font-display text-display-xl text-balance">Know what today asks of you.</h1>
          <div className="mt-7 flex flex-col gap-7">
            <p className="max-w-[46ch] text-[18px] leading-relaxed text-pretty text-fg-muted">
              LifePilot keeps your tasks, calendar, reminders and notes in one calm place, plans a day you can actually finish, and never
              moves anything without asking.
            </p>
            <div className="flex shrink-0 gap-2">
              <Link
                href={signedIn ? "/today" : "/sign-up"}
                className="inline-flex h-12 items-center rounded-[14px] bg-accent px-6 text-[15px] font-medium text-accent-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_10px_30px_-10px_color-mix(in_oklab,var(--accent)_80%,transparent)]"
              >
                {signedIn ? "Open LifePilot" : "Start free"}
              </Link>
              <a href="#capture" className="inline-flex h-12 items-center rounded-[14px] px-5 text-[15px] font-medium text-fg-muted hover:bg-well hover:text-fg">
                See how it works
              </a>
            </div>
          </div>
          <div className="mt-auto pt-10">
            <HeroSky />
          </div>
        </section>

        {/* Capture */}
        <section id="capture" className="mx-auto grid max-w-[1200px] scroll-mt-24 grid-cols-1 items-center gap-10 px-5 py-24 sm:px-8 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div>
            <h2 className="font-display text-display-lg text-balance">Say it the way you’d say it.</h2>
            <p className="mt-5 max-w-[44ch] text-[17px] leading-relaxed text-pretty text-fg-muted">
              Dates, times, repeats, tags and priority are picked out as you type. When something could mean two things, like which Thursday,
              or 7 in the morning or the evening, LifePilot asks instead of guessing.
            </p>
            <p className="mt-4 max-w-[44ch] text-[15px] text-fg-faint">Press C anywhere in the app to capture. Undo is one click away.</p>
          </div>
          <CaptureDemo />
        </section>

        {/* Plan */}
        <section id="plan" className="mx-auto grid max-w-[1200px] scroll-mt-24 grid-cols-1 items-center gap-10 px-5 py-24 sm:px-8 lg:grid-cols-[7fr_5fr] lg:gap-16">
          <div className="order-2 lg:order-1">
            <PlanDemo />
          </div>
          <div className="order-1 lg:order-2">
            <h2 className="font-display text-display-lg text-balance">A plan that leaves room to breathe.</h2>
            <p className="mt-5 max-w-[44ch] text-[17px] leading-relaxed text-pretty text-fg-muted">
              LifePilot fits the important work around your commitments, splits long tasks into focus blocks with breaks between, and keeps a
              quarter of your free time open on purpose. Every suggestion says why it’s there.
            </p>
            <p className="mt-4 max-w-[44ch] text-[15px] text-fg-faint">It works without AI, so it never makes things up and doesn’t depend on an outside service.</p>
          </div>
        </section>

        {/* One place, four questions */}
        <section className="mx-auto max-w-[1200px] px-5 py-24 sm:px-8">
          <div className="veil grid grid-cols-1 gap-x-16 gap-y-10 px-6 py-12 sm:px-12 sm:py-16 lg:grid-cols-[4fr_8fr]">
            <h2 className="font-display text-display text-balance">Open it in the morning. Four answers are waiting.</h2>
            <dl className="grid grid-cols-1 gap-x-12 gap-y-9 sm:grid-cols-2">
              {QUESTIONS.map((x) => (
                <div key={x.q}>
                  <dt className="font-display text-[1.45rem] leading-snug tracking-[-0.01em]">{x.q}</dt>
                  <dd className="mt-2 text-[15px] leading-relaxed text-pretty text-fg-muted">{x.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Everything it holds */}
        <section id="features" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-24 sm:px-8">
          <h2 className="max-w-[20ch] font-display text-display-lg text-balance">One organizer for the whole of your life.</h2>
          <p className="mt-5 max-w-[52ch] text-[17px] leading-relaxed text-pretty text-fg-muted">
            LifePilot replaces the to-do app, the planner, the sticky notes and the folder of papers. It’s free, and it works in any browser,
            on your phone or your computer.
          </p>
          <ul className="mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.t} className="veil px-6 py-5">
                <h3 className="text-[16px] font-semibold">{f.t}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-pretty text-fg-muted">{f.d}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Privacy */}
        <section id="privacy" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-24 sm:px-8">
          <h2 className="max-w-[18ch] font-display text-display-lg text-balance">The details of your life stay yours.</h2>
          <div className="mt-12 grid grid-cols-1 gap-x-12 gap-y-10 border-t border-line pt-10 sm:grid-cols-2 lg:grid-cols-4">
            {PROMISES.map((p) => (
              <div key={p.t}>
                <h3 className="text-[16px] font-semibold">{p.t}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-pretty text-fg-muted">{p.d}</p>
              </div>
            ))}
          </div>
          <p className="mt-12 max-w-[70ch] text-[14px] text-fg-faint">
            Sign in with a passkey instead of a password. Signed-in devices are listed in Settings, and you can sign out a lost phone from
            anywhere.
          </p>
        </section>

        {/* Next */}
        <section className="mx-auto max-w-[1200px] px-5 pt-10 pb-24 sm:px-8">
          <div className="veil flex flex-col gap-10 px-6 py-14 sm:px-12 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[40ch]">
              <h2 className="font-display text-display text-balance">Take the rest of today off your mind.</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-fg-muted">
                Coming next: an assistant that answers from your own information and shows its sources, and the phone app.
              </p>
            </div>
            <Link
              href={signedIn ? "/today" : "/sign-up"}
              className="inline-flex h-12 shrink-0 items-center self-start rounded-[14px] bg-accent px-7 text-[15px] font-medium text-accent-fg lg:self-auto"
            >
              {signedIn ? "Open LifePilot" : "Create your account"}
            </Link>
          </div>
        </section>
      </main>

      <footer className="on-sky mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 pb-10 text-[13px] text-fg-muted sm:px-8">
        <Logo />
        <p>Made for people with full lives. © 2026 LifePilot</p>
      </footer>
    </div>
  );
}
