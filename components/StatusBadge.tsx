import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type RequestStatus = "pending" | "approved" | "declined" | "cancelled" | "returned";

const STATUS: Record<RequestStatus, { label: string; className: string }> = {
  pending: {
    label: "Pending",
    className: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
  },
  approved: {
    label: "On loan",
    className: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200",
  },
  declined: { label: "Declined", className: "bg-destructive/10 text-destructive" },
  cancelled: { label: "Cancelled", className: "bg-muted text-muted-foreground" },
  returned: {
    label: "Returned",
    className: "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200",
  },
};

/**
 * Badge for a borrow request's lifecycle state, using the flags from the backend view:
 * an approved loan reads "Approved" until its start date, "On loan" once it has
 * started (the same rule that makes the tool unavailable) and "Overdue" after its end
 * date. A pending request past its end date reads "Expired".
 */
export function StatusBadge({
  status,
  started,
  overdue,
  expired,
  className,
}: {
  status: RequestStatus;
  started: boolean;
  overdue: boolean;
  expired: boolean;
  className?: string;
}) {
  if (status === "approved" && overdue) {
    return <Badge className={cn("bg-destructive text-white", className)}>Overdue</Badge>;
  }
  if (status === "approved" && !started) {
    return (
      <Badge
        className={cn(
          "bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-200",
          className,
        )}
      >
        Approved
      </Badge>
    );
  }
  if (status === "pending" && expired) {
    return <Badge className={cn("bg-muted text-muted-foreground", className)}>Expired</Badge>;
  }
  const { label, className: tone } = STATUS[status];
  return <Badge className={cn(tone, className)}>{label}</Badge>;
}
