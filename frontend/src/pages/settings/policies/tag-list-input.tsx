import { Plus, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface TagListInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  /** Accessible name for the text input, e.g. "Add purchase category". */
  inputLabel: string;
  placeholder?: string;
  maxLength?: number;
}

/** Chip list with an inline "add" input — used for the editable category lists. */
export function TagListInput({
  value,
  onChange,
  disabled = false,
  inputLabel,
  placeholder = "Add an item and press Enter",
  maxLength = 100,
}: TagListInputProps) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const next = draft.trim();
    if (!next) return;
    if (!value.some((item) => item.toLowerCase() === next.toLowerCase())) onChange([...value, next]);
    setDraft("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2" aria-live="polite">
        {value.length === 0 ? <span className="text-sm text-muted-foreground">No items yet.</span> : null}
        {value.map((item) => (
          <Badge key={item} variant="secondary" className="gap-1 py-1 pr-1 pl-2.5 text-sm font-normal">
            {item}
            {!disabled ? (
              <button
                type="button"
                className="rounded-full p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                onClick={() => onChange(value.filter((other) => other !== item))}
                aria-label={`Remove ${item}`}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </Badge>
        ))}
      </div>
      {!disabled ? (
        <div className="flex gap-2">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            maxLength={maxLength}
            aria-label={inputLabel}
          />
          <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>
            <Plus className="size-4" aria-hidden="true" />
            Add
          </Button>
        </div>
      ) : null}
    </div>
  );
}
