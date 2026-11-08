import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

type FilterValue = string | number | boolean | null | undefined;

/**
 * Keeps list filters and the page number in the URL so views are shareable and survive reloads.
 * Changing any filter resets the page; `setPage` only touches `page`.
 */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams();

  const get = useCallback((key: string): string | undefined => params.get(key) ?? undefined, [params]);
  const page = useMemo(() => {
    const parsed = Number(params.get("page") ?? "1");
    return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
  }, [params]);

  const set = useCallback(
    (updates: Record<string, FilterValue>, options: { resetPage?: boolean } = {}) => {
      const { resetPage = true } = options;
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(updates)) {
            if (value === undefined || value === null || value === "" || value === false) next.delete(key);
            else next.set(key, String(value));
          }
          if (resetPage) next.delete("page");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setPage = useCallback((next: number) => set({ page: next <= 1 ? null : next }, { resetPage: false }), [set]);

  return { get, page, set, setPage };
}

/** Debounces a text filter before it reaches the URL / the API. */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const handle = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(handle);
  }, [value, delay]);
  return debounced;
}

/**
 * A search box bound to a URL filter: local state for instant typing, debounced write-through,
 * and external URL changes (back button, links) flow back into the box.
 */
export function useSearchFilter(key = "search", delay = 300) {
  const { get, set } = useUrlFilters();
  const fromUrl = get(key) ?? "";
  const [value, setValue] = useState(fromUrl);
  const debounced = useDebouncedValue(value, delay);
  const lastWritten = useRef(fromUrl);

  useEffect(() => {
    if (debounced !== lastWritten.current) {
      lastWritten.current = debounced;
      set({ [key]: debounced || null });
    }
  }, [debounced, key, set]);

  useEffect(() => {
    if (fromUrl !== lastWritten.current) {
      lastWritten.current = fromUrl;
      setValue(fromUrl);
    }
  }, [fromUrl]);

  return { value, setValue, applied: fromUrl || undefined };
}

/** Shared option value meaning "no filter" for selects (Radix selects cannot hold ""). */
export const ALL = "all";

export function fromAll(value: string): string | null {
  return value === ALL ? null : value;
}
