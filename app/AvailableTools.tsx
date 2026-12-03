"use client";

import { useQuery } from "convex/react";
import { WrenchIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/EmptyState";

export function AvailableTools() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <section aria-labelledby="available-heading">
      <h2 id="available-heading" className="mb-4 text-xl font-semibold tracking-tight">
        Available now
      </h2>
      {tools === undefined ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading tools">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="h-20 animate-pulse rounded-xl bg-muted" />
          ))}
        </ul>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={<WrenchIcon />}
          title="No tools available right now"
          description="Check back soon, or sign in and list a tool of your own."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool, i) => (
            <li
              key={`${tool.name}-${i}`}
              className="flex flex-col items-start gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
            >
              <span className="font-medium">{tool.name}</span>
              <Badge variant="secondary">{tool.category}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
