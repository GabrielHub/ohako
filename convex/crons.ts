import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("sweep idle rooms", { hours: 24 }, internal.rooms.sweep);

export default crons;
