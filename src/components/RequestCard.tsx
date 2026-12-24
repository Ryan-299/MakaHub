import React, { useMemo, useState } from 'react';
import { BellRing, CalendarDays, Check, Clock, Download, Home, Star, X } from 'lucide-react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Doc, Id } from '../../convex/_generated/dataModel';
import { DatePicker } from './DatePicker';
import { BookingDetailsSheet } from './BookingDetailsSheet';
import { useApp } from '../context/AppContext';
import { saveReviewIntent } from '../utils/reviewIntent';
import {
    VIEWING_SLOTS,
    MAX_VIEWING_DAYS_AHEAD,
    MAX_NOTE_LENGTH,
    kenyaTodayString,
    addDays,
    formatDateLong,
    slotsText,
    slotLabel,
    ksh,
    friendlyError,
    type ViewingSlot,
} from '../utils/requestsUi';

// ---------------------------------------------------------------------------
// Viewing / booking request cards shown at the top of a chat.
// The buttons depend on who is looking (seeker or lister) and the status.
// Everything updates live, so nobody needs to refresh.
// ---------------------------------------------------------------------------

type RequestDoc = Doc<'requests'>;
type Viewer = 'seeker' | 'lister';

type RequestCardsProps = {
    enquiryId: string;
    viewer: Viewer;
    /** Lister: after "Already taken", where to update the vacancy count. */
    onUpdateVacancies?: () => void;
    /** Guest: "Choose new dates" after the host said the dates are booked. */
    onChooseDates?: (choice: { propertyId: string; roomTypeId?: string; from?: string }) => void;
    /** Shown at the right of the "earlier requests" line (the chat's Hide button). */
    footer?: React.ReactNode;
};

export const RequestCards: React.FC<RequestCardsProps> = ({ enquiryId, viewer, onUpdateVacancies, onChooseDates, footer }) => {
    const requests = useQuery(api.requests.forEnquiry, {
        enquiryId: enquiryId as Id<'enquiries'>,
    });
    const [showOlder, setShowOlder] = useState(false);

    if (!requests || requests.length === 0) return null;
    const [latest, ...older] = requests;

    return (
        <div className="space-y-2">
            <RequestCard request={latest} viewer={viewer} onUpdateVacancies={onUpdateVacancies} onChooseDates={onChooseDates} />
            {(older.length > 0 || footer) && (
                <div className="flex items-center justify-between gap-2">
                    {older.length > 0 ? (
                        <button
                            type="button"
                            onClick={() => setShowOlder((open) => !open)}
                            className="text-[11px] font-semibold text-[var(--rentike-bronze)] hover:underline cursor-pointer"
                        >
                            {showOlder ? 'Hide earlier requests' : `Show ${older.length} earlier ${older.length === 1 ? 'request' : 'requests'}`}
                        </button>
                    ) : (
                        <span />
                    )}
                    {footer}
                </div>
            )}
            {showOlder &&
                older.map((request) => (
                    <RequestCard key={request._id} request={request} viewer={viewer} onUpdateVacancies={onUpdateVacancies} onChooseDates={onChooseDates} />
                ))}
        </div>
    );
};

// ---- One card --------------------------------------------------------------

type Mode = 'idle' | 'accept' | 'decline' | 'suggest' | 'respond';

const pill = (request: RequestDoc, viewer: Viewer): { text: string; className: string } => {
    switch (request.status) {
        case 'pending':
            return {
                text: viewer === 'lister' ? 'Waiting for you' : 'Waiting for reply',
                className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
            };
        case 'suggested':
            return {
                text: viewer === 'seeker' ? 'New dates for you' : 'Dates suggested',
                className: 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
            };
        case 'accepted':
            if (request.kind === 'booking' && request.checkOut && request.checkOut <= kenyaTodayString()) {
                return {
                    text: 'Stay ended',
                    className: 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
                };
            }
            return {
                text: 'Confirmed',
                className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
            };
        case 'declined':
            return request.declineReason === 'available_from'
                ? { text: 'Not available yet', className: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300' }
                : { text: 'Declined', className: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300' };
        case 'expired':
            return { text: 'Expired', className: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300' };
        default:
            return { text: 'Cancelled', className: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300' };
    }
};

// ---- Reviews: 7 days after check-out (stays) or after the viewing -----------

const HOUR_MS = 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * HOUR_MS;
const SLOT_END_HOUR: Record<ViewingSlot, number> = { morning: 12, afternoon: 16, evening: 19 };

/** Midnight in Kenya at the start of this "YYYY-MM-DD" day. */
const kenyaDayStart = (date: string): number => Date.parse(`${date}T00:00:00Z`) - KENYA_OFFSET_MS;

/** Days left to review this stay or viewing, or null if reviews aren't open. */
const reviewDaysLeft = (request: RequestDoc): number | null => {
    if (request.status !== 'accepted') return null;
    let opensAt: number;
    let closesAt: number;
    if (request.kind === 'booking') {
        // Only guests the host checked in can review.
        if (!request.checkedInAt || !request.checkOut) return null;
        opensAt = kenyaDayStart(request.checkOut);
        closesAt = kenyaDayStart(addDays(request.checkOut, 7));
    } else {
        if (!request.viewingDate) return null;
        const slots = request.viewingSlots ?? [];
        const slot = request.confirmedSlot ?? slots[slots.length - 1] ?? 'evening';
        opensAt = kenyaDayStart(request.viewingDate) + SLOT_END_HOUR[slot] * HOUR_MS;
        closesAt = kenyaDayStart(addDays(request.viewingDate, 7));
    }
    const now = Date.now();
    if (Number.isNaN(opensAt) || now < opensAt || now >= closesAt) return null;
    return Math.max(1, Math.ceil((closesAt - now) / (24 * HOUR_MS)));
};

const hoursLeft = (expiresAt: number): number =>
    Math.max(0, Math.ceil((expiresAt - Date.now()) / (60 * 60 * 1000)));

const Detail: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div className="rounded-xl bg-[#F4ECE0] dark:bg-[#24201C] px-3 py-2 min-w-0">
        <p className="text-[10px] text-neutral-500 dark:text-neutral-400">{label}</p>
        <p className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-[#F5F5F5] truncate">{value}</p>
    </div>
);

const SlotChips: React.FC<{
    options: readonly string[];
    selected: string[];
    multiple: boolean;
    onChange: (next: ViewingSlot[]) => void;
}> = ({ options, selected, multiple, onChange }) => (
    <div className="flex flex-wrap gap-2">
        {VIEWING_SLOTS.filter((slot) => options.includes(slot.value)).map((slot) => {
            const on = selected.includes(slot.value);
            return (
                <button
                    key={slot.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                        if (!multiple) return onChange([slot.value]);
                        onChange(
                            (on ? selected.filter((s) => s !== slot.value) : [...selected, slot.value]) as ViewingSlot[]
                        );
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${on
                        ? 'bg-[var(--rentike-bronze)] text-white border-transparent'
                        : 'bg-white dark:bg-[#1B1B1B] text-neutral-800 dark:text-neutral-200 border-[#E2D3C2] dark:border-neutral-700'
                        }`}
                >
                    {slot.label} <span className="font-normal opacity-80">{slot.hours}</span>
                </button>
            );
        })}
    </div>
);

const primaryButton =
    'h-11 px-4 rounded-xl text-sm font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';

const RequestCard: React.FC<{
    request: RequestDoc;
    viewer: Viewer;
    onUpdateVacancies?: () => void;
    onChooseDates?: RequestCardsProps['onChooseDates'];
}> = ({ request, viewer, onUpdateVacancies, onChooseDates }) => {
    const accept = useMutation(api.requests.accept);
    const decline = useMutation(api.requests.decline);
    const suggestDates = useMutation(api.requests.suggestDates);
    const respond = useMutation(api.requests.respondToSuggestion);
    const cancel = useMutation(api.requests.cancel);
    const setNotify = useMutation(api.requests.setNotifyWhenAvailable);
    const { setSelectedPropertyId, setCurrentView } = useApp();

    const [mode, setMode] = useState<Mode>('idle');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [askVacancies, setAskVacancies] = useState(false);
    const [showDetails, setShowDetails] = useState(false);
    const [confirmCancel, setConfirmCancel] = useState(false);

    // Form fields
    const [pickedSlots, setPickedSlots] = useState<ViewingSlot[]>([]);
    const [reason, setReason] = useState<'taken' | 'available_from' | 'dates_booked' | 'other' | null>(null);
    const [availableFrom, setAvailableFrom] = useState('');
    const [note, setNote] = useState('');
    const [newDate, setNewDate] = useState('');
    const [newSlots, setNewSlots] = useState<ViewingSlot[]>([]);
    const [newCheckIn, setNewCheckIn] = useState('');
    const [newCheckOut, setNewCheckOut] = useState('');

    const isViewing = request.kind === 'viewing';
    const today = kenyaTodayString();

    // BnB: the room's calendar, so the host only offers free nights.
    const needsCalendar = !isViewing && viewer === 'lister' && (mode === 'suggest' || mode === 'decline');
    const calendar = useQuery(api.requests.bookingCalendar, needsCalendar ? { requestId: request._id } : 'skip');
    const unavailable = useMemo(() => new Set(calendar?.unavailable ?? []), [calendar]);
    const firstNight = calendar?.firstNight && calendar.firstNight > today ? calendar.firstNight : today;
    // Check-out: at least the minimum stay, and before the next night that isn't free.
    const checkOutRange = (() => {
        if (!newCheckIn) return { min: addDays(today, 1), max: undefined as string | undefined };
        const min = addDays(newCheckIn, Math.max(1, calendar?.minNights ?? 1));
        let max = calendar?.lastNight ? addDays(calendar.lastNight, 1) : addDays(newCheckIn, 365);
        if (calendar?.maxNights) {
            const byMax = addDays(newCheckIn, calendar.maxNights);
            if (byMax < max) max = byMax;
        }
        for (const night of calendar?.unavailable ?? []) {
            if (night > newCheckIn) {
                if (night < max) max = night;
                break;
            }
        }
        return { min, max };
    })();
    const status = pill(request, viewer);

    // Guest: "Leave a review" for 7 days after the stay or viewing.
    const reviewDays = viewer === 'seeker' ? reviewDaysLeft(request) : null;
    const reviewDue = reviewDays !== null && !request.reviewId;
    const openReview = () => {
        const propertyId = String(request.propertyId);
        saveReviewIntent(propertyId);
        setSelectedPropertyId(propertyId);
        setCurrentView('property-detail');
    };
    const offeredSlots = (request.viewingSlots ?? []) as ViewingSlot[];
    const suggestedSlots = (request.suggested?.viewingSlots ?? []) as ViewingSlot[];

    const reset = () => {
        setMode('idle');
        setError(null);
        setPickedSlots([]);
        setReason(null);
        setAvailableFrom('');
        setNote('');
        setNewDate('');
        setNewSlots([]);
        setNewCheckIn('');
        setNewCheckOut('');
    };

    const run = async (action: () => Promise<unknown>) => {
        setBusy(true);
        setError(null);
        try {
            await action();
            reset();
        } catch (err) {
            setError(friendlyError(err));
        } finally {
            setBusy(false);
        }
    };

    // ---- Actions -------------------------------------------------------------

    const handleAccept = () => {
        if (isViewing && offeredSlots.length > 1 && mode !== 'accept') {
            setMode('accept');
            return;
        }
        const slot = isViewing ? (pickedSlots[0] ?? (offeredSlots.length === 1 ? offeredSlots[0] : undefined)) : undefined;
        void run(() => accept({ requestId: request._id, ...(slot ? { slot } : {}) }));
    };

    const handleDecline = () => {
        if (!reason) return;
        void (async () => {
            setBusy(true);
            setError(null);
            try {
                const result = await decline({
                    requestId: request._id,
                    reason,
                    ...(reason === 'available_from' || (reason === 'dates_booked' && availableFrom) ? { availableFrom } : {}),
                    ...(note.trim() ? { note: note.trim() } : {}),
                });
                reset();
                if (result.askToMarkFilled && onUpdateVacancies) setAskVacancies(true);
            } catch (err) {
                setError(friendlyError(err));
            } finally {
                setBusy(false);
            }
        })();
    };

    const handleSuggest = () => {
        void run(() =>
            suggestDates({
                requestId: request._id,
                ...(isViewing
                    ? { viewingDate: newDate, viewingSlots: newSlots }
                    : { checkIn: newCheckIn, checkOut: newCheckOut }),
            })
        );
    };

    const handleRespond = (yes: boolean) => {
        if (yes && isViewing && suggestedSlots.length > 1 && mode !== 'respond') {
            setMode('respond');
            return;
        }
        const slot = isViewing ? (pickedSlots[0] ?? (suggestedSlots.length === 1 ? suggestedSlots[0] : undefined)) : undefined;
        void run(() => respond({ requestId: request._id, accept: yes, ...(yes && slot ? { slot } : {}) }));
    };

    // ---- What the card says --------------------------------------------------

    const details = isViewing ? (
        <div className="grid grid-cols-2 gap-2">
            <Detail label="Viewing date" value={formatDateLong(request.viewingDate)} />
            <Detail
                label="Time"
                value={request.confirmedSlot ? slotsText([request.confirmedSlot]) : slotsText(offeredSlots)}
            />
        </div>
    ) : (
        <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
                <Detail label="Check-in" value={formatDateLong(request.checkIn)} />
                <Detail label="Check-out" value={formatDateLong(request.checkOut)} />
            </div>
            <div className="flex justify-between text-xs text-neutral-600 dark:text-neutral-300">
                <span>
                    {request.guests ?? 1} {(request.guests ?? 1) === 1 ? 'guest' : 'guests'} · {request.nights}{' '}
                    {request.nights === 1 ? 'night' : 'nights'}
                </span>
                <span className="font-bold text-neutral-900 dark:text-[#F5F5F5]">{ksh(request.estimatedTotal)}</span>
            </div>
        </div>
    );

    const canAct = !busy;

    return (
        <section
            aria-label={isViewing ? 'Viewing request' : 'Booking request'}
            className="rounded-2xl border border-[#E7DED2] dark:border-[#33302C] bg-white dark:bg-[#1B1B1B] p-4 space-y-3 shadow-sm"
        >
            <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    {isViewing ? <Home className="w-3.5 h-3.5" /> : <CalendarDays className="w-3.5 h-3.5" />}
                    {isViewing ? 'Viewing request' : 'Booking request'}
                    {request.unitTypeName ? ` · ${request.unitTypeName}` : ''}
                </span>
                <span className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${status.className}`}>{status.text}</span>
            </div>

            {viewer === 'lister' && (
                <p className="text-sm font-semibold text-neutral-900 dark:text-[#F5F5F5]">{request.seekerName}</p>
            )}

            {details}

            {/* Status lines */}
            {request.status === 'accepted' && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {isViewing ? (
                        <>
                            Viewing confirmed for <strong>{formatDateLong(request.viewingDate)}</strong> in the{' '}
                            <strong>{slotLabel(request.confirmedSlot).toLowerCase()}</strong>.
                        </>
                    ) : (
                        <>
                            Booking confirmed. Booking reference: <strong>{request.bookingRef ?? ''}</strong>
                            <span className="block mt-0.5 font-normal text-neutral-600 dark:text-neutral-400">
                                {request.checkedInAt
                                    ? viewer === 'seeker'
                                        ? "You're checked in. Enjoy your stay!"
                                        : 'The guest has checked in.'
                                    : viewer === 'seeker'
                                        ? 'Show this to the host when you check in.'
                                        : 'The guest will show you this at check-in.'}
                            </span>
                        </>
                    )}
                </p>
            )}

            {reviewDays !== null &&
                (reviewDue ? (
                    <div className="space-y-1">
                        <button
                            type="button"
                            onClick={openReview}
                            className={`${primaryButton} w-full flex items-center justify-center gap-2 text-white ${isViewing ? 'bg-[var(--rentike-bronze)]' : 'bg-[#2563EB]'}`}
                        >
                            <Star className="w-4 h-4" />
                            Leave a review
                        </button>
                        <p className="flex items-center justify-center gap-1 text-[11px] font-semibold text-[#7A5212] dark:text-amber-300">
                            <Clock className="w-3.5 h-3.5" />
                            {reviewDays === 1 ? '1 day left' : `${reviewDays} days left`}
                        </p>
                    </div>
                ) : (
                    <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                            <Check className="w-3.5 h-3.5" />
                            {isViewing ? 'You reviewed this place.' : 'You reviewed this stay.'}
                        </span>
                        <button
                            type="button"
                            onClick={openReview}
                            className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                        >
                            Edit review
                        </button>
                    </div>
                ))}

            {!isViewing && request.status === 'accepted' &&
                (viewer === 'seeker' ? (
                    // The guest's booking confirmation: save as a picture or print it.
                    <button
                        type="button"
                        onClick={() => setShowDetails(true)}
                        className={`${primaryButton} w-full flex items-center justify-center gap-2 ${reviewDue
                            ? 'border border-[#E7DED2] dark:border-neutral-700 text-neutral-800 dark:text-neutral-200'
                            : 'bg-[#2563EB] text-white'
                            }`}
                    >
                        <Download className="w-4 h-4" />
                        Get booking confirmation
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => setShowDetails(true)}
                        className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                        {!request.checkedInAt ? 'Booking details and check-in' : 'Booking details'}
                    </button>
                ))}
            {showDetails && <BookingDetailsSheet requestId={String(request._id)} onClose={() => setShowDetails(false)} />}

            {request.status === 'suggested' && request.suggested && (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 px-3 py-2.5 text-xs text-blue-900 dark:text-blue-200">
                    {viewer === 'seeker' ? 'The lister suggests ' : 'You suggested '}
                    <strong>
                        {isViewing
                            ? `${formatDateLong(request.suggested.viewingDate)}, ${slotsText(suggestedSlots).toLowerCase()}`
                            : `${formatDateLong(request.suggested.checkIn)} to ${formatDateLong(request.suggested.checkOut)} (${ksh(request.suggested.estimatedTotal)})`}
                    </strong>
                    {viewer === 'lister' && ` · waiting for ${request.seekerName.split(' ')[0]} to answer.`}
                </div>
            )}

            {request.status === 'declined' && request.declineReason === 'available_from' && request.availableFrom && (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 px-3 py-2.5 space-y-2">
                    <p className="text-xs font-bold text-blue-900 dark:text-blue-200">
                        Viewings possible from {formatDateLong(request.availableFrom)}
                    </p>
                    {viewer === 'seeker' && !request.notifiedAt && request.availableFrom > today && (
                        <button
                            type="button"
                            disabled={!canAct}
                            onClick={() => void run(() => setNotify({ requestId: request._id, on: !request.notifyWhenAvailable }))}
                            className={`${primaryButton} w-full flex items-center justify-center gap-2 ${request.notifyWhenAvailable
                                ? 'bg-white dark:bg-[#111111] text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900'
                                : 'bg-[#2563EB] text-white'
                                }`}
                        >
                            <BellRing className="w-4 h-4" />
                            {request.notifyWhenAvailable
                                ? `We'll remind you on ${formatDateLong(request.availableFrom)} · Turn off`
                                : `Notify me on ${formatDateLong(request.availableFrom)}`}
                        </button>
                    )}
                    {viewer === 'seeker' && request.notifyWhenAvailable && !request.notifiedAt && (
                        <p className="text-[11px] text-blue-900/80 dark:text-blue-200/80">
                            You'll get a notification on your phone that morning, and a reminder in Messages.
                        </p>
                    )}
                </div>
            )}

            {request.status === 'declined' && request.declineReason === 'dates_booked' && (
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 px-3 py-2.5 space-y-2">
                    <p className="text-xs text-blue-900 dark:text-blue-200">
                        {viewer === 'seeker' ? 'Those dates are booked.' : 'You said those dates are booked.'}
                        {request.availableFrom && (
                            <>
                                {' '}Free again from <strong>{formatDateLong(request.availableFrom)}</strong>.
                            </>
                        )}
                    </p>
                    {viewer === 'seeker' && onChooseDates && (
                        <button
                            type="button"
                            onClick={() =>
                                onChooseDates({
                                    propertyId: String(request.propertyId),
                                    ...(request.roomTypeId ? { roomTypeId: request.roomTypeId } : {}),
                                    from: request.availableFrom ?? request.checkIn,
                                })
                            }
                            className={`${primaryButton} w-full flex items-center justify-center gap-2 bg-[#2563EB] text-white`}
                        >
                            <CalendarDays className="w-4 h-4" />
                            Choose new dates
                        </button>
                    )}
                </div>
            )}

            {request.status === 'declined' && request.declineReason !== 'available_from' && request.declineReason !== 'dates_booked' && (
                <p className="text-xs text-neutral-600 dark:text-neutral-300">
                    {request.declineReason === 'taken'
                        ? 'This home has already been taken.'
                        : request.declineReason === 'seeker_declined'
                            ? 'The suggested dates did not work out.'
                            : 'Not available for these dates.'}
                </p>
            )}

            {request.status === 'expired' && (
                <p className="text-xs text-neutral-600 dark:text-neutral-300">
                    {viewer === 'seeker' ? 'No reply came in time. Try another listing on Rentike.' : 'This request closed because nobody answered within 48 hours.'}
                </p>
            )}

            {(request.status === 'pending' || request.status === 'suggested') && (
                <p className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <Clock className="w-3.5 h-3.5" />
                    {hoursLeft(request.expiresAt) > 0
                        ? `Closes in ${hoursLeft(request.expiresAt)} ${hoursLeft(request.expiresAt) === 1 ? 'hour' : 'hours'} if there is no answer.`
                        : 'Closing soon.'}
                </p>
            )}

            {/* After "Already taken": offer to update the vacancy count */}
            {askVacancies && onUpdateVacancies && (
                <div className="rounded-xl bg-[#F4ECE0] dark:bg-[#24201C] p-3.5 space-y-3">
                    <div>
                        <p className="text-sm font-semibold text-neutral-900 dark:text-[#F5F5F5]">Mark the unit as taken?</p>
                        <p className="text-[11px] text-neutral-600 dark:text-neutral-400 mt-0.5">
                            Updating your vacancies keeps other tenants from asking about it.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setAskVacancies(false);
                            onUpdateVacancies();
                        }}
                        className={`${primaryButton} w-full whitespace-nowrap bg-[#191919] dark:bg-[#F7F5F1] text-white dark:text-[#111111]`}
                    >
                        Update vacancies
                    </button>
                    <button
                        type="button"
                        onClick={() => setAskVacancies(false)}
                        className="w-full text-center text-xs font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                    >
                        Not now
                    </button>
                </div>
            )}

            {/* ---- Lister: answer a waiting request ---- */}
            {viewer === 'lister' && request.status === 'pending' && mode === 'idle' && (
                <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                        <button type="button" disabled={!canAct} onClick={handleAccept} className={`${primaryButton} bg-emerald-600 text-white`}>
                            Accept
                        </button>
                        <button
                            type="button"
                            disabled={!canAct}
                            onClick={() => setMode('decline')}
                            className={`${primaryButton} border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 bg-white dark:bg-[#111111]`}
                        >
                            Decline
                        </button>
                    </div>
                    <button
                        type="button"
                        disabled={!canAct}
                        onClick={() => setMode('suggest')}
                        className={`${primaryButton} w-full border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-300 bg-white dark:bg-[#111111]`}
                    >
                        {isViewing ? 'Suggest another date' : 'Suggest other dates'}
                    </button>
                </div>
            )}

            {viewer === 'lister' && mode === 'accept' && (
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Which time suits you?</p>
                    <SlotChips options={offeredSlots} selected={pickedSlots} multiple={false} onChange={setPickedSlots} />
                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={!canAct || pickedSlots.length === 0}
                            onClick={handleAccept}
                            className={`${primaryButton} flex-1 bg-emerald-600 text-white`}
                        >
                            {busy ? 'Saving…' : 'Confirm viewing'}
                        </button>
                        <button type="button" onClick={reset} className={`${primaryButton} border border-[#E2D3C2] dark:border-neutral-700 text-neutral-700 dark:text-neutral-300`}>
                            Back
                        </button>
                    </div>
                </div>
            )}

            {viewer === 'lister' && mode === 'decline' && (
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Why are you declining?</p>
                    {(isViewing
                        ? [
                            { value: 'taken' as const, title: 'Already taken', note: 'We will ask if you want to mark the vacancy as filled.' },
                            { value: 'available_from' as const, title: 'Ready for viewing from a later date', note: 'The seeker can ask to be reminded on that date.' },
                            { value: 'other' as const, title: 'Other reason', note: 'Write a short note.' },
                        ]
                        : [
                            { value: 'dates_booked' as const, title: 'Those dates are booked', note: 'The guest can pick other free dates.' },
                            { value: 'other' as const, title: 'Other reason', note: 'Write a short note.' },
                        ]
                    ).map((option) => (
                        <button
                            key={option.value}
                            type="button"
                            aria-pressed={reason === option.value}
                            onClick={() => setReason(option.value)}
                            className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer ${reason === option.value
                                ? 'border-[var(--rentike-bronze)] bg-[#FBF3E8] dark:bg-[#24201C]'
                                : 'border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#111111]'
                                }`}
                        >
                            <span className="block text-sm font-semibold text-neutral-900 dark:text-[#F5F5F5]">{option.title}</span>
                            <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">{option.note}</span>
                        </button>
                    ))}

                    {reason === 'available_from' && (
                        <div className="space-y-1">
                            <label htmlFor={`available-${request._id}`} className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                                Viewings possible from
                            </label>
                            <DatePicker
                                id={`available-${request._id}`}
                                min={addDays(today, 1)}
                                max={addDays(today, 365)}
                                value={availableFrom}
                                onChange={setAvailableFrom}
                            />
                        </div>
                    )}

                    {reason === 'dates_booked' && (
                        <div className="space-y-1">
                            <label htmlFor={`free-${request._id}`} className="text-[11px] font-semibold text-blue-900 dark:text-blue-200">
                                Free again from <span className="font-normal">(optional)</span>
                            </label>
                            <DatePicker
                                id={`free-${request._id}`}
                                min={firstNight}
                                max={calendar?.lastNight}
                                value={availableFrom}
                                onChange={setAvailableFrom}
                                unavailable={unavailable}
                                accent="#2563EB"
                                placeholder="Choose the first free night"
                            />
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                Booked nights are crossed out, so you can only pick a free night.
                            </p>
                        </div>
                    )}

                    {reason === 'other' && (
                        <textarea
                            rows={2}
                            maxLength={MAX_NOTE_LENGTH}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Short note (goes into the chat)"
                            className="w-full resize-none rounded-xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#1B1B1B] p-3 text-sm text-neutral-900 dark:text-[#F5F5F5] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[var(--rentike-bronze)]"
                        />
                    )}

                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={!canAct || !reason || (reason === 'available_from' && !availableFrom)}
                            onClick={handleDecline}
                            className={`${primaryButton} flex-1 bg-[#191919] dark:bg-[#F7F5F1] text-white dark:text-[#111111]`}
                        >
                            {busy ? 'Sending…' : 'Send reply'}
                        </button>
                        <button type="button" onClick={reset} className={`${primaryButton} border border-[#E2D3C2] dark:border-neutral-700 text-neutral-700 dark:text-neutral-300`}>
                            Back
                        </button>
                    </div>
                </div>
            )}

            {viewer === 'lister' && mode === 'suggest' && (
                <div className="space-y-3">
                    {isViewing ? (
                        <>
                            <div className="space-y-1">
                                <label htmlFor={`suggest-${request._id}`} className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                                    New viewing date
                                </label>
                                <DatePicker
                                    id={`suggest-${request._id}`}
                                    min={today}
                                    max={addDays(today, MAX_VIEWING_DAYS_AHEAD)}
                                    value={newDate}
                                    onChange={setNewDate}
                                />
                            </div>
                            <p className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">Times that work for you</p>
                            <SlotChips options={VIEWING_SLOTS.map((s) => s.value)} selected={newSlots} multiple onChange={setNewSlots} />
                        </>
                    ) : (
                        <div className="space-y-2">
                            <div className="space-y-1">
                                <label htmlFor={`in-${request._id}`} className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                                    Check-in
                                </label>
                                <DatePicker
                                    id={`in-${request._id}`}
                                    min={firstNight}
                                    max={calendar?.lastNight}
                                    value={newCheckIn}
                                    onChange={(date) => {
                                        setNewCheckIn(date);
                                        setNewCheckOut('');
                                    }}
                                    unavailable={unavailable}
                                    accent="#2563EB"
                                />
                            </div>
                            <div className="space-y-1">
                                <label htmlFor={`out-${request._id}`} className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                                    Check-out
                                </label>
                                <DatePicker
                                    id={`out-${request._id}`}
                                    min={checkOutRange.min}
                                    max={checkOutRange.max}
                                    value={newCheckOut}
                                    onChange={setNewCheckOut}
                                    accent="#2563EB"
                                    placeholder={newCheckIn ? 'Choose a day' : 'Choose check-in first'}
                                />
                                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                    Booked nights are crossed out. Check-out can be on the morning a booked night starts.
                                </p>
                            </div>
                        </div>
                    )}
                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={!canAct || (isViewing ? !newDate || newSlots.length === 0 : !newCheckIn || !newCheckOut)}
                            onClick={handleSuggest}
                            className={`${primaryButton} flex-1 bg-[#2563EB] text-white`}
                        >
                            {busy ? 'Sending…' : 'Send new dates'}
                        </button>
                        <button type="button" onClick={reset} className={`${primaryButton} border border-[#E2D3C2] dark:border-neutral-700 text-neutral-700 dark:text-neutral-300`}>
                            Back
                        </button>
                    </div>
                </div>
            )}

            {/* ---- Seeker ---- */}
            {viewer === 'seeker' && request.status === 'suggested' && mode === 'idle' && (
                <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={!canAct} onClick={() => handleRespond(true)} className={`${primaryButton} bg-[#2563EB] text-white`}>
                        Accept dates
                    </button>
                    <button
                        type="button"
                        disabled={!canAct}
                        onClick={() => handleRespond(false)}
                        className={`${primaryButton} border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 bg-white dark:bg-[#111111]`}
                    >
                        No thanks
                    </button>
                </div>
            )}

            {viewer === 'seeker' && mode === 'respond' && (
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Which time suits you?</p>
                    <SlotChips options={suggestedSlots} selected={pickedSlots} multiple={false} onChange={setPickedSlots} />
                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={!canAct || pickedSlots.length === 0}
                            onClick={() => handleRespond(true)}
                            className={`${primaryButton} flex-1 bg-[#2563EB] text-white`}
                        >
                            {busy ? 'Saving…' : 'Confirm'}
                        </button>
                        <button type="button" onClick={reset} className={`${primaryButton} border border-[#E2D3C2] dark:border-neutral-700 text-neutral-700 dark:text-neutral-300`}>
                            Back
                        </button>
                    </div>
                </div>
            )}

            {viewer === 'seeker' && (request.status === 'pending' || request.status === 'suggested') && mode === 'idle' &&
                (confirmCancel ? (
                    // Asked here in the card, not in a browser pop-up.
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/30 px-3 py-2.5 space-y-2">
                        <p className="text-xs font-semibold text-red-800 dark:text-red-200">
                            {isViewing ? 'Cancel this viewing request?' : 'Cancel this booking request?'}
                        </p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={!canAct}
                                onClick={() => {
                                    setConfirmCancel(false);
                                    void run(() => cancel({ requestId: request._id }));
                                }}
                                className="h-9 px-3 rounded-lg bg-red-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                            >
                                Yes, cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => setConfirmCancel(false)}
                                className="h-9 px-3 rounded-lg border border-[#E2D3C2] dark:border-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                                Keep it
                            </button>
                        </div>
                    </div>
                ) : (
                    <button
                        type="button"
                        disabled={!canAct}
                        onClick={() => setConfirmCancel(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-500 hover:text-red-600 dark:text-neutral-400 cursor-pointer"
                    >
                        <X className="w-3.5 h-3.5" />
                        Cancel request
                    </button>
                ))}

            {busy && mode === 'idle' && (
                <p className="flex items-center gap-1.5 text-[11px] text-neutral-500">
                    <Check className="w-3.5 h-3.5" /> Saving…
                </p>
            )}

            {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
        </section>
    );
};