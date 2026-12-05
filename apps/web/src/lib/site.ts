/**
 * How LifePilot describes itself to search engines and link previews. The
 * name comes first in titles so a search for "LifePilot" matches the page
 * title, and the description names what people search for alongside it.
 */

export const SITE_NAME = "LifePilot";

export const SITE_TITLE = "LifePilot: personal organizer for tasks, calendar and reminders";

export const SITE_DESCRIPTION =
  "LifePilot is a free personal organizer for your tasks, calendar, reminders, notes and documents. It plans a day you can actually finish.";

/** The public address, without a trailing slash: NEXT_PUBLIC_APP_URL, else the auth URL, else this machine. */
export function siteUrl(env: Record<string, string | undefined> = process.env) {
  const url = env.NEXT_PUBLIC_APP_URL || env.BETTER_AUTH_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return (url || "http://localhost:3000").replace(/\/+$/, "");
}
