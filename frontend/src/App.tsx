import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { RouterProvider } from "react-router";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/use-auth";
import { queryClient as defaultQueryClient } from "@/lib/query-client";
import { router } from "@/router";

interface AppProvidersProps {
  children: ReactNode;
  queryClient?: QueryClient;
  /** Attempt the silent session refresh on mount (disabled in some tests). */
  bootstrapAuth?: boolean;
}

/** Everything the UI needs, without the router — reused by tests. */
export function AppProviders({ children, queryClient = defaultQueryClient, bootstrapAuth = true }: AppProvidersProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider bootstrap={bootstrapAuth}>
        <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
        <Toaster />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default function App() {
  return (
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
