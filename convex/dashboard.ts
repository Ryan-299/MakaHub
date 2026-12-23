import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

// ---------------------------------------------------------------------------
// Everything the lister dashboard shows, for the signed-in lister only.
// Read-only: it changes nothing. Numbers come from what Rentike already
// records (views, chats, requests, call taps, BnB calendars), so listers
// never type anything extra.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;
const CHART_DAYS = 30; // interest chart: last 30 days
const BNB_WINDOW = 30; // BnB nights: next 30 days
const CALENDAR_DAYS = 35; // BnB calendar: five weeks from today
const REPLY_WINDOW_MS = 90 * DAY_MS; // reply time: requests from the last 90 days

/** Kenya calendar day number for a time in milliseconds. */
const kenyaDay = (ms: number): number => Math.floor((ms + KENYA_OFFSET_MS) / DAY_MS);
const dayToDate = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
const dateToDay = (date: string | undefined | null): number | null => {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const ms = Date.parse(`${date}T00:00:00Z`);
    return Number.isNaN(ms) ? null : Math.round(ms / DAY_MS);
};
const monthOf = (day: number): string => dayToDate(day).slice(0, 7);
const isoToDay = (iso: string | undefined | null): number | null => {
    if (!iso) return null;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : kenyaDay(ms);
};
/** Monday = 0 ... Sunday = 6. */
const weekdayOf = (day: number): number => (new Date(day * DAY_MS).getUTCDay() + 6) % 7;

type Calendar = {
    start: number;
    end: number; // last night, inclusive
    blocked: Set<number>; // closed nights (host-blocked or every room booked)
    price: number;
    accepting: boolean;
    units: number; // identical rooms of this type (1 for a whole BnB)
    roomTypeId?: string;
};

/** One calendar per bookable thing (the BnB, or each of its unit types). */
const bnbCalendars = (bnb: NonNullable<Doc<"properties">["bnb"]>, today: number): Calendar[] => {
    const make = (
        availableFrom: string | undefined,
        duration: number | undefined,
        openEnded: boolean | undefined,
        blockedDates: string[] | undefined,
        price: number,
        accepting: boolean,
        units = 1,
        roomTypeId?: string
    ): Calendar | null => {
        const start = dateToDay(availableFrom);
        if (start === null || !duration || duration < 1) return null;
        const end = openEnded === true ? Math.max(start, today + 364) : start + duration - 1;
        const blocked = new Set<number>();
        for (const date of blockedDates ?? []) {
            const day = dateToDay(date);
            if (day !== null) blocked.add(day);
        }
        return { start, end, blocked, price, accepting, units, roomTypeId };
    };

    const buildingOn = bnb.buildingAccepting ?? bnb.accepting;
    const types = bnb.unitTypes ?? [];
    if (types.length === 0) {
        const one = make(bnb.availableFrom, bnb.hostingDurationNights, bnb.openEnded, bnb.blockedDates, bnb.pricePerNight, bnb.accepting);
        return one ? [one] : [];
    }

    const calendars: Calendar[] = [];
    for (const type of types) {
        const one = make(
            type.availableFrom ?? bnb.availableFrom,
            type.hostingDurationNights ?? bnb.hostingDurationNights,
            type.availableFrom !== undefined ? type.openEnded : bnb.openEnded,
            type.blockedDates,
            type.pricePerNight,
            buildingOn !== false && type.accepting !== false,
            Math.max(1, type.unitCount ?? 1),
            type.id
        );
        if (one) calendars.push(one);
    }
    return calendars;
};

export const listerOverview = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return null;
        const listerId = identity.subject;

        const now = Date.now();
        const today = kenyaDay(now);
        const thisMonth = monthOf(today);
        const firstOfThisMonth = dateToDay(`${thisMonth}-01`) as number;
        const lastMonth = monthOf(firstOfThisMonth - 1);
        const chartStart = today - (CHART_DAYS - 1);

        const listings = await ctx.db
            .query("properties")
            .withIndex("by_lister", (q) => q.eq("lister.id", listerId))
            .collect();

        // Views and call taps for this month and last month.
        const viewsByMonth = async (month: string) =>
            await ctx.db
                .query("propertyViews")
                .withIndex("by_lister_month", (q) => q.eq("listerId", listerId).eq("month", month))
                .collect();
        const tapsByMonth = async (month: string) =>
            await ctx.db
                .query("callTaps")
                .withIndex("by_lister_month", (q) => q.eq("listerId", listerId).eq("month", month))
                .collect();

        const [viewsNow, viewsBefore, tapsNow, tapsBefore] = await Promise.all([
            viewsByMonth(thisMonth),
            viewsByMonth(lastMonth),
            tapsByMonth(thisMonth),
            tapsByMonth(lastMonth),
        ]);

        const enquiries = await ctx.db
            .query("enquiries")
            .withIndex("by_lister", (q) => q.eq("listerId", listerId))
            .collect();

        const requests = await ctx.db
            .query("requests")
            .withIndex("by_lister", (q) => q.eq("listerId", listerId).gte("createdAt", now - REPLY_WINDOW_MS))
            .collect();

        // Upcoming stays can be older requests, so read accepted bookings separately.
        const accepted = await ctx.db
            .query("requests")
            .withIndex("by_lister", (q) => q.eq("listerId", listerId))
            .filter((q) => q.eq(q.field("status"), "accepted"))
            .collect();

        const blank = () => Array.from({ length: CHART_DAYS }, () => 0);

        const result = listings.map((listing) => {
            const id = String(listing._id);

            // ---- Views
            const dailyViews = blank();
            const weekday = [0, 0, 0, 0, 0, 0, 0];
            let viewsThisMonth = 0;
            let viewsLastMonth = 0;
            for (const view of [...viewsNow, ...viewsBefore]) {
                if (String(view.propertyId) !== id) continue;
                if (view.month === thisMonth) viewsThisMonth++;
                else viewsLastMonth++;
                const day = isoToDay(view.viewedAt);
                if (day === null) continue;
                weekday[weekdayOf(day)]++;
                if (day >= chartStart && day <= today) dailyViews[day - chartStart]++;
            }

            // ---- Call taps
            const dailyCalls = blank();
            let callsThisMonth = 0;
            let callsLastMonth = 0;
            for (const tap of [...tapsNow, ...tapsBefore]) {
                if (String(tap.propertyId) !== id) continue;
                if (tap.month === thisMonth) callsThisMonth++;
                else callsLastMonth++;
                const day = kenyaDay(tap.tappedAt);
                if (day >= chartStart && day <= today) dailyCalls[day - chartStart]++;
            }

            // ---- Enquiries: people who started a chat or sent a request.
            // Each person counts once per listing per month (a request also
            // opens a chat, so it must not count twice).
            const dailyEnquiries = blank();
            const peopleThisMonth = new Set<string>();
            const peopleLastMonth = new Set<string>();
            const peopleByDay = new Map<number, Set<string>>();
            const countEnquiry = (day: number | null, personId: string) => {
                if (day === null) return;
                const month = monthOf(day);
                if (month === thisMonth) peopleThisMonth.add(personId);
                else if (month === lastMonth) peopleLastMonth.add(personId);
                if (day >= chartStart && day <= today) {
                    const set = peopleByDay.get(day) ?? new Set<string>();
                    set.add(personId);
                    peopleByDay.set(day, set);
                }
            };
            for (const chat of enquiries) {
                if (chat.propertyId === id) countEnquiry(isoToDay(chat.createdAt || chat.date), chat.seekerId);
            }
            for (const request of requests) {
                if (String(request.propertyId) === id) countEnquiry(kenyaDay(request.createdAt), request.seekerId);
            }
            for (const [day, set] of peopleByDay) dailyEnquiries[day - chartStart] = set.size;

            // ---- Requests (viewings / bookings)
            const counts = { pending: 0, suggested: 0, accepted: 0, declined: 0, expired: 0, cancelled: 0 };
            let requestsThisMonth = 0;
            let replyTotalMs = 0;
            let replyCount = 0;
            for (const request of requests) {
                if (String(request.propertyId) !== id) continue;
                const day = kenyaDay(request.createdAt);
                if (monthOf(day) === thisMonth) {
                    counts[request.status]++;
                    requestsThisMonth++;
                }
                if (request.firstResponseAt) {
                    replyTotalMs += request.firstResponseAt - request.createdAt;
                    replyCount++;
                }
            }

            // ---- BnB nights (next 30 days)
            let bnb: null | {
                nightsBooked: number;
                nightsOpen: number;
                occupancy: number;
                estEarnings: number;
                calendar: ("booked" | "requested" | "free" | "closed")[];
                calendarStart: string;
                periodEnd: string | null;
            } = null;

            if (listing.bnb) {
                const calendars = bnbCalendars(listing.bnb, today);
                const held = new Set<number>();
                for (const request of requests) {
                    if (String(request.propertyId) !== id || request.kind !== "booking") continue;
                    if (request.status !== "pending" && request.status !== "suggested") continue;
                    const from = dateToDay(request.status === "suggested" ? request.suggested?.checkIn : request.checkIn);
                    const to = dateToDay(request.status === "suggested" ? request.suggested?.checkOut : request.checkOut);
                    if (from === null || to === null) continue;
                    for (let day = from; day < to; day++) held.add(day);
                }

                // Confirmed stays per room type and night (identical rooms fill up one by one).
                const stays = new Map<string, number>();
                for (const request of accepted) {
                    if (String(request.propertyId) !== id || request.kind !== "booking") continue;
                    const from = dateToDay(request.checkIn);
                    const to = dateToDay(request.checkOut);
                    if (from === null || to === null) continue;
                    for (let day = from; day < to; day++) {
                        const key = `${request.roomTypeId ?? ""}|${day}`;
                        stays.set(key, (stays.get(key) ?? 0) + 1);
                    }
                }
                /** Rooms of this calendar taken on a night (all of them when closed). */
                const roomsBooked = (cal: Calendar, day: number) =>
                    cal.blocked.has(day) ? cal.units : Math.min(cal.units, stays.get(`${cal.roomTypeId ?? ""}|${day}`) ?? 0);

                let booked = 0;
                let open = 0;
                let earnings = 0;
                for (let day = today; day < today + BNB_WINDOW; day++) {
                    for (const cal of calendars) {
                        if (day < cal.start || day > cal.end) continue;
                        const taken = roomsBooked(cal, day);
                        booked += taken;
                        earnings += taken * cal.price;
                        if (cal.accepting) open += cal.units - taken;
                    }
                }

                const calendar: ("booked" | "requested" | "free" | "closed")[] = [];
                for (let day = today; day < today + CALENDAR_DAYS; day++) {
                    const inside = calendars.filter((cal) => day >= cal.start && day <= cal.end);
                    if (inside.length === 0) calendar.push("closed");
                    else if (inside.every((cal) => roomsBooked(cal, day) >= cal.units)) calendar.push("booked");
                    else if (held.has(day)) calendar.push("requested");
                    else if (inside.some((cal) => cal.accepting && roomsBooked(cal, day) < cal.units)) calendar.push("free");
                    else calendar.push("closed");
                }

                const ends = calendars.map((cal) => cal.end);
                bnb = {
                    nightsBooked: booked,
                    nightsOpen: open,
                    occupancy: booked + open > 0 ? Math.round((booked / (booked + open)) * 100) : 0,
                    estEarnings: Math.round(earnings),
                    calendar,
                    calendarStart: dayToDate(today),
                    periodEnd: ends.length > 0 ? dayToDate(Math.max(...ends)) : null,
                };
            }

            return {
                propertyId: id,
                viewsThisMonth,
                viewsLastMonth,
                callsThisMonth,
                callsLastMonth,
                enquiriesThisMonth: peopleThisMonth.size,
                enquiriesLastMonth: peopleLastMonth.size,
                requestsThisMonth,
                requestCounts: counts,
                replyHours: replyCount > 0 ? Math.round((replyTotalMs / replyCount / (60 * 60 * 1000)) * 10) / 10 : null,
                replyCount,
                daily: { views: dailyViews, calls: dailyCalls, enquiries: dailyEnquiries },
                weekday,
                bnb,
            };
        });

        const upcomingStays = [...accepted, ...requests.filter((r) => r.status === "pending" || r.status === "suggested")]
            .filter((r) => r.kind === "booking")
            .filter((r, index, all) => all.findIndex((other) => other._id === r._id) === index)
            .map((r) => ({
                requestId: String(r._id),
                propertyId: String(r.propertyId),
                propertyName: r.propertyName,
                roomName: r.unitTypeName ?? null,
                seekerName: r.seekerName,
                checkIn: (r.status === "suggested" ? r.suggested?.checkIn : r.checkIn) ?? "",
                checkOut: (r.status === "suggested" ? r.suggested?.checkOut : r.checkOut) ?? "",
                nights: (r.status === "suggested" ? r.suggested?.nights : r.nights) ?? 0,
                guests: r.guests ?? 1,
                status: r.status,
                bookingRef: r.bookingRef ?? null,
                checkedInAt: r.checkedInAt ?? null,
                enquiryId: r.enquiryId ? String(r.enquiryId) : null,
            }))
            .filter((stay) => (dateToDay(stay.checkOut) ?? 0) > today)
            .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
            .slice(0, 12);

        const days: string[] = [];
        for (let day = chartStart; day <= today; day++) days.push(dayToDate(day));

        return {
            today: dayToDate(today),
            thisMonth,
            lastMonth,
            days,
            listings: result,
            upcomingStays,
        };
    },
});