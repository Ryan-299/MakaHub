import { ConvexError } from 'convex/values';

// Shared bits for the viewing / booking request screens.

export type ViewingSlot = 'morning' | 'afternoon' | 'evening';

export const VIEWING_SLOTS: { value: ViewingSlot; label: string; hours: string }[] = [
    { value: 'morning', label: 'Morning', hours: '8am – 12pm' },
    { value: 'afternoon', label: 'Afternoon', hours: '12pm – 4pm' },
    { value: 'evening', label: 'Evening', hours: '4pm – 7pm' },
];

export const MAX_VIEWING_DAYS_AHEAD = 30;
export const MAX_NOTE_LENGTH = 500;

const DAY_MS = 24 * 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Today's date in Kenya as "YYYY-MM-DD". */
export const kenyaTodayString = (): string =>
    new Date(Math.floor((Date.now() + KENYA_OFFSET_MS) / DAY_MS) * DAY_MS)
        .toISOString()
        .slice(0, 10);

/** "YYYY-MM-DD" plus a number of days. */
export const addDays = (date: string, days: number): string => {
    const ms = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(ms)) return date;
    return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
};

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "2027-01-02" -> "Sat, 02/01/2027" (day/month/year). */
export const formatDateLong = (date: string | undefined | null): string => {
    if (!date) return '';
    const ms = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(ms)) return date;
    const d = new Date(ms);
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${WEEKDAYS_SHORT[d.getUTCDay()]}, ${dd}/${mm}/${d.getUTCFullYear()}`;
};

/** "morning, evening" -> "Morning or evening". */
export const slotsText = (slots: readonly string[] | undefined): string => {
    const order = VIEWING_SLOTS.map((slot) => slot.value as string);
    const words = order.filter((slot) => (slots ?? []).includes(slot));
    if (words.length === 0) return '';
    const text =
        words.length === 1
            ? words[0]
            : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
    return text.charAt(0).toUpperCase() + text.slice(1);
};

export const slotLabel = (slot: string | undefined): string => {
    const found = VIEWING_SLOTS.find((s) => s.value === slot);
    return found ? `${found.label} (${found.hours})` : slot ?? '';
};

export const ksh = (amount: number | undefined): string =>
    `KSh ${Math.round(amount ?? 0).toLocaleString('en-US')}`;

/** The message Rentike's server gave, or a friendly fallback. */
export const friendlyError = (
    error: unknown,
    fallback = 'Something went wrong. Please try again.'
): string => {
    if (error instanceof ConvexError && typeof error.data === 'string') return error.data;
    return fallback;
};