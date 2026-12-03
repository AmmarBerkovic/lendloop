"use client";

import { useMutation, useQuery } from "convex/react";
import { UsersIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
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
import { PendingButton } from "@/components/PendingButton";
import { useAction } from "@/lib/useAction";

function TrustedToggle({
  userId,
  name,
  trusted,
}: {
  userId: Id<"users">;
  name: string;
  trusted: boolean;
}) {
  const set = useAction(useMutation(api.admin.setTrustedLender));
  return (
    <PendingButton
      variant={trusted ? "outline" : "default"}
      size="sm"
      pending={set.pending}
      pendingLabel="Saving..."
      aria-pressed={trusted}
      onClick={() => set.run({ userId, trusted: !trusted })}
    >
      {trusted ? "Remove Trusted" : "Make Trusted"}
      <span className="sr-only"> for {name}</span>
    </PendingButton>
  );
}

export function AdminUsers() {
  const users = useQuery(api.admin.listUsers);

  if (users === undefined) return <ListSkeleton label="Loading users" />;
  if (users.length === 0) return <EmptyState icon={<UsersIcon />} title="No users" />;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Trusted Lender</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((u) => (
          <TableRow key={u._id}>
            <TableCell className="font-medium">{u.name}</TableCell>
            <TableCell>{u.email}</TableCell>
            <TableCell className="capitalize">{u.role}</TableCell>
            <TableCell>
              {u.trustedLender ? <Badge variant="outline">Trusted</Badge> : "No"}
            </TableCell>
            <TableCell className="text-right">
              <TrustedToggle userId={u._id} name={u.name} trusted={u.trustedLender} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
