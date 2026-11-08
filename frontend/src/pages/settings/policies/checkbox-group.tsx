import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface CheckboxOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

interface CheckboxGroupProps<T extends string> {
  options: readonly CheckboxOption<T>[];
  value: T[];
  onChange: (value: T[]) => void;
  disabled?: boolean;
  /** Accessible name of the whole group. */
  label: string;
  columns?: 1 | 2 | 3;
  className?: string;
}

/** A set of checkboxes bound to an array value (roles, document types, field names). */
export function CheckboxGroup<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  label,
  columns = 2,
  className,
}: CheckboxGroupProps<T>) {
  const groupId = useId();
  const toggle = (option: T, checked: boolean) => {
    const next = checked ? [...value, option] : value.filter((item) => item !== option);
    // keep the option order stable so payloads are deterministic
    onChange(options.map((o) => o.value).filter((o) => next.includes(o)));
  };

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "grid gap-2",
        columns === 1 ? "grid-cols-1" : columns === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-3",
        className,
      )}
    >
      {options.map((option) => {
        const id = `${groupId}-${option.value}`;
        const checked = value.includes(option.value);
        return (
          <div key={option.value} className="flex items-start gap-2 rounded-md border px-3 py-2">
            <Checkbox
              id={id}
              checked={checked}
              disabled={disabled}
              onCheckedChange={(state) => toggle(option.value, state === true)}
              className="mt-0.5"
            />
            <div className="min-w-0">
              <Label htmlFor={id} className="cursor-pointer text-sm font-medium">
                {option.label}
              </Label>
              {option.description ? <p className="text-xs text-muted-foreground">{option.description}</p> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
