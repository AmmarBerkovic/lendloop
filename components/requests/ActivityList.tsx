"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatRelative } from "@/lib/time";
import { useNow } from "@/lib/useNow";

const LABEL = {
  notification_sent: "Notification sent",
  reminder_sent: "Reminder sent",
  workflow_failed: "Automation failed",
} as const;

/** Automation activity (emails sent, reminders, failures) for one request, newest first. */
export function ActivityList({ requestId }: { requestId: Id<"borrowRequests"> }) {
  const events = useQuery(api.automation.activityFor, { requestId });
  const now = useNow();

  if (events === undefined) {
    return (
      <div
        className="h-5 w-48 animate-pulse rounded bg-muted"
        aria-busy="true"
        aria-label="Loading activity"
      />
    );
  }
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">No automated activity yet.</p>;
  }
  return (
    <ul className="grid gap-1 text-sm">
      {events.map((e, i) => (
        <li key={`${e.type}-${e.occurredAt}-${i}`} className="flex flex-wrap gap-x-2">
          <span
            className={e.type === "workflow_failed" ? "font-medium text-destructive" : undefined}
          >
            {LABEL[e.type]}
          </span>
          <span className="text-muted-foreground">{formatRelative(e.occurredAt, now)}</span>
          {e.detail ? <span className="text-muted-foreground">({e.detail})</span> : null}
        </li>
      ))}
    </ul>
  );
}
