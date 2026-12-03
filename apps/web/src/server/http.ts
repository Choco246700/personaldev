import "server-only";
import { isValidTimeZone } from "@lifepilot/core/time";
import { ZodError, type ZodType } from "zod";
import { auth, type SessionUser } from "./auth";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "That item") => new HttpError(404, "not_found", `${what} doesn't exist or was deleted.`);

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function errorResponse(e: unknown) {
  if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message } }, e.status);
  if (e instanceof ZodError) {
    const issues = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return json({ error: { code: "invalid", message: issues[0]?.message ?? "Some fields are invalid.", issues } }, 422);
  }
  console.error("[api] unhandled error", e);
  return json({ error: { code: "server_error", message: "Something went wrong on our side. Try again." } }, 500);
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

interface Ctx<P> {
  req: Request;
  user: SessionUser;
  params: P;
  /** The caller's IANA time zone (header `x-timezone`), falling back to UTC. */
  tz: string;
}

/**
 * Wraps an API route: authenticates, rejects cross-site mutations, parses the
 * time zone, and turns thrown errors into consistent JSON responses.
 */
export function route<P = Record<string, never>>(handler: (ctx: Ctx<P>) => Promise<unknown>) {
  return async (req: Request, segment: { params: Promise<P> }) => {
    try {
      if (MUTATING.has(req.method)) {
        const origin = req.headers.get("origin");
        const host = req.headers.get("host");
        if (origin && host && new URL(origin).host !== host) {
          throw new HttpError(403, "forbidden", "Cross-site requests aren't allowed.");
        }
      }
      const session = await auth.api.getSession({ headers: req.headers });
      if (!session) throw new HttpError(401, "unauthorized", "Sign in to continue.");
      const tzHeader = req.headers.get("x-timezone");
      const tz = isValidTimeZone(tzHeader) ? tzHeader : "UTC";
      const result = await handler({ req, user: session.user, params: await segment.params, tz });
      if (result instanceof Response) return result;
      return json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "bad_json", "The request body isn't valid JSON.");
  }
  return schema.parse(raw);
}

export function readQuery<T>(req: Request, schema: ZodType<T>): T {
  const url = new URL(req.url);
  return schema.parse(Object.fromEntries(url.searchParams));
}

export function clientMeta(req: Request) {
  return {
    ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: req.headers.get("user-agent"),
  };
}
