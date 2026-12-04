#!/usr/bin/env node
/**
 * `pnpm dev`: the web app and the background worker together, so emails,
 * document reading and closed-app reminders work without a second terminal.
 * Each line is labelled with where it came from; Ctrl+C stops both.
 * `pnpm dev:web` runs the web app alone.
 */
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";

const color = process.stdout.isTTY ? (code, s) => `\x1b[${code}m${s}\x1b[0m` : (_, s) => s;
const children = new Set();
let stopping = false;

function run(name, code, args) {
  const label = color(code, name.padEnd(6)) + color(90, " │ ");
  // Its own process group, so stopping it reaches the processes pnpm starts under it too.
  const child = spawn("pnpm", args, { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, FORCE_COLOR: "1" } });
  children.add(child);
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (line) => process.stdout.write(label + line + "\n"));
  }
  child.on("exit", (status) => {
    children.delete(child);
    if (stopping) return;
    if (name === "web") return stop(status ?? 0);
    process.stdout.write(
      label + color(33, `The worker stopped (exit ${status}). Emails, document reading and closed-app reminders are paused. Start it again with: pnpm worker`) + "\n",
    );
  });
  return child;
}

function signal(child, sig) {
  try {
    process.kill(-child.pid, sig);
  } catch {
    // Already gone.
  }
}

function stop(status = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) signal(c, "SIGINT");
  // Anything still running after a few seconds is ended outright.
  setTimeout(() => {
    for (const c of children) signal(c, "SIGKILL");
    process.exit(status);
  }, 4000).unref();
  const done = setInterval(() => children.size === 0 && (clearInterval(done), process.exit(status)), 100);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
process.on("SIGHUP", () => stop(0));
// If output is piped somewhere that closes (e.g. `| head`), stop cleanly rather than crash and orphan the children.
process.stdout.on("error", () => stop(0));
process.on("exit", () => {
  for (const c of children) signal(c, "SIGKILL");
});

run("web", 36, ["--filter", "@lifepilot/web", "dev"]);
if (spawnSync("uv", ["--version"], { stdio: "ignore" }).status === 0) {
  run("worker", 35, ["worker"]);
} else {
  process.stdout.write(
    color(33, "uv isn't installed, so the worker isn't running: emails stay queued and uploads stay at “Reading…”. Install it from https://docs.astral.sh/uv/") + "\n",
  );
}
