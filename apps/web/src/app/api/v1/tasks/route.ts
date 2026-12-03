import { taskQuery } from "@lifepilot/core/schemas";
import { readQuery, route } from "@/server/http";
import { createTask, listTasks } from "@/server/services/tasks";

export const GET = route(async ({ req, user, tz }) => ({ tasks: await listTasks(user.id, readQuery(req, taskQuery), tz) }));
export const POST = route(async ({ req, user }) => ({ task: await createTask(user.id, await req.json()) }));
