import type { Metadata } from "next";
import { Suspense } from "react";
import { GoalsView } from "./goals-view";

export const metadata: Metadata = { title: "Goals and habits" };

export default function GoalsPage() {
  return (
    <Suspense fallback={<div className="veil h-[80vh]" />}>
      <GoalsView />
    </Suspense>
  );
}
