"use client";

import { useQuery } from "convex/react";
import { InboxIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { EmptyState } from "@/components/EmptyState";
import { ListSkeleton } from "@/components/ListSkeleton";
import { PageHeader } from "@/components/PageHeader";
import { RequestCard } from "@/components/requests/RequestCard";

const COPY = {
  borrower: {
    title: "My requests",
    description: "Tools you've asked to borrow.",
    emptyTitle: "No requests yet",
    emptyDescription: "Browse Tools and request something you need.",
  },
  owner: {
    title: "Incoming requests",
    description: "Requests for tools you've listed.",
    emptyTitle: "Nothing incoming",
    emptyDescription: "When a neighbor asks to borrow one of your tools it shows up here.",
  },
} as const;

/** Shared page body for /my/requests (role=borrower) and /my/incoming (role=owner). */
export function RequestList({ role }: { role: "borrower" | "owner" }) {
  const borrowerRequests = useQuery(api.requests.mine, role === "borrower" ? {} : "skip");
  const ownerRequests = useQuery(api.requests.incoming, role === "owner" ? {} : "skip");
  const requests = role === "borrower" ? borrowerRequests : ownerRequests;
  const copy = COPY[role];

  return (
    <>
      <PageHeader title={copy.title} description={copy.description} />
      {requests === undefined ? (
        <ListSkeleton label={`Loading ${copy.title.toLowerCase()}`} />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<InboxIcon />}
          title={copy.emptyTitle}
          description={copy.emptyDescription}
        />
      ) : (
        <ul className="grid gap-3">
          {requests.map((r) => (
            <RequestCard key={r._id} request={r} role={role} />
          ))}
        </ul>
      )}
    </>
  );
}
