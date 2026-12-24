import React, { useMemo, useState } from 'react';
import { BedDouble, ChevronDown, ChevronUp, Home } from 'lucide-react';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { RequestCards } from './RequestCard';
import { TONE_CLASSES, describe } from './ActivityList';
import { kenyaTodayString } from '../utils/requestsUi';

// ---------------------------------------------------------------------------
// The top of a chat: the listing card and the viewing / booking cards,
// folded into one slim bar so the messages get the screen.
//
//   Folded:  [photo]  18/01 → 22/01 · RNT-DC5QJ          (v)
//                     [Confirmed] · 2 earlier
//   Open:    the listing card, the request cards, and "Hide".
//
// It opens by itself when something needs the person (the same rules as the
// Activity list: answer a request, new dates, check-in, leave a review), and
// for a new chat with no requests yet, so the safety note is seen.
// A fold or open is remembered on this device until the latest request changes.
// ---------------------------------------------------------------------------

type Viewer = 'seeker' | 'lister';

type ChatTopPanelProps = {
    enquiryId: string;
    viewer: Viewer;
    /** The listing card, shown when open. */
    listing: React.ReactNode;
    /** The listing photo, name and price, for the folded bar. */
    thumbUrl?: string;
    title: string;
    subtitle?: string;
    onUpdateVacancies?: () => void;
    onChooseDates?: (choice: { propertyId: string; roomTypeId?: string; from?: string }) => void;
};

type Choice = { sig: string; open: boolean };

const storageKey = (viewer: Viewer, enquiryId: string) => `rentike-chat-top:${viewer}:${enquiryId}`;

const readChoice = (key: string): Choice | null => {
    try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        const value = JSON.parse(raw) as Partial<Choice>;
        return typeof value.sig === 'string' && typeof value.open === 'boolean' ? { sig: value.sig, open: value.open } : null;
    } catch {
        return null;
    }
};

const writeChoice = (key: string, choice: Choice) => {
    try {
        window.localStorage.setItem(key, JSON.stringify(choice));
    } catch {
        // Private mode or storage full: the choice lasts until the chat closes.
    }
};

/**
 * The Activity line made short for the bar: no years ("18/01 → 22/01") and
 * no slot hours ("Wed 30/12 · Afternoon"). The open card shows them in full.
 */
const shortLine = (detail: string) =>
    detail.replace(/(\d{2}\/\d{2})\/\d{4}/g, '$1').replace(/\s*\([^)]*\)/g, '');

const ANIMATION_CSS = `
@keyframes rkTopIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
.rk-top-in { animation: rkTopIn 220ms cubic-bezier(.2,.8,.2,1) both; }
@media (prefers-reduced-motion: reduce) { .rk-top-in { animation: none; } }
`;

export const ChatTopPanel: React.FC<ChatTopPanelProps> = ({
    enquiryId,
    viewer,
    listing,
    thumbUrl,
    title,
    subtitle,
    onUpdateVacancies,
    onChooseDates,
}) => {
    const requests = useQuery(api.requests.forEnquiry, { enquiryId: enquiryId as Id<'enquiries'> });
    const key = storageKey(viewer, enquiryId);
    const saved = useMemo(() => readChoice(key), [key]);
    const [choice, setChoice] = useState<(Choice & { key: string }) | null>(null);

    const loading = requests === undefined;
    const latest = requests && requests.length > 0 ? requests[0] : null;
    const olderCount = requests ? Math.max(0, requests.length - 1) : 0;
    const status = latest ? describe(latest, viewer, kenyaTodayString()) : null;

    // What the bar is about. When it changes (a new request, a new status),
    // the panel decides again whether to open.
    const sig = loading ? 'loading' : latest && status ? `${latest._id}:${latest.status}:${status.group}` : 'none';
    const openByItself = !loading && (!latest || status?.group === 'needs');
    const current = choice && choice.key === key ? choice : saved;
    const open = current && current.sig === sig ? current.open : openByItself;

    const setOpen = (next: boolean) => {
        setChoice({ key, sig, open: next });
        if (!loading) writeChoice(key, { sig, open: next });
    };

    // Nothing to show: no listing card and no requests.
    if (!loading && !latest && !listing) return null;

    const style = <style>{ANIMATION_CSS}</style>;

    if (!open) {
        const isViewing = latest?.kind === 'viewing';
        const detail = status?.detail ? shortLine(status.detail) : '';
        const line = status ? (isViewing ? `Viewing${detail ? ` · ${detail}` : ''}` : detail || title) : title;
        // "Leave a review", "Check them in"… (the days left show on the open card).
        const action = status?.action ? status.action.split(' · ')[0] : '';
        const extra = status ? action || (olderCount > 0 ? `${olderCount} earlier` : '') : subtitle ?? '';
        const actionColor = isViewing ? 'text-[var(--rentike-bronze)]' : 'text-[#2563EB] dark:text-[#7EA6F8]';

        return (
            <>
                {style}
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    aria-expanded={false}
                    className="rk-top-in w-full flex items-center gap-3 rounded-2xl border border-[#E7DED2] dark:border-[#33302C] bg-white dark:bg-[#1B1B1B] px-3 py-2 text-left shadow-sm cursor-pointer"
                >
                    {thumbUrl ? (
                        <img src={thumbUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                    ) : (
                        <span className="w-9 h-9 rounded-lg bg-[#F4ECE0] dark:bg-[#2A2118] text-[#8A5A2B] dark:text-[#C49A6C] flex items-center justify-center shrink-0">
                            {latest?.kind === 'booking' ? <BedDouble className="w-4 h-4" /> : <Home className="w-4 h-4" />}
                        </span>
                    )}
                    <span className="min-w-0 flex-1">
                        <span className="block text-xs font-bold text-neutral-950 dark:text-[#F5F5F5] truncate">{line}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 min-w-0 text-[11px] text-neutral-500 dark:text-neutral-400">
                            {status && (
                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${TONE_CLASSES[status.tone]}`}>
                                    {status.label}
                                </span>
                            )}
                            {extra && (
                                <span className={`truncate ${action ? `font-semibold ${actionColor}` : ''}`}>
                                    {status ? `· ${extra}` : extra}
                                </span>
                            )}
                        </span>
                    </span>
                    <span className="sr-only">Show listing and requests</span>
                    <span className="shrink-0 w-8 h-8 rounded-full bg-[#F4ECE0] dark:bg-[#2A2118] text-[#8A5A2B] dark:text-[#C49A6C] flex items-center justify-center">
                        <ChevronDown className="w-4 h-4" />
                    </span>
                </button>
            </>
        );
    }

    const hide = (
        <button
            type="button"
            onClick={() => setOpen(false)}
            aria-expanded
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#F4ECE0] dark:bg-[#2A2118] px-3 py-1 text-[11px] font-semibold text-[#8A5A2B] dark:text-[#C49A6C] cursor-pointer"
        >
            Hide
            <ChevronUp className="w-3.5 h-3.5" />
        </button>
    );

    return (
        <div className="rk-top-in space-y-3">
            {style}
            {listing}
            {latest ? (
                <RequestCards
                    enquiryId={enquiryId}
                    viewer={viewer}
                    onUpdateVacancies={onUpdateVacancies}
                    onChooseDates={onChooseDates}
                    footer={hide}
                />
            ) : (
                <div className="flex justify-end">{hide}</div>
            )}
        </div>
    );
};