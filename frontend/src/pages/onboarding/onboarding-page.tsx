import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Building2, CircleAlert, Loader2, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";

import { RoleBadge } from "@/components/common/role-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { extractInvitationToken } from "@/lib/invitations";
import { errorMessage } from "@/services/api-client";
import { organizationsApi } from "@/services/organizations";

const createSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(200, "Keep it under 200 characters"),
});
type CreateValues = z.infer<typeof createSchema>;

export function OnboardingPage() {
  const { user, organizations, switchOrganization, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const forceCreate = params.get("create") === "1";
  const [serverError, setServerError] = useState<string | null>(null);
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const form = useForm<CreateValues>({ resolver: zodResolver(createSchema), defaultValues: { name: "" } });

  const onCreate = async (values: CreateValues) => {
    setServerError(null);
    try {
      const organization = await organizationsApi.create({ name: values.name });
      await switchOrganization(organization.id);
      toast.success(`${organization.name} is ready`);
      navigate("/", { replace: true });
    } catch (error) {
      setServerError(errorMessage(error, "Could not create the organisation"));
    }
  };

  const onOpenInvitation = () => {
    const token = extractInvitationToken(inviteInput);
    if (!token) {
      setInviteError("Paste the full invitation link or the token from it.");
      return;
    }
    setInviteError(null);
    navigate(`/invitations/${token}`);
  };

  const onOpenOrganization = async (organizationId: string) => {
    setSwitchingId(organizationId);
    try {
      await switchOrganization(organizationId);
      navigate("/", { replace: true });
    } catch (error) {
      toast.error(errorMessage(error, "Could not open the organisation"));
    } finally {
      setSwitchingId(null);
    }
  };

  const showExisting = organizations.length > 0 && !forceCreate;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {forceCreate ? "Create another organisation" : `Welcome, ${user?.full_name.split(" ")[0] ?? "there"}`}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {showExisting
            ? "Pick an organisation to continue, or set up a new one."
            : "Set up your organisation or join one you have been invited to."}
        </p>
      </div>

      {showExisting ? (
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Your organisations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {organizations.map((membership) => (
              <div
                key={membership.organization.id}
                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{membership.organization.name}</div>
                  <div className="mt-0.5">
                    <RoleBadge role={membership.role} />
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={switchingId !== null}
                  onClick={() => void onOpenOrganization(membership.organization.id)}
                >
                  {switchingId === membership.organization.id ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="size-4" aria-hidden="true" />
                  )}
                  Open
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card className="shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Building2 className="size-5 text-primary" aria-hidden="true" />
            <CardTitle className="text-base">Create an organisation</CardTitle>
          </div>
          <CardDescription>You will be the owner and can invite your team afterwards.</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onCreate)} className="space-y-4" noValidate>
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Organisation name</FormLabel>
                    <FormControl>
                      <Input placeholder="Acme Corporation" autoComplete="organization" {...field} />
                    </FormControl>
                    <FormDescription>A URL-friendly identifier is generated automatically.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {serverError ? (
                <Alert variant="destructive" role="alert">
                  <CircleAlert className="size-4" aria-hidden="true" />
                  <AlertDescription>{serverError}</AlertDescription>
                </Alert>
              ) : null}
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                Create organisation
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      {!forceCreate ? (
        <Card className="shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Mail className="size-5 text-primary" aria-hidden="true" />
              <CardTitle className="text-base">Have an invitation?</CardTitle>
            </div>
            <CardDescription>Paste the invitation link you received to join an existing organisation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                aria-label="Invitation link or token"
                placeholder="https://…/invitations/…"
                value={inviteInput}
                onChange={(event) => setInviteInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onOpenInvitation();
                }}
              />
              <Button type="button" variant="secondary" onClick={onOpenInvitation}>
                Continue
              </Button>
            </div>
            {inviteError ? <p className="text-sm text-destructive">{inviteError}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span className="truncate">Signed in as {user?.email}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            void logout().then(() => navigate("/login"));
          }}
        >
          <LogOut className="size-4" aria-hidden="true" />
          Sign out
        </Button>
      </div>
    </div>
  );
}
