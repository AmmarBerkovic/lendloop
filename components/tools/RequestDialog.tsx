"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { addDays, daysInclusive, isIsoDate, todayUtc } from "@/convex/lib/dates";
import { MAX_LOAN_DAYS } from "@/convex/lib/validation";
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
import { PendingButton } from "@/components/PendingButton";
import { useAction } from "@/lib/useAction";

/** Client-side mirror of the server's date rules (requests.create); the server stays authoritative. */
export function validateRange(start: string, end: string, today: string): string | null {
  if (!isIsoDate(start) || !isIsoDate(end)) return "Choose a start and end date.";
  if (start < today) return "Start date cannot be in the past.";
  if (end < start) return "End date cannot be before the start date.";
  if (daysInclusive(start, end) > MAX_LOAN_DAYS) {
    return `A loan can last at most ${MAX_LOAN_DAYS} days.`;
  }
  return null;
}

export function RequestDialog({ toolId, toolName }: { toolId: Id<"tools">; toolName: string }) {
  const create = useMutation(api.requests.create);
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [touched, setTouched] = useState(false);
  const { run, pending } = useAction(create, "Request sent. The owner has been notified.");

  const today = todayUtc();
  const problem = validateRange(start, end, today);

  function onOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (next) {
      setStart("");
      setEnd("");
      setTouched(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (problem) return;
    if (await run({ toolId, startDate: start, endDate: end })) setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>Request</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Request {toolName}</DialogTitle>
            <DialogDescription>
              Pick the days you need it, up to {MAX_LOAN_DAYS} days. Dates are calendar days in UTC.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor={`start-${toolId}`}>From</Label>
              <Input
                id={`start-${toolId}`}
                type="date"
                required
                min={today}
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  if (e.target.value && (!end || end < e.target.value)) setEnd(e.target.value);
                }}
                aria-invalid={touched && problem ? true : undefined}
                aria-describedby={`range-error-${toolId}`}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`end-${toolId}`}>Until (returned by)</Label>
              <Input
                id={`end-${toolId}`}
                type="date"
                required
                min={start || today}
                max={isIsoDate(start) ? addDays(start, MAX_LOAN_DAYS - 1) : undefined}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                aria-invalid={touched && problem ? true : undefined}
                aria-describedby={`range-error-${toolId}`}
              />
            </div>
          </div>
          <p id={`range-error-${toolId}`} role="alert" className="min-h-5 text-sm text-destructive">
            {touched && problem ? problem : ""}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <PendingButton type="submit" pending={pending} pendingLabel="Sending...">
              Send request
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
