"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errors";

/**
 * Wraps a mutation call with a double-submit guard, a `pending` flag for
 * disabling buttons, and an error toast showing the backend's message.
 * `run` resolves to true on success so callers can close dialogs / reset forms.
 */
export function useAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<unknown>,
  successMessage?: string,
) {
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  const run = useCallback(
    async (...args: Args): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setPending(true);
      try {
        await action(...args);
        if (successMessage) toast.success(successMessage);
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [action, successMessage],
  );

  return { run, pending };
}
