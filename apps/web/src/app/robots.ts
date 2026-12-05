import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/**
 * Crawlers may read the public pages. The app itself sits behind sign-in and
 * says "noindex" on every page, which a crawler can only see if it's allowed
 * to fetch them, so only the API is closed off here.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
