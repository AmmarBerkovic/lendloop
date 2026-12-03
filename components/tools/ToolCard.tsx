import { BadgeCheckIcon } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { RequestDialog } from "@/components/tools/RequestDialog";

export type ToolCardData = FunctionReturnType<typeof api.tools.browse>[number];

export function ToolCard({ tool }: { tool: ToolCardData }) {
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-medium">{tool.name}</h3>
        <Badge
          variant={tool.available ? "default" : "secondary"}
          className={
            tool.available
              ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200"
              : undefined
          }
        >
          {tool.available ? "Available" : "On loan"}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant="secondary">{tool.category}</Badge>
        <Badge variant="outline" className="capitalize">
          {tool.condition}
        </Badge>
      </div>
      {tool.description ? (
        <p className="text-sm whitespace-pre-line text-muted-foreground">{tool.description}</p>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <p className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
          <span className="truncate">{tool.ownerName}</span>
          {tool.ownerTrusted ? (
            <Badge variant="outline" className="shrink-0 gap-1">
              <BadgeCheckIcon className="size-3" aria-hidden />
              Trusted Lender
            </Badge>
          ) : null}
        </p>
        {tool.isMine ? (
          <span className="text-sm font-medium text-muted-foreground">Yours</span>
        ) : (
          <RequestDialog toolId={tool._id} toolName={tool.name} />
        )}
      </div>
    </li>
  );
}
