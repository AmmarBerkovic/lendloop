"use client";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { errorMessage } from "@/lib/errors";

/** Route-level error boundary: failed queries (e.g. a non-admin hitting /admin) land here. */
export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState
      title="We couldn't load this page"
      description={errorMessage(error)}
      action={
        <Button variant="outline" onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
