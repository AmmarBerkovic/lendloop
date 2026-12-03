"use client";

import { useQuery } from "convex/react";
import { CheckCircle2Icon } from "lucide-react";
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
import { formatRelative } from "@/lib/time";
import { useNow } from "@/lib/useNow";

const SOURCE = { outbox: "Notification delivery", workflow: "n8n workflow" } as const;

export function AdminFailures() {
  const rows = useQuery(api.admin.failedAutomations);
  const now = useNow();

  if (rows === undefined) return <ListSkeleton label="Loading automation failures" />;
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<CheckCircle2Icon />}
        title="No automation failures"
        description="Failed deliveries and workflow errors will appear here."
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Source</TableHead>
          <TableHead>Request</TableHead>
          <TableHead>Message</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={`${r.source}-${r.id}`}>
            <TableCell>{formatRelative(r.at, now)}</TableCell>
            <TableCell>{SOURCE[r.source]}</TableCell>
            <TableCell className="font-mono text-xs">{r.requestId ?? "n/a"}</TableCell>
            <TableCell className="whitespace-normal">{r.message}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
