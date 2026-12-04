import { CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/server/session";
import { NewLinkForm } from "./new-link-form";

export const metadata: Metadata = { title: "Confirm your email" };

const linkClass =
  "mt-8 inline-flex h-12 items-center rounded-[14px] bg-accent px-6 text-[15px] font-medium text-accent-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_6px_18px_-8px_color-mix(in_oklab,var(--accent)_70%,transparent)] hover:brightness-[1.06]";

/**
 * Where confirmation links land. Better Auth adds `?error=` when the link has
 * expired or doesn't check out; a confirmed link signs the person in.
 */
export default async function EmailConfirmedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { error } = await searchParams;
  if (error) return <NewLinkForm expired={error === "TOKEN_EXPIRED"} />;

  const session = await getSession();
  const first = session?.user.name.split(" ")[0];
  return (
    <div className="w-full max-w-sm">
      <CircleCheck className="size-8 text-accent" />
      <h1 className="mt-5 font-display text-display">{first ? `You’re all set, ${first}` : "Your email is confirmed"}</h1>
      <p className="mt-3 text-pretty text-fg-muted">
        {session
          ? "Your email is confirmed. Reminders can reach you by email when LifePilot isn’t open, and you can reset your password if you ever forget it."
          : "Sign in to carry on."}
      </p>
      <Link href={session ? "/today" : "/sign-in"} className={linkClass}>
        {session ? "Open LifePilot" : "Sign in"}
      </Link>
    </div>
  );
}
