"use client";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { errorMessage } from "@/lib/errors";

/**
 * Route-level error boundary: a query or render that throws (e.g. a backend error
 * or an unreachable deployment) lands here. Expected states such as a non-admin on
 * /admin are rendered by the pages themselves.
 */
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
