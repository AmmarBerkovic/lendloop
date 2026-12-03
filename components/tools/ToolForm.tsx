"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, DESCRIPTION_MAX, NAME_MAX } from "@/convex/lib/validation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PendingButton } from "@/components/PendingButton";
import { useAction } from "@/lib/useAction";

type Condition = (typeof CONDITIONS)[number];

export interface ToolFormValues {
  name: string;
  category: string;
  condition: Condition;
  description: string;
}

const EMPTY: ToolFormValues = {
  name: "",
  category: CATEGORIES[0],
  condition: "good",
  description: "",
};
const CATEGORY_ITEMS = CATEGORIES.map((c) => ({ value: c, label: c }));
const CONDITION_ITEMS = CONDITIONS.map((c) => ({
  value: c,
  label: c[0].toUpperCase() + c.slice(1),
}));

function Counter({ id, length, max }: { id: string; length: number; max: number }) {
  return (
    <span
      id={id}
      className={`text-xs ${length > max ? "text-destructive" : "text-muted-foreground"}`}
    >
      {length}/{max}
    </span>
  );
}

/** Create (no `toolId`) or edit (with `toolId` + `initial`) a listing, in a dialog. */
export function ToolForm({
  toolId,
  initial,
  trigger,
}: {
  toolId?: Id<"tools">;
  initial?: ToolFormValues;
  trigger: React.ReactElement;
}) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const editing = toolId !== undefined;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<ToolFormValues>(initial ?? EMPTY);
  const { run, pending } = useAction(
    (v: ToolFormValues) => (toolId ? update({ toolId, ...v }) : create(v)),
    editing ? "Listing updated." : "Tool listed.",
  );

  const set = <K extends keyof ToolFormValues>(key: K, value: ToolFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const nameLen = values.name.trim().length;
  const valid = nameLen > 0 && nameLen <= NAME_MAX && values.description.length <= DESCRIPTION_MAX;

  function onOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (next) setValues(initial ?? EMPTY);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    if (await run(values)) setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit listing" : "List a tool"}</DialogTitle>
            <DialogDescription>
              Neighbors see the name, category, condition and description. Your email is never
              shown.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="tool-name">Name</Label>
              <Counter id="tool-name-count" length={values.name.length} max={NAME_MAX} />
            </div>
            <Input
              id="tool-name"
              required
              maxLength={NAME_MAX}
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              aria-describedby="tool-name-count"
              autoComplete="off"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="tool-category">Category</Label>
              <Select
                items={CATEGORY_ITEMS}
                value={values.category}
                onValueChange={(v) => v && set("category", v)}
              >
                <SelectTrigger id="tool-category" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_ITEMS.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="tool-condition">Condition</Label>
              <Select
                items={CONDITION_ITEMS}
                value={values.condition}
                onValueChange={(v) => v && set("condition", v as Condition)}
              >
                <SelectTrigger id="tool-condition" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONDITION_ITEMS.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="tool-description">Description (optional)</Label>
              <Counter
                id="tool-desc-count"
                length={values.description.length}
                max={DESCRIPTION_MAX}
              />
            </div>
            <Textarea
              id="tool-description"
              rows={4}
              maxLength={DESCRIPTION_MAX}
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              aria-describedby="tool-desc-count"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <PendingButton
              type="submit"
              pending={pending}
              pendingLabel="Saving..."
              disabled={!valid}
            >
              {editing ? "Save changes" : "List tool"}
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
