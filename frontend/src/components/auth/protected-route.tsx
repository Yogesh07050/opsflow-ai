import { Loader2, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";

import { Brand } from "@/components/common/brand";
import { EmptyState } from "@/components/common/empty-state";
import { useAuth } from "@/hooks/use-auth";
import type { Permission } from "@/types/api";

export function FullPageLoader({ label = "Loading your workspace…" }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background" role="status">
      <Brand compact />
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        {label}
      </div>
    </div>
  );
}

/** Requires an authenticated session; remembers where the user was heading. */
export function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <FullPageLoader />;
  if (status === "anonymous") {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <Outlet />;
}

/** Requires an active organisation; otherwise sends the user to onboarding. */
export function RequireOrganization() {
  const { organization } = useAuth();
  if (!organization) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

/** Login / register pages: authenticated users go straight to the app. */
export function PublicOnlyRoute() {
  const { status } = useAuth();
  if (status === "loading") return <FullPageLoader />;
  if (status === "authenticated") return <Navigate to="/" replace />;
  return <Outlet />;
}

interface RequirePermissionProps {
  permission: Permission;
  children: ReactNode;
}

/** Renders children only when the current role grants the permission. */
export function RequirePermission({ permission, children }: RequirePermissionProps) {
  const { hasPermission } = useAuth();
  if (!hasPermission(permission)) {
    return (
      <EmptyState
        icon={Lock}
        title="You don't have access to this page"
        description="Ask an organisation owner to grant you the required role."
      />
    );
  }
  return <>{children}</>;
}
