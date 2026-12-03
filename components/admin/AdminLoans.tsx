"use client";

import { useQuery } from "convex/react";
import { InboxIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/EmptyState";
import { ListSkeleton } from "@/components/ListSkeleton";
import { StatusBadge } from "@/components/StatusBadge";
import { ActivityList } from "@/components/requests/ActivityList";
import { formatRange } from "@/lib/format";

export function AdminLoans() {
  const loans = useQuery(api.admin.listAllLoans);

  if (loans === undefined) return <ListSkeleton label="Loading loans" />;
  if (loans.length === 0)
    return (
      <EmptyState
        icon={<InboxIcon />}
        title="No loans yet"
        description="Requests will show up here."
      />
    );

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Tool</TableHead>
          <TableHead>Owner</TableHead>
          <TableHead>Borrower</TableHead>
          <TableHead>Dates</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Activity</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loans.map((l) => (
          <TableRow key={l._id}>
            <TableCell className="font-medium">{l.toolName}</TableCell>
            <TableCell>{l.ownerName}</TableCell>
            <TableCell>{l.borrowerName}</TableCell>
            <TableCell className="whitespace-normal">
              {formatRange(l.startDate, l.endDate)}
            </TableCell>
            <TableCell>
              <StatusBadge
                status={l.status}
                started={l.started}
                overdue={l.overdue}
                expired={l.expired}
              />
            </TableCell>
            <TableCell className="whitespace-normal">
              <ActivityList requestId={l._id} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
