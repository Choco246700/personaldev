import type { Metadata } from "next";
import { Suspense } from "react";
import { TasksView } from "./tasks-view";

export const metadata: Metadata = { title: "Tasks" };

export default function TasksPage() {
  return (
    <Suspense fallback={<div className="veil mx-auto h-[70vh] max-w-[980px]" />}>
      <TasksView />
    </Suspense>
  );
}
