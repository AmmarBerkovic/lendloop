"use client";

import { useCallback, useEffect, useState } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Syncs the Clerk identity into the Convex `users` table once per authenticated
 * session (idempotent server-side). Failures never throw; they are returned so
 * the caller can show a message and offer `retry`.
 */
export function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    store({}).then(
      () => !cancelled && setFailed(false),
      (err) => {
        console.error("Failed to sync user", err);
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, store, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  return { failed, retry };
}
