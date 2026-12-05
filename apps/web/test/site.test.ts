import { describe, expect, it } from "vitest";
import { siteUrl } from "@/lib/site";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

describe("what search engines see", () => {
  it("finds the public address from the settings", () => {
    expect(siteUrl({ NEXT_PUBLIC_APP_URL: "https://lifepilot.example/" })).toBe("https://lifepilot.example");
    expect(siteUrl({ BETTER_AUTH_URL: "https://auth.example" })).toBe("https://auth.example");
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "lp.vercel.app" })).toBe("https://lp.vercel.app");
    expect(siteUrl({})).toBe("http://localhost:3000");
  });

  it("lets crawlers in, except to the API, and points them at the sitemap", () => {
    const r = robots();
    expect(r.rules).toMatchObject({ userAgent: "*", allow: "/", disallow: "/api/" });
    expect(r.sitemap).toBe(`${siteUrl()}/sitemap.xml`);
  });

  it("lists only public pages in the sitemap", () => {
    const paths = sitemap().map((e) => new URL(e.url).pathname);
    expect(paths).toEqual(["/", "/sign-up", "/sign-in"]);
  });
});
