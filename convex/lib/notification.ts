import { v } from "convex/values";

export const EVENTS = [
  "request_created",
  "request_approved",
  "request_declined",
  "request_cancelled",
  "request_returned",
] as const;
export type NotificationEvent = (typeof EVENTS)[number];

/** Data-minimized payload: only what n8n needs to send one email. */
export const notificationPayload = v.object({
  requestId: v.string(),
  event: v.union(
    v.literal("request_created"),
    v.literal("request_approved"),
    v.literal("request_declined"),
    v.literal("request_cancelled"),
    v.literal("request_returned"),
  ),
  toolName: v.string(),
  recipientEmail: v.string(),
  recipientFirstName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
});
export type NotificationPayload = {
  requestId: string;
  event: NotificationEvent;
  toolName: string;
  recipientEmail: string;
  recipientFirstName: string;
  startDate: string;
  endDate: string;
};
