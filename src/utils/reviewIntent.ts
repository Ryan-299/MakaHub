// ---------------------------------------------------------------------------
// "Leave a review" in the chat: opens the listing with the review form ready.
// The wish is kept for this tab only, and used once.
// ---------------------------------------------------------------------------

const KEY = 'rentike-review-intent';

export const saveReviewIntent = (propertyId: string) => {
    try {
        sessionStorage.setItem(KEY, propertyId);
    } catch {
        // Storage unavailable: the guest taps "Write a review" on the listing.
    }
};

/** True (once) if the review form should open for this listing. */
export const takeReviewIntent = (propertyId: string): boolean => {
    try {
        const saved = sessionStorage.getItem(KEY);
        if (saved !== propertyId) return false;
        sessionStorage.removeItem(KEY);
        return true;
    } catch {
        return false;
    }
};