import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Keep "No end date" BnBs showing the next 12 months as days pass.
// 21:05 UTC = 00:05 in Kenya, just after midnight.
crons.daily(
    "refresh no-end-date BnBs",
    { hourUTC: 21, minuteUTC: 5 },
    internal.properties.refreshOpenEndedBnbs
);

// Viewing and booking requests nobody answered within 48 hours become "expired".
crons.hourly(
    "expire unanswered requests",
    { minuteUTC: 15 },
    internal.requests.expireStale
);

// Tell seekers who tapped "Notify me" that a home is ready for viewing.
// 05:00 UTC = 8:00 in Kenya.
crons.daily(
    "notify seekers when homes are ready",
    { hourUTC: 5, minuteUTC: 0 },
    internal.requests.notifyAvailable
);

export default crons;