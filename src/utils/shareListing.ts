// Share a listing as one readable link, e.g.
//   rentike.co.ke/p/ebenezzer-peggy-apartments-riva-k57ab9xz
// The words are only for people reading the link; the last 8 characters
// (the end of the listing's id) are what Rentike uses to find the listing.

import type { PropertyListing } from '../types';

const SHARE_CODE_LENGTH = 8;

// KSh 400,000 stays as it is; KSh 1,500,000 becomes KSh 1.5M.
export const formatKes = (amount: number): string => {
    if (!Number.isFinite(amount)) return 'KSh 0';

    if (Math.abs(amount) >= 1_000_000) {
        const millions = (amount / 1_000_000).toFixed(2).replace(/\.?0+$/, '');
        return `KSh ${millions}M`;
    }

    return `KSh ${amount.toLocaleString()}`;
};

const slugify = (value?: string): string =>
    (value || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

export const listingShareCode = (id: string): string =>
    id.slice(-SHARE_CODE_LENGTH).toLowerCase();

export const listingSharePath = (property: PropertyListing): string => {
    const words = [slugify(property.name), slugify(property.location?.estate)]
        .filter(Boolean)
        .join('-')
        .slice(0, 60)
        .replace(/-+$/, '');

    return `/p/${words ? `${words}-` : ''}${listingShareCode(property.id)}`;
};

export const listingShareUrl = (property: PropertyListing): string =>
    `${window.location.origin}${listingSharePath(property)}`;

// "/p/ebenezzer-peggy-riva-k57ab9xz" -> "k57ab9xz"; anything else -> null.
export const parseSharedListingPath = (pathname: string): string | null => {
    const match = pathname.match(/^\/p\/(?:[a-z0-9-]*-)?([a-z0-9]{8})\/?$/i);
    return match ? match[1].toLowerCase() : null;
};

export const findSharedListing = <T extends { id: string }>(
    listings: T[],
    code: string
): T | null => listings.find((listing) => listingShareCode(listing.id) === code) ?? null;

const shareHeadline = (property: PropertyListing): string => {
    const area = [property.location?.estate, property.location?.county]
        .filter(Boolean)
        .join(', ');
    const where = area ? ` in ${area}` : '';

    if (property.type === 'BnB') {
        const price = property.bnb?.pricePerNight ?? 0;
        return price > 0
            ? `🛏️ BnB${where}, ${formatKes(price)} a night`
            : `🛏️ BnB${where}`;
    }

    // Older data can say 'Mixed Units', which isn't in the PropertyType list.
    if ((property.type as string) === 'Mixed Units') {
        return `🏠 ${property.name}${where}, units available`;
    }

    return property.monthlyRent > 0
        ? `🏠 ${property.type}${where}, ${formatKes(property.monthlyRent)}/mo`
        : `🏠 ${property.type}${where}`;
};

// Small message at the bottom of the screen ("Link copied").
const showShareToast = (message: string) => {
    try {
        const toast = document.createElement('div');
        toast.textContent = message;
        toast.setAttribute('role', 'status');
        toast.style.cssText = [
            'position:fixed',
            'left:50%',
            'bottom:calc(6rem + env(safe-area-inset-bottom))',
            'transform:translateX(-50%)',
            'z-index:100000',
            'padding:10px 16px',
            'border-radius:999px',
            'background:#242424',
            'color:#ffffff',
            'font:600 13px/1.2 Manrope, system-ui, sans-serif',
            'box-shadow:0 8px 24px rgba(0,0,0,0.25)',
            'pointer-events:none',
        ].join(';');
        document.body.appendChild(toast);
        window.setTimeout(() => toast.remove(), 2200);
    } catch {
        // No toast if the page can't show one.
    }
};

export type ShareResult = 'opened';

// What the share panel (ShareSheet) shows.
export interface ShareSheetData {
    title: string;
    text: string;
    url: string;
    image?: string;
    priceLine?: string;
    area?: string;
}

export const SHARE_SHEET_EVENT = 'rentike:share-sheet';

const priceLine = (property: PropertyListing): string | undefined => {
    if (property.type === 'BnB') {
        const price = property.bnb?.pricePerNight ?? 0;
        return price > 0 ? `${formatKes(price)} / night` : undefined;
    }
    return property.monthlyRent > 0 ? `${formatKes(property.monthlyRent)} / mo` : undefined;
};

// Opens Rentike's share panel (WhatsApp, Facebook, X, Telegram, email,
// copy link ...). The panel itself lives in components/ShareSheet.tsx.
export const shareListing = async (property: PropertyListing): Promise<ShareResult> => {
    const listing = property as PropertyListing & { coverPhoto?: string; images?: string[] };

    const data: ShareSheetData = {
        title: property.name,
        text: `${shareHeadline(property)}\nPhotos, location and details on Rentike 254:`,
        url: listingShareUrl(property),
        image: listing.coverPhoto || listing.images?.[0],
        priceLine: priceLine(property),
        area: [property.location?.estate, property.location?.county].filter(Boolean).join(', '),
    };

    window.dispatchEvent(new CustomEvent<ShareSheetData>(SHARE_SHEET_EVENT, { detail: data }));
    return 'opened';
};

// Copies text and shows "Link copied". Falls back to a copy box.
export const copyShareText = async (value: string, toast = 'Link copied'): Promise<boolean> => {
    try {
        await navigator.clipboard.writeText(value);
        showShareToast(toast);
        return true;
    } catch {
        window.prompt('Copy this link:', value);
        return false;
    }
};

// Phones and tablets also get a "More" button for the phone's own share menu.
export const isPhoneOrTablet = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    const agent = navigator.userAgent || '';
    const iPadAsMac = /Macintosh/i.test(agent) && navigator.maxTouchPoints > 1;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(agent) || iPadAsMac;
};