import { Logo } from "@/components/brand";
import { AuthAside } from "./auth-aside";

/** The two-column sign-in look, shared with password recovery. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(440px,520px)_1fr]">
      <div className="flex flex-col p-4 sm:p-6">
        <div className="veil flex flex-1 flex-col px-6 py-7 sm:px-10">
          <Logo />
          <div className="flex flex-1 flex-col justify-center py-10">{children}</div>
          <p className="text-xs text-fg-faint">Your data stays yours. Export it or delete it any time from Settings.</p>
        </div>
      </div>
      <AuthAside />
    </div>
  );
}
