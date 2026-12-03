"use client";

import { useMutation, useQuery } from "convex/react";
import { Trash2Icon, WrenchIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { ListSkeleton } from "@/components/ListSkeleton";

export function AdminListings() {
  const tools = useQuery(api.tools.browse, {});
  const remove = useMutation(api.admin.removeTool);

  if (tools === undefined) return <ListSkeleton label="Loading listings" />;
  if (tools.length === 0)
    return (
      <EmptyState
        icon={<WrenchIcon />}
        title="No listings"
        description="Nothing has been listed yet."
      />
    );

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Tool</TableHead>
          <TableHead>Category</TableHead>
          <TableHead>Owner</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tools.map((t) => (
          <TableRow key={t._id}>
            <TableCell className="font-medium">{t.name}</TableCell>
            <TableCell>{t.category}</TableCell>
            <TableCell>{t.ownerName}</TableCell>
            <TableCell>{t.available ? "Available" : "On loan"}</TableCell>
            <TableCell className="text-right">
              <ConfirmDialog
                trigger={
                  <Button variant="destructive" size="sm">
                    <Trash2Icon aria-hidden />
                    Remove
                    <span className="sr-only"> {t.name}</span>
                  </Button>
                }
                title={`Remove ${t.name}?`}
                description={`This takes ${t.ownerName}'s listing off the board and declines its pending requests and any approved loan that hasn't started yet (borrowers are notified). Loans already under way stay active and can still be marked returned.`}
                confirmLabel="Remove listing"
                pendingLabel="Removing..."
                onConfirm={() => remove({ toolId: t._id })}
                successMessage="Listing removed."
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
