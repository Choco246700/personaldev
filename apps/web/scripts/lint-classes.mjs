#!/usr/bin/env node
/**
 * Finds Tailwind classes with a shorter standard spelling, such as
 * `max-w-[1200px]` for `max-w-300` or `rounded-[18px]` for `rounded-pane`:
 * what the Tailwind CSS extension for VS Code underlines as
 * suggestCanonicalClasses, but for every file, not just the open ones.
 * It asks Tailwind itself, with this project's theme, so the two agree.
 *
 *   node scripts/lint-classes.mjs          list them; exits 1 if there are any
 *   node scripts/lint-classes.mjs --fix    rewrite them in place
 */

import { readdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { __unstable__loadDesignSystem } from "tailwindcss";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const fix = process.argv.includes("--fix");

const cssFile = path.join(root, "src/app/globals.css");
const design = await __unstable__loadDesignSystem(await readFile(cssFile, "utf8"), {
  base: path.dirname(cssFile),
  async loadStylesheet(id, base) {
    const file = id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : require.resolve(id, { paths: [base] });
    return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
  },
});

async function* sourceFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full);
    else if (/\.(tsx|ts)$/.test(entry.name)) yield full;
  }
}

// Class names live in string literals: className="…", cn("…", …), template strings.
const STRING = /"([^"\\\n]*)"|'([^'\\\n]*)'|`([^`\\]*)`/g;
const cache = new Map();
function canonical(token) {
  if (!cache.has(token)) {
    let out = token;
    if (design.parseCandidate(token).length) {
      const [c] = design.canonicalizeCandidates([token], { rem: 16 });
      if (c && c !== token) out = c;
    }
    cache.set(token, out);
  }
  return cache.get(token);
}

let found = 0;
for await (const file of sourceFiles(path.join(root, "src"))) {
  const text = await readFile(file, "utf8");
  let changed = false;
  const next = text.replace(STRING, (whole, a, b, c, offset) => {
    const body = a ?? b ?? c;
    const quote = whole[0];
    const parts = body.split(/(\s+)/);
    let touched = false;
    for (let i = 0; i < parts.length; i += 2) {
      const token = parts[i];
      if (!token || token.includes("${")) continue;
      const better = canonical(token);
      if (better !== token) {
        found++;
        touched = true;
        const line = text.slice(0, offset).split("\n").length;
        if (!fix) console.log(`${path.relative(root, file)}:${line}  ${token}  →  ${better}`);
        parts[i] = better;
      }
    }
    if (!touched) return whole;
    changed = true;
    return quote + parts.join("") + quote;
  });
  if (fix && changed) await writeFile(file, next);
}

if (fix) console.log(found ? `Rewrote ${found} class${found === 1 ? "" : "es"}.` : "Nothing to rewrite.");
else if (found) {
  console.log(`\n${found} class${found === 1 ? "" : "es"} could be written more simply. Run \`pnpm lint:fix\` to rewrite them.`);
  process.exit(1);
} else console.log("Tailwind classes: all in their standard form.");
