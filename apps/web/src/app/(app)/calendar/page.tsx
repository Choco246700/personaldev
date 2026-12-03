import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarView } from "./calendar-view";

export const metadata: Metadata = { title: "Calendar" };

export default function CalendarPage() {
  return (
    <Suspense fallback={<div className="veil h-[80vh]" />}>
      <CalendarView />
    </Suspense>
  );
}
