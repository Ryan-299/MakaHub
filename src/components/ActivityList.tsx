import React, { useMemo, useState } from 'react';
import { BedDouble, CheckCircle2, Home, Store } from 'lucide-react';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Doc } from '../../convex/_generated/dataModel';
import type { ListerEnquiry, PropertyListing } from '../types';
import { formatRelativeTime } from '../utils/formatTime';
import { plainText } from '../utils/richText';
import { addDays, kenyaTodayString, slotLabel } from '../utils/requestsUi';

// ---------------------------------------------------------------------------
// The Activity list: one row per chat, with what's happening in it.
//
//   Chips:   All · Bookings (BnB stays, blue) · Viewings (rentals and shops)
//   Groups:  Needs you · Upcoming · Past · Other chats
//
// Each row leads with the place (seekers) or the guest (hosts), shows a status
// label, and the next step when there is one ("Leave a review · 7 days left").
// ---------------------------------------------------------------------------

type RequestDoc = Doc<'requests'>;
type Viewer = 'seeker' | 'lister';
type Kind = 'booking' | 'viewing';
type Group = 'needs' | 'upcoming' | 'past' | 'other';
type Tone = 'amber' | 'green' | 'blue' | 'gray';
type Filter = 'all' | 'bookings' | 'viewings';

type Status = {
    group: Group;
    label: string;
    tone: Tone;
    detail?: string;
    action?: string;
};

const GROUP_ORDER: Group[] = ['needs', 'upcoming', 'past', 'other'];
const GROUP_TITLES: Record<Group, string> = {
    needs: 'Needs you',
    upcoming: 'Upcoming',
    past: 'Past',
    other: 'Other chats',
};

export const TONE_CLASSES: Record<Tone, string> = {
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    blue: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
    gray: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * HOUR_MS;
const SLOT_END_HOUR: Record<string, number> = { morning: 12, afternoon: 16, evening: 19 };

/** "08/03" this year, "08/03/2027" in another year. */
const shortDate = (date: string | undefined, today: string): string => {
    if (!date) return '';
    const [y, m, d] = date.split('-');
    if (!y || !m || !d) return date;
    return y === today.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${y}`;
};

const weekday = (date: string): string => {
    const ms = Date.parse(`${date}T00:00:00Z`);
    return Number.isNaN(ms) ? '' : WEEKDAYS[new Date(ms).getUTCDay()];
};

const daysText = (days: number) => (days === 1 ? '1 day left' : `${days} days left`);

/** Days left to review (same rule as the backend), or null if reviews aren't open. */
const reviewDaysLeft = (request: RequestDoc): number | null => {
    if (request.status !== 'accepted') return null;
    const dayStart = (date: string) => Date.parse(`${date}T00:00:00Z`) - KENYA_OFFSET_MS;
    let opensAt: number;
    let closesAt: number;
    if (request.kind === 'booking') {
        if (!request.checkedInAt || !request.checkOut) return null;
        opensAt = dayStart(request.checkOut);
        closesAt = dayStart(addDays(request.checkOut, 7));
    } else {
        if (!request.viewingDate) return null;
        const slots = request.viewingSlots ?? [];
        const slot = request.confirmedSlot ?? slots[slots.length - 1] ?? 'evening';
        opensAt = dayStart(request.viewingDate) + (SLOT_END_HOUR[slot] ?? 19) * HOUR_MS;
        closesAt = dayStart(addDays(request.viewingDate, 7));
    }
    const now = Date.now();
    if (Number.isNaN(opensAt) || now < opensAt || now >= closesAt) return null;
    return Math.max(1, Math.ceil((closesAt - now) / DAY_MS));
};

const stayLine = (request: RequestDoc, today: string): string => {
    const dates = `${shortDate(request.checkIn, today)} → ${shortDate(request.checkOut, today)}`;
    if (request.bookingRef) return `${dates} · ${request.bookingRef}`;
    const nights = request.nights ?? 0;
    return nights ? `${dates} · ${nights} ${nights === 1 ? 'night' : 'nights'}` : dates;
};

const viewingLine = (request: RequestDoc, today: string): string => {
    if (!request.viewingDate) return '';
    const slot = request.confirmedSlot ?? request.viewingSlots?.[0];
    return `${weekday(request.viewingDate)} ${shortDate(request.viewingDate, today)}${slot ? ` · ${slotLabel(slot)}` : ''}`;
};

/** What one request means for the person looking at it (also used by the chat's top bar). */
export const describe = (request: RequestDoc, viewer: Viewer, today: string): Status => {
    const isStay = request.kind === 'booking';
    const detail = isStay ? stayLine(request, today) : viewingLine(request, today);
    const reviewDays = viewer === 'seeker' ? reviewDaysLeft(request) : null;

    switch (request.status) {
        case 'pending':
            return viewer === 'lister'
                ? { group: 'needs', label: 'Waiting for you', tone: 'amber', detail }
                : { group: 'upcoming', label: 'Waiting for reply', tone: 'amber', detail };

        case 'suggested': {
            const s = request.suggested;
            const suggestedLine = s
                ? isStay
                    ? `New dates: ${shortDate(s.checkIn, today)} → ${shortDate(s.checkOut, today)}`
                    : `New date: ${s.viewingDate ? `${weekday(s.viewingDate)} ${shortDate(s.viewingDate, today)}` : ''}`
                : detail;
            return viewer === 'seeker'
                ? { group: 'needs', label: 'New dates for you', tone: 'blue', detail: suggestedLine }
                : { group: 'upcoming', label: 'Dates suggested', tone: 'blue', detail: suggestedLine };
        }

        case 'accepted': {
            if (isStay) {
                const checkIn = request.checkIn ?? '';
                const checkOut = request.checkOut ?? '';
                const checkedIn = Boolean(request.checkedInAt);
                if (viewer === 'seeker') {
                    if (reviewDays !== null && !request.reviewId) {
                        return { group: 'needs', label: 'Stay ended', tone: 'blue', detail, action: `Leave a review · ${daysText(reviewDays)}` };
                    }
                    if (today < checkIn) return { group: 'upcoming', label: 'Confirmed', tone: 'green', detail };
                    if (today < checkOut) {
                        return today === checkIn && !checkedIn
                            ? { group: 'needs', label: 'Check-in today', tone: 'green', detail }
                            : { group: 'upcoming', label: 'Staying now', tone: 'green', detail };
                    }
                    return { group: 'past', label: request.reviewId ? 'Reviewed' : 'Stay ended', tone: 'gray', detail };
                }
                // Host
                if (today < checkIn) return { group: 'upcoming', label: 'Confirmed', tone: 'green', detail };
                if (!checkedIn && today <= checkOut) {
                    return {
                        group: 'needs',
                        label: today === checkIn ? 'Arrives today' : 'Not checked in',
                        tone: 'amber',
                        detail,
                        action: 'Check them in',
                    };
                }
                if (today < checkOut) return { group: 'upcoming', label: 'Staying now', tone: 'green', detail };
                if (today === checkOut) return { group: 'upcoming', label: 'Checks out today', tone: 'blue', detail };
                return { group: 'past', label: checkedIn ? 'Stay ended' : "Didn't check in", tone: 'gray', detail };
            }

            // Viewing
            const date = request.viewingDate ?? '';
            if (reviewDays !== null && !request.reviewId) {
                return { group: 'needs', label: 'Viewed', tone: 'blue', detail, action: `Leave a review · ${daysText(reviewDays)}` };
            }
            if (today < date) return { group: 'upcoming', label: 'Confirmed', tone: 'green', detail };
            if (today === date) return { group: 'needs', label: 'Viewing today', tone: 'green', detail };
            return { group: 'past', label: request.reviewId ? 'Reviewed' : 'Viewed', tone: 'gray', detail };
        }

        case 'declined': {
            const freeFrom = request.availableFrom ? `Free from ${shortDate(request.availableFrom, today)}` : detail;
            switch (request.declineReason) {
                case 'taken':
                    return { group: 'past', label: 'Taken', tone: 'gray', detail };
                case 'available_from':
                    return { group: 'past', label: 'Not available yet', tone: 'gray', detail: freeFrom };
                case 'dates_booked':
                    return { group: 'past', label: 'Dates booked', tone: 'gray', detail: freeFrom };
                case 'seeker_declined':
                    return { group: 'past', label: viewer === 'seeker' ? 'You said no' : 'Guest said no', tone: 'gray', detail };
                default:
                    return { group: 'past', label: 'Declined', tone: 'gray', detail };
            }
        }

        case 'expired':
            return { group: 'past', label: viewer === 'seeker' ? 'No reply' : 'Expired', tone: 'gray', detail };

        default:
            return { group: 'past', label: 'Cancelled', tone: 'gray', detail };
    }
};

type Row = {
    enquiry: ListerEnquiry;
    property?: PropertyListing;
    kind: Kind;
    commercial: boolean;
    status: Status | null;
    group: Group;
    unread: boolean;
};

type ActivityListProps = {
    viewer: Viewer;
    /** Chats to show, newest first (already searched, if there's a search box). */
    enquiries: ListerEnquiry[];
    properties: PropertyListing[];
    currentUserId?: string;
    selectedId?: string | null;
    onOpen: (enquiryId: string) => void;
    onMarkAllRead?: () => void;
    canMarkAllRead?: boolean;
};

export const ActivityList: React.FC<ActivityListProps> = ({
    viewer,
    enquiries,
    properties,
    currentUserId,
    selectedId,
    onOpen,
    onMarkAllRead,
    canMarkAllRead,
}) => {
    const requests = useQuery(api.requests.listMine, { as: viewer });
    const [filter, setFilter] = useState<Filter>(() => {
        try {
            const saved = sessionStorage.getItem(`rentike-activity-filter-${viewer}`);
            return saved === 'bookings' || saved === 'viewings' ? saved : 'all';
        } catch {
            return 'all';
        }
    });
    const chooseFilter = (next: Filter) => {
        setFilter(next);
        try {
            sessionStorage.setItem(`rentike-activity-filter-${viewer}`, next);
        } catch {
            // Storage unavailable: the choice lasts until the page closes.
        }
    };

    const today = kenyaTodayString();

    const rows = useMemo<Row[]>(() => {
        // Requests by chat, newest first (that's how the backend sends them).
        const byChat = new Map<string, RequestDoc[]>();
        for (const request of requests ?? []) {
            if (!request.enquiryId) continue;
            const key = String(request.enquiryId);
            const list = byChat.get(key);
            if (list) list.push(request);
            else byChat.set(key, [request]);
        }

        return enquiries.map((enquiry) => {
            const property = properties.find((p) => p.id === enquiry.propertyId);
            const chatRequests = byChat.get(enquiry.id) ?? [];
            const latestKind: Kind | undefined = chatRequests[0]?.kind;
            const kind: Kind = property
                ? property.type === 'BnB' || property.bnb
                    ? 'booking'
                    : 'viewing'
                : latestKind ?? 'viewing';
            const commercial = property?.type === 'Commercial / Shop';

            // The request that matters most: needs you first, then upcoming, then past.
            let status: Status | null = null;
            for (const request of chatRequests) {
                const candidate = describe(request, viewer, today);
                if (!status || GROUP_ORDER.indexOf(candidate.group) < GROUP_ORDER.indexOf(status.group)) {
                    status = candidate;
                }
            }

            const unread = viewer === 'seeker' ? !enquiry.readBySeeker : !enquiry.readByLister;
            let group: Group = status ? status.group : 'other';
            if (unread) group = 'needs';

            return { enquiry, property, kind, commercial, status, group, unread };
        });
    }, [requests, enquiries, properties, viewer, today]);

    const visible = rows.filter((row) =>
        filter === 'all' ? true : filter === 'bookings' ? row.kind === 'booking' : row.kind === 'viewing'
    );
    const needsIn = (kind: Kind) => rows.some((row) => row.kind === kind && row.group === 'needs');

    const chip = (value: Filter, label: string, activeClass: string, dot: boolean) => {
        const on = filter === value;
        return (
            <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => chooseFilter(value)}
                className={`relative px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${on
                    ? activeClass
                    : 'bg-white dark:bg-[#151515] border-[#E7DED2] dark:border-[#2E2A26] text-neutral-600 dark:text-neutral-400'
                    }`}
            >
                {label}
                {dot && !on && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-red-600" aria-label="needs you" />
                )}
            </button>
        );
    };

    return (
        <div className="space-y-1">
            {/* Chips */}
            <div className="flex items-center justify-between gap-2 px-1 pb-1">
                <div className="flex items-center gap-1.5" role="group" aria-label="Show">
                    {chip('all', 'All', 'bg-neutral-900 border-neutral-900 text-white dark:bg-[#F2EDE6] dark:border-[#F2EDE6] dark:text-black', false)}
                    {chip('bookings', 'Bookings', 'bg-[#2563EB] border-[#2563EB] text-white', needsIn('booking'))}
                    {chip('viewings', 'Viewings', 'bg-[#F8EEDF] border-[#E2C9A8] text-[#7A4F24] dark:bg-[#24201C] dark:border-[#4A3A28] dark:text-[#E2BE95]', needsIn('viewing'))}
                </div>
                {onMarkAllRead && (
                    <button
                        type="button"
                        onClick={onMarkAllRead}
                        disabled={!canMarkAllRead}
                        className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-[#A77745] dark:text-[#CCA177] hover:underline disabled:opacity-40 disabled:cursor-default disabled:no-underline"
                    >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark all read
                    </button>
                )}
            </div>

            {visible.length === 0 && (
                <p className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    {filter === 'bookings'
                        ? 'No BnB bookings here yet.'
                        : filter === 'viewings'
                            ? 'No viewings here yet.'
                            : 'Nothing here yet.'}
                </p>
            )}

            {GROUP_ORDER.map((group) => {
                const inGroup = visible.filter((row) => row.group === group);
                if (inGroup.length === 0) return null;
                return (
                    <section key={group} aria-label={GROUP_TITLES[group]}>
                        <h3 className="px-1 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400 dark:text-[#7D7D7D]">
                            {GROUP_TITLES[group]}
                        </h3>
                        {inGroup.map((row) => (
                            <ActivityRow
                                key={row.enquiry.id}
                                row={row}
                                viewer={viewer}
                                currentUserId={currentUserId}
                                selected={row.enquiry.id === selectedId}
                                onOpen={onOpen}
                            />
                        ))}
                    </section>
                );
            })}
        </div>
    );
};

const KindBadge: React.FC<{ kind: Kind; commercial: boolean }> = ({ kind, commercial }) => {
    const Icon = kind === 'booking' ? BedDouble : commercial ? Store : Home;
    const color = kind === 'booking' ? 'bg-[#2563EB]' : commercial ? 'bg-[#2E6B34]' : 'bg-[#B9844F]';
    return (
        <span
            className={`absolute -right-1 -bottom-1 w-[18px] h-[18px] rounded-full ${color} text-white flex items-center justify-center border-2 border-[#FBF8F3] dark:border-black`}
            aria-hidden="true"
        >
            <Icon className="w-2.5 h-2.5" strokeWidth={2.4} />
        </span>
    );
};

const ActivityRow: React.FC<{
    row: Row;
    viewer: Viewer;
    currentUserId?: string;
    selected: boolean;
    onOpen: (enquiryId: string) => void;
}> = ({ row, viewer, currentUserId, selected, onOpen }) => {
    const { enquiry, property, status, unread, kind, commercial } = row;
    const messages = enquiry.messages ?? [];
    const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
    const mine = lastMsg
        ? lastMsg.senderId
            ? lastMsg.senderId === currentUserId
            : lastMsg.senderRole === viewer
        : false;
    const preview = lastMsg ? `${mine ? 'You: ' : ''}${plainText(lastMsg.message)}` : plainText(enquiry.message);
    const time = lastMsg?.createdAt || enquiry.createdAt || enquiry.date;

    // Seekers see the other side's picture (the lister), hosts see the guest's.
    const listerMessage = [...messages].reverse().find((msg) => msg.senderRole === 'lister');
    const avatar =
        viewer === 'seeker' ? property?.lister?.avatar || listerMessage?.senderAvatar : enquiry.seekerAvatar;
    const initial = (viewer === 'seeker' ? property?.lister?.name || enquiry.propertyName : enquiry.seekerName).charAt(0);

    return (
        <button
            type="button"
            id={viewer === 'seeker' ? `enquiry-card-${enquiry.id}` : `lister-enquiry-card-${enquiry.id}`}
            onClick={() => onOpen(enquiry.id)}
            className={`w-full flex items-start gap-3 px-2 py-3 text-left border-b border-neutral-200/70 dark:border-[#292929] transition-colors cursor-pointer ${selected
                ? 'bg-[#F5EFE7] dark:bg-[#1B1B1B]'
                : unread
                    ? 'bg-[#F8F1E8] dark:bg-[#252019] hover:bg-[#F3E8D9] dark:hover:bg-[#30271E]'
                    : 'hover:bg-[#F8F5EF] dark:hover:bg-[#181818]'
                } ${status?.group === 'past' && !unread ? 'opacity-80' : ''}`}
        >
            <div className="relative shrink-0">
                {avatar ? (
                    <img src={avatar} alt="" className="w-11 h-11 rounded-full object-cover" />
                ) : (
                    <div className="w-11 h-11 rounded-full bg-[#F5EBDD] dark:bg-[#24201B] text-[#8A5A2B] dark:text-[#C49A6C] flex items-center justify-center font-bold">
                        {initial}
                    </div>
                )}
                <KindBadge kind={kind} commercial={commercial} />
            </div>

            <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm">
                        {viewer === 'seeker' ? (
                            <>
                                <span className={unread ? 'font-bold text-neutral-950 dark:text-white' : 'font-semibold text-neutral-800 dark:text-neutral-200'}>
                                    {enquiry.propertyName}
                                </span>
                                {property && kind === 'viewing' && !commercial && (
                                    <span className="font-normal text-neutral-500 dark:text-neutral-400"> · {property.type}</span>
                                )}
                            </>
                        ) : (
                            <>
                                <span className={unread ? 'font-bold text-neutral-950 dark:text-white' : 'font-semibold text-neutral-800 dark:text-neutral-200'}>
                                    {enquiry.seekerName}
                                </span>
                                <span className="font-normal text-neutral-500 dark:text-neutral-400"> · {enquiry.propertyName}</span>
                            </>
                        )}
                        {unread && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-[#C49A6C] align-middle" aria-label="Unread" />}
                    </p>
                    {status && (
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${TONE_CLASSES[status.tone]}`}>
                            {status.label}
                        </span>
                    )}
                </div>

                <p className="mt-0.5 truncate text-xs text-neutral-500 dark:text-neutral-400">
                    {commercial && (
                        <span className="mr-1.5 align-middle inline-block rounded px-1.5 text-[9.5px] font-semibold bg-[#E6F2E3] text-[#2E6B34] dark:bg-[#16301B] dark:text-[#9BD4A3]">
                            Commercial
                        </span>
                    )}
                    {status?.detail || preview}
                </p>

                <div className="mt-0.5 flex items-center justify-between gap-2">
                    {status?.action ? (
                        <p className={`truncate text-[11px] font-semibold ${kind === 'booking' ? 'text-[#2563EB] dark:text-[#7DA2F7]' : 'text-[#9A6A35] dark:text-[#CCA177]'}`}>
                            {status.action}
                        </p>
                    ) : (
                        <p className={`truncate text-[11px] ${unread ? 'font-semibold text-neutral-900 dark:text-white' : 'text-neutral-500 dark:text-neutral-400'}`}>
                            {status?.detail ? preview : ''}
                        </p>
                    )}
                    <span className="shrink-0 text-[10px] text-neutral-400 dark:text-neutral-500">{formatRelativeTime(time)}</span>
                </div>
            </div>
        </button>
    );
};