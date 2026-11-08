import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Loader2, LogOut, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";

import { RoleBadge } from "@/components/common/role-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { ApiError, errorMessage } from "@/services/api-client";
import { organizationsApi } from "@/services/organizations";

export function AcceptInvitationPage() {
  const { token = "" } = useParams<{ token: string }>();
  const { status, user, switchOrganization, logout } = useAuth();
  const navigate = useNavigate();
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const preview = useQuery({
    queryKey: queryKeys.organization.invitationPreview(token),
    queryFn: () => organizationsApi.previewInvitation(token),
    enabled: token.length > 0,
    retry: false,
  });

  const returnTo = `/invitations/${token}`;
  const emailMismatch = Boolean(user && preview.data && user.email.toLowerCase() !== preview.data.email);

  const accept = async () => {
    setAccepting(true);
    setAcceptError(null);
    try {
      const membership = await organizationsApi.acceptInvitation(token);
      await switchOrganization(membership.organization.id);
      toast.success(`You joined ${membership.organization.name}`);
      navigate("/", { replace: true });
    } catch (error) {
      setAcceptError(errorMessage(error, "Could not accept the invitation"));
    } finally {
      setAccepting(false);
    }
  };

  if (preview.isPending) {
    return (
      <Card className="shadow-sm">
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </CardContent>
      </Card>
    );
  }

  if (preview.isError) {
    const notFound = ApiError.is(preview.error) && preview.error.status === 404;
    return (
      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-xl">Invitation unavailable</CardTitle>
          <CardDescription>
            {notFound
              ? "This invitation link is not valid. It may have been mistyped."
              : errorMessage(preview.error)}
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild variant="outline">
            <Link to={status === "authenticated" ? "/" : "/login"}>Go to OpsFlow</Link>
          </Button>
        </CardFooter>
      </Card>
    );
  }

  const invitation = preview.data;
  const unusable = invitation.status !== "PENDING" || new Date(invitation.expires_at) <= new Date();

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <CardTitle className="text-xl">Join {invitation.organization.name}</CardTitle>
        <CardDescription>
          You have been invited as <RoleBadge role={invitation.role} className="align-middle" /> using{" "}
          <span className="font-medium text-foreground">{invitation.email}</span>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {unusable ? (
          <Alert variant="destructive" role="alert">
            <CircleAlert className="size-4" aria-hidden="true" />
            <AlertTitle>This invitation can no longer be used</AlertTitle>
            <AlertDescription>
              {invitation.status === "ACCEPTED"
                ? "It has already been accepted."
                : invitation.status === "REVOKED"
                  ? "It was revoked by the organisation."
                  : "It has expired. Ask the organisation owner for a new one."}
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-sm text-muted-foreground">Valid until {formatDate(invitation.expires_at)}.</p>
        )}

        {!unusable && status === "authenticated" && emailMismatch ? (
          <Alert role="alert">
            <CircleAlert className="size-4" aria-hidden="true" />
            <AlertTitle>Signed in with a different e-mail</AlertTitle>
            <AlertDescription>
              You are signed in as {user?.email}. Sign out and continue with {invitation.email} to accept.
            </AlertDescription>
          </Alert>
        ) : null}

        {acceptError ? (
          <Alert variant="destructive" role="alert">
            <CircleAlert className="size-4" aria-hidden="true" />
            <AlertDescription>{acceptError}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {unusable ? (
          <Button asChild variant="outline">
            <Link to={status === "authenticated" ? "/" : "/login"}>Go to OpsFlow</Link>
          </Button>
        ) : status === "loading" ? (
          <Button disabled>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Checking session…
          </Button>
        ) : status === "anonymous" ? (
          <>
            <Button asChild>
              <Link to="/register" state={{ from: returnTo }}>
                <UserPlus className="size-4" aria-hidden="true" />
                Create account
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/login" state={{ from: returnTo }}>
                Sign in
              </Link>
            </Button>
          </>
        ) : emailMismatch ? (
          <Button
            variant="outline"
            onClick={() => {
              void logout().then(() => navigate("/login", { state: { from: returnTo } }));
            }}
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </Button>
        ) : (
          <Button onClick={() => void accept()} disabled={accepting}>
            {accepting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Accept invitation
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
