import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/format";
import { errorMessage } from "@/services/api-client";
import { organizationsApi } from "@/services/organizations";
import { ROLES, type Member, type Role } from "@/types/api";

interface ChangeRoleDialogProps {
  member: Member | null;
  onOpenChange: (open: boolean) => void;
}

export function ChangeRoleDialog({ member, onOpenChange }: ChangeRoleDialogProps) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role>("EMPLOYEE");

  useEffect(() => {
    if (member) setRole(member.role);
  }, [member]);

  const change = useMutation({
    mutationFn: ({ memberId, nextRole }: { memberId: string; nextRole: Role }) =>
      organizationsApi.changeRole(memberId, nextRole),
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organization", "members"] }),
        queryClient.invalidateQueries({ queryKey: ["organization", "summary"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]);
      toast.success(`${updated.user.full_name} is now ${ROLE_LABELS[updated.role].toLowerCase()}`);
      onOpenChange(false);
    },
    onError: (error) => toast.error(errorMessage(error, "Could not change the role")),
  });

  return (
    <Dialog open={member !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change role</DialogTitle>
          <DialogDescription>
            {member ? (
              <>
                Update what <span className="font-medium text-foreground">{member.user.full_name}</span> can do in
                this organisation.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="member-role">Role</Label>
          <Select value={role} onValueChange={(value) => setRole(value as Role)}>
            <SelectTrigger id="member-role" aria-label="Role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((option) => (
                <SelectItem key={option} value={option}>
                  {ROLE_LABELS[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={change.isPending}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!member || role === member.role || change.isPending}
            onClick={() => member && change.mutate({ memberId: member.id, nextRole: role })}
          >
            {change.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Save role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
