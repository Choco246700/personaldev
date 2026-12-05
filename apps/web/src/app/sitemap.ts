import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/** The pages worth finding in a search: the landing page, and the way in. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    { url: base, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/sign-up`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/sign-in`, changeFrequency: "monthly", priority: 0.5 },
  ];
}
