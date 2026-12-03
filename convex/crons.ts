import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Re-schedules outbox deliveries stranded by an interrupted action.
crons.interval("recover stranded outbox deliveries", { minutes: 1 }, internal.outbox.recoverStranded, {});

export default crons;
