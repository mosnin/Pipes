// @ts-nocheck
import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Sends what an immediate drain missed (a crash, an outage, a retry coming due).
crons.interval("admetos outbox drain", { minutes: 1 }, internal.admetosOutbox.drain, {});
// Sent rows are kept seven days; dead letters are kept.
crons.daily("admetos outbox prune", { hourUTC: 3, minuteUTC: 17 }, internal.admetosOutbox.prune, {});

export default crons;
