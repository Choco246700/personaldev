import type { Metadata } from "next";
import { Suspense } from "react";
import { MoneyView } from "./money-view";

export const metadata: Metadata = { title: "Money" };

export default function MoneyPage() {
  return (
    <Suspense fallback={<div className="veil h-[80vh]" />}>
      <MoneyView />
    </Suspense>
  );
}
