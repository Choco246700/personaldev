import type { Metadata } from "next";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = {
  title: "Create your free account",
  description: "Sign up for LifePilot, the free personal organizer for your tasks, calendar, reminders, notes and documents.",
  alternates: { canonical: "/sign-up" },
};

export default function SignUpPage() {
  return <SignUpForm />;
}
