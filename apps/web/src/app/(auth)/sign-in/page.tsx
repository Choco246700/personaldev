import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to LifePilot with your passkey or password.",
  alternates: { canonical: "/sign-in" },
};

export default function SignInPage() {
  return <SignInForm />;
}
