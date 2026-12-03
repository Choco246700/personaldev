import clsx, { type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    // Our custom type scale, so `text-display` isn't mistaken for a colour.
    classGroups: { "font-size": [{ text: ["display-xl", "display-lg", "display"] }] },
  },
});

/** Joins classes; when two utilities conflict, the later one wins. */
export const cn = (...v: ClassValue[]) => twMerge(clsx(v));
