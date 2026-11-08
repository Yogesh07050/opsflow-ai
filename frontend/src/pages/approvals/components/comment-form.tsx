import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Send } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";

const schema = z.object({
  comment: z.string().trim().min(1, "Write something first").max(2000, "Keep the comment under 2,000 characters"),
});
type Values = z.infer<typeof schema>;

interface CommentFormProps {
  busy: boolean;
  onSubmit: (comment: string) => Promise<unknown>;
}

/** Anyone who can see the approval may leave a comment (recorded in the history). */
export function CommentForm({ busy, onSubmit }: CommentFormProps) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { comment: "" } });
  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values.comment);
      form.reset();
    } catch {
      // Reported by the parent via toast; keep the text so the user can retry.
    }
  });
  return (
    <Form {...form}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3" noValidate>
        <FormField
          control={form.control}
          name="comment"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Add a comment</FormLabel>
              <FormControl>
                <Textarea rows={3} placeholder="Ask a question or add context for the approver" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex justify-end">
          <Button type="submit" variant="outline" size="sm" disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
            Post comment
          </Button>
        </div>
      </form>
    </Form>
  );
}
