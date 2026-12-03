import { PencilIcon, Trash2Icon } from "lucide-react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ToolForm } from "@/components/tools/ToolForm";

type Listing = FunctionReturnType<typeof api.tools.mine>[number];

const DELETE_BLOCKED =
  "Has an approved loan. Mark it returned from Incoming requests before removing it.";

export function ListingRow({ tool }: { tool: Listing }) {
  const remove = useMutation(api.tools.remove);

  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-medium">{tool.name}</h3>
          <Badge variant="secondary">{tool.category}</Badge>
          <Badge variant="outline" className="capitalize">
            {tool.condition}
          </Badge>
          <Badge variant={tool.available ? "default" : "secondary"}>
            {tool.available ? "Available" : "On loan"}
          </Badge>
        </div>
        {tool.description ? (
          <p className="mt-1 line-clamp-2 text-sm whitespace-pre-line text-muted-foreground">
            {tool.description}
          </p>
        ) : null}
        {tool.hasActiveLoan ? (
          <p id={`blocked-${tool._id}`} className="mt-1 text-xs text-muted-foreground">
            {DELETE_BLOCKED}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        <ToolForm
          toolId={tool._id}
          initial={{
            name: tool.name,
            category: tool.category,
            condition: tool.condition,
            description: tool.description,
          }}
          trigger={
            <Button variant="outline" size="sm">
              <PencilIcon aria-hidden />
              Edit
            </Button>
          }
        />
        {tool.hasActiveLoan ? (
          <span title={DELETE_BLOCKED}>
            <Button
              variant="destructive"
              size="sm"
              disabled
              aria-describedby={`blocked-${tool._id}`}
            >
              <Trash2Icon aria-hidden />
              Delete
            </Button>
          </span>
        ) : (
          <ConfirmDialog
            trigger={
              <Button variant="destructive" size="sm">
                <Trash2Icon aria-hidden />
                Delete
              </Button>
            }
            title={`Delete ${tool.name}?`}
            description="The listing disappears for everyone and any pending requests are declined. Past loans stay in the history."
            confirmLabel="Delete listing"
            pendingLabel="Deleting..."
            onConfirm={() => remove({ toolId: tool._id })}
            successMessage="Listing deleted."
          />
        )}
      </div>
    </li>
  );
}
