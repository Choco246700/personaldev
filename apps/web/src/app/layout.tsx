import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Newsreader } from "next/font/google";
import { SkyBackdrop } from "@/components/sky/sky-backdrop";
import { SkyBoot } from "@/components/sky/sky-boot";
import { SkyProvider } from "@/components/sky/sky-provider";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  axes: ["opsz"],
  style: ["normal", "italic"],
  display: "swap",
});

const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "LifePilot: plan your day, keep what matters", template: "%s · LifePilot" },
  description:
    "LifePilot brings your tasks, calendar, reminders and notes together, plans a day you can actually finish, and never moves anything without asking.",
  applicationName: "LifePilot",
};

export const viewport: Viewport = {
  themeColor: "#3f7deb",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${newsreader.variable} ${hanken.variable}`} suppressHydrationWarning>
      <head>
        <SkyBoot />
      </head>
      <body>
        <SkyProvider>
          <SkyBackdrop />
          <div className="relative z-10">{children}</div>
        </SkyProvider>
      </body>
    </html>
  );
}
