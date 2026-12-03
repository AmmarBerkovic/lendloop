"use client";

import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PendingButton } from "@/components/PendingButton";
import { useAction } from "@/lib/useAction";
import type { RequestStatus } from "@/components/StatusBadge";

interface Props {
  requestId: Id<"borrowRequests">;
  status: RequestStatus;
  /** Pending but past its end date: the server refuses approval, so only Decline is offered. */
  expired: boolean;
  role: "borrower" | "owner";
}

/** Buttons valid for this role and status. The server re-checks every one of them. */
export function RequestActions({ requestId, status, expired, role }: Props) {
  const cancel = useAction(useMutation(api.requests.cancel), "Request cancelled.");
  const approve = useAction(useMutation(api.requests.approve), "Request approved.");
  const decline = useAction(useMutation(api.requests.decline), "Request declined.");
  const returned = useAction(useMutation(api.requests.markReturned), "Marked as returned.");
  const busy = cancel.pending || approve.pending || decline.pending || returned.pending;
  const args = { requestId };

  if (role === "borrower" && status === "pending") {
    return (
      <PendingButton
        variant="outline"
        size="sm"
        pending={cancel.pending}
        pendingLabel="Cancelling..."
        disabled={busy}
        onClick={() => cancel.run(args)}
      >
        Cancel request
      </PendingButton>
    );
  }
  if (role === "owner" && status === "pending") {
    return (
      <div className="flex gap-2">
        {expired ? null : (
          <PendingButton
            size="sm"
            pending={approve.pending}
            pendingLabel="Approving..."
            disabled={busy}
            onClick={() => approve.run(args)}
          >
            Approve
          </PendingButton>
        )}
        <PendingButton
          variant="outline"
          size="sm"
          pending={decline.pending}
          pendingLabel="Declining..."
          disabled={busy}
          onClick={() => decline.run(args)}
        >
          Decline
        </PendingButton>
      </div>
    );
  }
  if (role === "owner" && status === "approved") {
    return (
      <PendingButton
        size="sm"
        pending={returned.pending}
        pendingLabel="Saving..."
        disabled={busy}
        onClick={() => returned.run(args)}
      >
        Mark returned
      </PendingButton>
    );
  }
  return null;
}
