"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { useStoreUser } from "../useStoreUser";

/**
 * Renders children only once the signed-in user's Convex row exists. Page
 * queries call requireUser, so they must not run before `users.store` commits.
 * `me` is reactive: children appear as soon as the row is created.
 */
export function UserGate({ children }: { children: React.ReactNode }) {
  const { failed, retry } = useStoreUser();
  const me = useQuery(api.users.me);

  if (me) return <>{children}</>;
  if (failed) {
    return (
      <EmptyState
        title="We couldn't set up your account"
        description="Something went wrong while syncing your profile."
        action={<Button variant="outline" onClick={retry}>Try again</Button>}
      />
    );
  }
  return <div className="h-40 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="Setting up your account" />;
}
