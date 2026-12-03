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

/** Badge for a borrow request's lifecycle state. `overdue` overrides an approved loan. */
export function StatusBadge({
  status,
  overdue = false,
  className,
}: {
  status: RequestStatus;
  overdue?: boolean;
  className?: string;
}) {
  if (overdue && status === "approved") {
    return <Badge className={cn("bg-destructive text-white", className)}>Overdue</Badge>;
  }
  const { label, className: tone } = STATUS[status];
  return <Badge className={cn(tone, className)}>{label}</Badge>;
}
