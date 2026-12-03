import { v, type Infer } from "convex/values";

/** Every request notification event: the single source for the validator, type and list. */
const eventValidator = v.union(
  v.literal("request_created"),
  v.literal("request_approved"),
  v.literal("request_declined"),
  v.literal("request_cancelled"),
  v.literal("request_returned"),
);
export type NotificationEvent = Infer<typeof eventValidator>;
export const EVENTS: readonly NotificationEvent[] = eventValidator.members.map((m) => m.value);

/** Data-minimized payload: only what n8n needs to send one email. */
export const notificationPayload = v.object({
  requestId: v.string(),
  event: eventValidator,
  toolName: v.string(),
  recipientEmail: v.string(),
  recipientFirstName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
});
export type NotificationPayload = Infer<typeof notificationPayload>;
