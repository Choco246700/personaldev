import { ImageResponse } from "next/og";

/** The picture shown when a LifePilot link is shared or appears in a preview: the daytime sky, the sun on its arc, the name. */

export const alt = "LifePilot: your tasks, calendar and reminders in one calm place";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(180deg, #3f7deb 0%, #86b6f6 62%, #d6e8ff 100%)",
          color: "#ffffff",
          position: "relative",
        }}
      >
        {/* The day's arc and the sun on it, as in the logo. */}
        <svg width="1200" height="630" viewBox="0 0 1200 630" style={{ position: "absolute", left: 0, top: 0 }}>
          <path d="M 520 640 Q 860 -60 1200 640" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="4" strokeDasharray="2 14" strokeLinecap="round" />
          {/* On the arc, three fifths of the way through the day. */}
          <circle cx="928" cy="304" r="150" fill="rgba(255,255,255,0.14)" />
          <circle cx="928" cy="304" r="100" fill="rgba(255,236,214,0.3)" />
          <circle cx="928" cy="304" r="56" fill="#ffb36b" stroke="#ffffff" strokeWidth="8" />
        </svg>

        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <svg width="76" height="76" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="8" fill="#0e1a3a" />
            <path d="M6 23 Q16 3 26 23" fill="none" stroke="#7b9dff" strokeWidth="3" strokeLinecap="round" />
            <circle cx="20.4" cy="12.6" r="3.8" fill="#ffb36b" stroke="#fff" strokeWidth="1.4" />
          </svg>
          <div style={{ fontSize: 60, fontWeight: 700, letterSpacing: -1.5 }}>LifePilot</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 700 }}>
          <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.04, letterSpacing: -2.5, color: "#121833" }}>Know what today asks of you.</div>
          <div style={{ fontSize: 30, lineHeight: 1.35, color: "rgba(18,24,51,0.72)" }}>
            Tasks, calendar, reminders, notes and documents in one calm place. Free.
          </div>
        </div>
      </div>
    ),
    size,
  );
}
