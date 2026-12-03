"use client";

import { useQuery } from "convex/react";
import { PlusIcon, WrenchIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { ListSkeleton } from "@/components/ListSkeleton";
import { PageHeader } from "@/components/PageHeader";
import { ListingRow } from "@/components/tools/ListingRow";
import { ToolForm } from "@/components/tools/ToolForm";

export function MyListings() {
  const tools = useQuery(api.tools.mine);

  return (
    <>
      <PageHeader
        title="My listings"
        description="Tools you lend out."
        action={
          <ToolForm
            trigger={
              <Button>
                <PlusIcon aria-hidden />
                List a tool
              </Button>
            }
          />
        }
      />
      {tools === undefined ? (
        <ListSkeleton label="Loading your listings" />
      ) : tools.length === 0 ? (
        <EmptyState
          icon={<WrenchIcon />}
          title="You haven't listed anything yet"
          description="Got a drill or a ladder gathering dust? List it so neighbors can borrow it."
          action={
            <ToolForm
              trigger={
                <Button>
                  <PlusIcon aria-hidden />
                  List a tool
                </Button>
              }
            />
          }
        />
      ) : (
        <ul className="grid gap-3">
          {tools.map((tool) => (
            <ListingRow key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
    </>
  );
}
