"use client";

import { useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { StatusBadge } from "@/components/StatusBadge";
import { ActivityList } from "@/components/requests/ActivityList";
import { RequestActions } from "@/components/requests/RequestActions";
import { formatRange } from "@/lib/format";
import { cn } from "@/lib/utils";

export type RequestView = FunctionReturnType<typeof api.requests.mine>[number];

/**
 * One request or loan. `role` is the viewer's side: a borrower sees the owner's
 * name, an owner sees the borrower's (the backend already picks the counterpart).
 */
export function RequestCard({
  request,
  role,
}: {
  request: RequestView;
  role: "borrower" | "owner";
}) {
  const [showActivity, setShowActivity] = useState(false);
  const panelId = `activity-${request._id}`;

  return (
    <li className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{request.toolName}</h3>
            <StatusBadge
              status={request.status}
              started={request.started}
              overdue={request.overdue}
              expired={request.expired}
            />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {role === "borrower" ? "Owner" : "Requested by"} {request.counterpartName}
            <span aria-hidden> · </span>
            <span className="block sm:inline">
              {formatRange(request.startDate, request.endDate)}
            </span>
          </p>
          {request.overdue ? (
            <p className="mt-1 text-sm font-medium text-destructive">
              Past its end date and not yet returned.
            </p>
          ) : null}
          {request.expired ? (
            <p className="mt-1 text-sm text-muted-foreground">
              These dates have passed, so the request can no longer be approved.
            </p>
          ) : null}
        </div>
        <RequestActions
          requestId={request._id}
          status={request.status}
          expired={request.expired}
          role={role}
        />
      </div>
      <button
        type="button"
        onClick={() => setShowActivity((v) => !v)}
        aria-expanded={showActivity}
        aria-controls={panelId}
        className="mt-3 flex items-center gap-1 rounded text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ChevronDownIcon
          className={cn("size-4 transition-transform", showActivity && "rotate-180")}
          aria-hidden
        />
        Activity
      </button>
      <div id={panelId} hidden={!showActivity} className="mt-2">
        {showActivity ? <ActivityList requestId={request._id} /> : null}
      </div>
    </li>
  );
}
