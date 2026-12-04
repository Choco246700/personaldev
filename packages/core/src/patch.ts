import { z } from "zod";

type Undefaulted<T> = T extends z.ZodDefault<infer I> ? I : T;

/**
 * The schema for a partial update. Zod 4's `.partial()` still fills in each
 * field's default, so a patch that sets one field (say `{ pinned: true }`)
 * would quietly reset the others to their defaults (the note's body to "").
 * This makes every field optional with no default: what isn't sent stays as
 * it is.
 */
export function patchOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    const inner = field instanceof z.ZodDefault ? (field.unwrap() as z.ZodType) : (field as z.ZodType);
    shape[key] = inner.optional();
  }
  return z.object(shape) as unknown as z.ZodObject<{ [K in keyof S]: z.ZodOptional<Undefaulted<S[K]>> }>;
}
