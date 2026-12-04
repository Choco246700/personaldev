import { route } from "@/server/http";
import { workerHealth } from "@/server/services/status";

export const GET = route(async ({ user }) => ({ worker: await workerHealth(user.id) }));
