import { route } from "@/server/http";
import { expiringDocuments } from "@/server/services/documents";

export const GET = route(async ({ user, tz }) => ({ documents: await expiringDocuments(user.id, tz) }));
