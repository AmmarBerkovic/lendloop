import type { Doc } from "../_generated/dataModel";

/** First name for greetings/emails; never empty (falls back to email local-part). */
export function firstName(user: Pick<Doc<"users">, "name" | "email">): string {
  const first = user.name.trim().split(/\s+/)[0];
  if (first) return first;
  return user.email.split("@")[0] || "there";
}
