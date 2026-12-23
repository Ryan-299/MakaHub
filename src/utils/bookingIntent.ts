// ---------------------------------------------------------------------------
// "Choose new dates": when a host says the dates are booked, the guest's
// button opens the BnB's calendar on the same room and the right month.
// The wish is kept for this tab only, and used once.
// ---------------------------------------------------------------------------

const KEY = 'rentike-booking-intent';

export type BookingIntent = {
    propertyId: string;
    roomTypeId?: string;
    /** "YYYY-MM-DD": the month the calendar opens on. */
    from?: string;
};

export const saveBookingIntent = (intent: BookingIntent) => {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(intent));
    } catch {
        // Storage unavailable: the calendar just opens on its first month.
    }
};

/** The saved wish for this BnB, if any (not cleared). */
export const readBookingIntent = (propertyId: string): BookingIntent | null => {
    try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        const intent = JSON.parse(raw) as BookingIntent;
        return intent && intent.propertyId === propertyId ? intent : null;
    } catch {
        return null;
    }
};

export const clearBookingIntent = () => {
    try {
        sessionStorage.removeItem(KEY);
    } catch {
        // Nothing to clear.
    }
};