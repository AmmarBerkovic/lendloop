"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { SearchXIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { CATEGORIES } from "@/convex/lib/validation";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { ToolCard } from "@/components/tools/ToolCard";

const ALL = "all";
const ITEMS = [
  { value: ALL, label: "All categories" },
  ...CATEGORIES.map((c) => ({ value: c, label: c })),
];

export function ToolBrowser() {
  const [category, setCategory] = useState<string>(ALL);
  const tools = useQuery(api.tools.browse, category === ALL ? {} : { category });

  return (
    <>
      <PageHeader
        title="Tools"
        description="Borrow from your neighbors. Request dates and the owner decides."
      />
      <div className="mb-5 flex items-center gap-2">
        <Label htmlFor="category-filter">Category</Label>
        <Select items={ITEMS} value={category} onValueChange={(v) => setCategory(v ?? ALL)}>
          <SelectTrigger id="category-filter" className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {tools === undefined ? (
        <ul
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
          aria-label="Loading tools"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="h-40 animate-pulse rounded-xl bg-muted" />
          ))}
        </ul>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={<SearchXIcon />}
          title={category === ALL ? "No tools listed yet" : `No tools in ${category}`}
          description={
            category === ALL
              ? "Be the first: add a tool under My listings."
              : "Try another category, or list one yourself."
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
    </>
  );
}
