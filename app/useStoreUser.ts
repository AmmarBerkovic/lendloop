"use client";

import { useEffect } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Syncs the Clerk identity into the Convex `users` table once per authenticated
 * session. Idempotent server-side; failures are logged, never thrown, so a sync
 * problem cannot crash the UI.
 */
export function useStoreUser() {
  const { isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);

  useEffect(() => {
    if (!isAuthenticated) return;
    store({}).catch((err) => console.error("Failed to sync user", err));
  }, [isAuthenticated, store]);
}
