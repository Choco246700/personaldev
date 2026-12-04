"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster
        position="bottom-right"
        toastOptions={{
          classNames: {
            // Opaque sheet, not the frosted veil: a toast can land over anything, and must stay readable at night.
            toast: "!bg-[var(--sheet)] !backdrop-blur-xl !shadow-[var(--veil-shadow)] !rounded-[18px] !text-fg !border-[var(--veil-edge)] !font-sans",
            description: "!text-fg-muted",
            actionButton: "!bg-accent !text-accent-fg !rounded-lg",
            cancelButton: "!bg-well !text-fg !rounded-lg",
          },
        }}
      />
    </QueryClientProvider>
  );
}
