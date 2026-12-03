import type { Metadata } from "next";
import { Suspense } from "react";
import { NotesView } from "./notes-view";

export const metadata: Metadata = { title: "Notes" };

export default function NotesPage() {
  return (
    <Suspense fallback={<div className="veil h-[80vh]" />}>
      <NotesView />
    </Suspense>
  );
}
