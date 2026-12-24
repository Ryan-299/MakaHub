import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, DoorOpen, FileText, Image as ImageIcon, MessageSquare, ShieldCheck, X } from 'lucide-react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { formatTime } from './BnbBookingCard';
import { formatDateLong, friendlyError, ksh } from '../utils/requestsUi';
import {
    formatMoment,
    saveConfirmationImage,
    saveConfirmationPdf,
    type ConfirmationData,
} from '../utils/bookingConfirmation';
import { useFirstVisitTour } from './useFirstVisitTour';

// ---------------------------------------------------------------------------
// Booking details: the reference, guest, dates and price of one BnB stay.
// The host checks the guest in here when they arrive ("Mark as checked in").
// Only checked-in guests can review the BnB afterwards.
// ---------------------------------------------------------------------------

// ---- First-time tips (each set once per phone) ----------------------------
// Hosts: the reference, checking the guest in, saving a copy.
// Guests: the reference and saving a copy.
const HOST_TIPS = 'rentike_tour_booking_host_v1';
// A host who first opens a booking before check-in day gets the check-in tip later.
const HOST_CHECKIN_TIP = 'rentike_tour_booking_checkin_v1';
const GUEST_TIPS = 'rentike_tour_booking_guest_v1';

const seenOnThisPhone = (key: string): boolean => {
    try {
        return window.localStorage.getItem(key) === '1';
    } catch {
        return true;
    }
};

const byId = (id: string) => document.getElementById(id);

const CHECK_IN_TIP = {
    title: 'Check the guest in',
    description: 'Match the name to their ID first. Only checked-in guests can review.',
};

// The sheet sits above the page, so the tips' dimmed background must sit above it too.
const TIPS_ABOVE_SHEET_CSS = '.driver-overlay{z-index:10060!important}';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="flex items-start justify-between gap-4 px-3.5 py-2.5">
        <span className="text-sm text-neutral-500 dark:text-neutral-400">{label}</span>
        <span className="text-sm font-semibold text-right text-neutral-950 dark:text-[#F5F5F5] min-w-0">{children}</span>
    </div>
);

/** A small box for the 2 x 2 grid of dates, guests and nights. */
const Tile: React.FC<{ label: string; value: React.ReactNode; sub?: string | null }> = ({ label, value, sub }) => (
    <div className="rounded-xl bg-[#F4ECE0] dark:bg-[#24201C] px-3 py-2.5 min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">{label}</p>
        <p className="text-sm font-bold text-neutral-950 dark:text-[#F5F5F5] truncate">{value}</p>
        {sub && <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{sub}</p>}
    </div>
);

type BookingDetailsSheetProps = {
    requestId: string;
    onClose: () => void;
    /** Leave out when the sheet is opened from inside the chat. */
    onOpenChat?: (enquiryId: string) => void;
};

export const BookingDetailsSheet: React.FC<BookingDetailsSheetProps> = ({ requestId, onClose, onOpenChat }) => {
    const details = useQuery(api.requests.bookingDetails, { requestId: requestId as Id<'requests'> });
    const setCheckedIn = useMutation(api.requests.setCheckedIn);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [saving, setSaving] = useState<'photo' | 'pdf' | null>(null);
    const [saved, setSaved] = useState<string | null>(null);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    const copyRef = async () => {
        if (!details?.bookingRef) return;
        try {
            await navigator.clipboard.writeText(details.bookingRef);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setError('Could not copy. Long-press the reference to copy it.');
        }
    };

    const changeCheckIn = async (checkedIn: boolean) => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            await setCheckedIn({ requestId: requestId as Id<'requests'>, checkedIn });
        } catch (err) {
            setError(friendlyError(err));
        } finally {
            setBusy(false);
        }
    };

    // Confirmed bookings can be saved as a picture or printed (not a payment receipt).
    const confirmation: ConfirmationData | null =
        details && details.status === 'accepted' && details.bookingRef
            ? {
                bookingRef: details.bookingRef,
                guestName: details.guestName,
                hostName: details.hostName,
                propertyName: details.propertyName,
                roomName: details.roomName,
                checkIn: details.checkIn,
                checkOut: details.checkOut,
                checkInTime: details.checkInTime,
                checkOutTime: details.checkOutTime,
                guests: details.guests,
                nights: details.nights,
                estimatedTotal: details.estimatedTotal,
                confirmedAt: details.confirmedAt,
                checkedInAt: details.checkedInAt,
            }
            : null;

    // Both buttons download the file straight to Downloads (no share menu).
    const saveConfirmation = async (kind: 'photo' | 'pdf') => {
        if (!confirmation || saving) return;
        setSaving(kind);
        setError(null);
        setSaved(null);
        try {
            if (kind === 'photo') {
                await saveConfirmationImage(confirmation);
                setSaved('Photo saved to Downloads.');
            } else {
                await saveConfirmationPdf(confirmation);
                setSaved('PDF saved to Downloads.');
            }
        } catch (err) {
            console.error('Rentike: saving the booking confirmation failed:', err);
            setError('Could not create the file. Please try again.');
        } finally {
            setSaving(null);
        }
    };

    const isHost = details?.viewer === 'host';

    // First-time tips, only for confirmed bookings (they have a reference).
    const hasRef = Boolean(details && details.status === 'accepted' && details.bookingRef);
    const canCheckInNow = Boolean(isHost && details?.canCheckIn && !details?.checkedInAt);
    const hostTipsSeen = seenOnThisPhone(HOST_TIPS);

    // The host's first tips already include check-in when it's possible, so skip the later one.
    useEffect(() => {
        if (!isHost || !hasRef || !canCheckInNow || hostTipsSeen) return;
        try {
            window.localStorage.setItem(HOST_CHECKIN_TIP, '1');
        } catch {
            // Storage blocked: no tips show anyway.
        }
    }, [isHost, hasRef, canCheckInNow, hostTipsSeen]);

    useFirstVisitTour(HOST_TIPS, isHost && hasRef, () => [
        {
            el: byId('tour-booking-ref'),
            popover: { title: 'Booking reference', description: 'The guest shows this when they arrive.' },
        },
        { el: byId('tour-booking-checkin'), popover: CHECK_IN_TIP },
        {
            el: byId('tour-booking-save'),
            popover: { title: 'Keep a copy', description: 'Save the confirmation as a photo or PDF.' },
        },
    ]);

    useFirstVisitTour(HOST_CHECKIN_TIP, isHost && hasRef && canCheckInNow && hostTipsSeen, () => [
        { el: byId('tour-booking-checkin'), popover: CHECK_IN_TIP },
    ]);

    useFirstVisitTour(GUEST_TIPS, !isHost && hasRef, () => [
        {
            el: byId('tour-booking-ref'),
            popover: { title: 'Your booking reference', description: 'Show this to the host when you arrive.' },
        },
        {
            el: byId('tour-booking-save'),
            popover: { title: 'Keep a copy', description: "Save it to your phone. It isn't a payment receipt." },
        },
    ]);

    const statusPill =
        !details
            ? null
            : details.checkedInAt
                ? { text: 'Checked in', className: 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200' }
                : details.status === 'accepted'
                    ? { text: 'Confirmed', className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' }
                    : details.status === 'pending' || details.status === 'suggested'
                        ? { text: isHost ? 'Waiting for you' : 'Waiting for reply', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' }
                        : { text: 'Closed', className: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300' };

    const sheet = (
        <div
            className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
            onClick={onClose}
        >
            <style>{TIPS_ABOVE_SHEET_CSS}</style>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="booking-details-title"
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#F8F5EF] dark:bg-[#151515] border border-[#E7DED2] dark:border-neutral-800 shadow-2xl p-4 sm:p-6 space-y-3"
            >
                <div className="flex items-center justify-between gap-3">
                    <h2 id="booking-details-title" className="text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400">
                        Booking details
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {details === undefined ? (
                    <p className="text-sm text-neutral-500">Loading…</p>
                ) : details === null ? (
                    <p className="text-sm text-neutral-600 dark:text-neutral-300">This booking can't be shown.</p>
                ) : (
                    <>
                        {/* Reference */}
                        <div id="tour-booking-ref" className="rounded-2xl bg-[#1E3A8A] text-[#EEF2FF] px-4 py-3.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-[11px] text-[#BFD0FA]">Booking reference</p>
                                <p className="text-2xl font-bold tracking-wider select-all">
                                    {details.bookingRef ?? '—'}
                                </p>
                            </div>
                            {statusPill && (
                                <span className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${statusPill.className}`}>
                                    {statusPill.text}
                                </span>
                            )}
                        </div>
                        {!details.bookingRef && (
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 -mt-1">
                                The booking reference comes when the host accepts.
                            </p>
                        )}

                        {/* Who and where */}
                        <div className="rounded-xl bg-white dark:bg-[#111111] border border-[#EFE6DA] dark:border-neutral-800 divide-y divide-[#EFE6DA] dark:divide-neutral-800">
                            <Row label="Guest">{details.guestName}</Row>
                            <Row label="BnB">
                                {details.propertyName}
                                {details.roomName ? ` · ${details.roomName}` : ''}
                            </Row>
                        </div>

                        {/* When and how many */}
                        <div className="grid grid-cols-2 gap-2">
                            <Tile
                                label="Check-in"
                                value={formatDateLong(details.checkIn)}
                                sub={details.checkInTime ? `from ${formatTime(details.checkInTime)}` : null}
                            />
                            <Tile
                                label="Check-out"
                                value={formatDateLong(details.checkOut)}
                                sub={details.checkOutTime ? `by ${formatTime(details.checkOutTime)}` : null}
                            />
                            <Tile label="Guests" value={details.guests} />
                            <Tile label="Nights" value={details.nights} />
                        </div>

                        <div className="rounded-xl bg-white dark:bg-[#111111] border border-[#EFE6DA] dark:border-neutral-800 px-3.5 py-2.5">
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-sm text-neutral-500 dark:text-neutral-400">Estimated total</span>
                                <span className="text-base font-extrabold text-neutral-950 dark:text-[#F5F5F5]">{ksh(details.estimatedTotal)}</span>
                            </div>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                {details.confirmedAt ? 'Confirmed on' : 'Requested on'} {formatMoment(details.confirmedAt ?? details.requestedAt)}
                            </p>
                        </div>

                        {/* Check-in */}
                        {details.checkedInAt ? (
                            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 px-3.5 py-3 flex items-start gap-2.5">
                                <Check className="w-4 h-4 mt-0.5 shrink-0 text-[#2563EB]" />
                                <div className="flex-1 min-w-0 text-sm text-blue-900 dark:text-blue-100">
                                    <p className="font-semibold">{isHost ? 'Guest checked in' : "You're checked in. Enjoy your stay!"}</p>
                                    <p className="text-xs opacity-80">{formatMoment(details.checkedInAt)}</p>
                                    {!isHost && (
                                        <p className="text-xs opacity-80 mt-1">After your stay you can leave a review for this BnB.</p>
                                    )}
                                </div>
                                {isHost && details.canCheckIn && (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void changeCheckIn(false)}
                                        className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer disabled:opacity-50"
                                    >
                                        Undo
                                    </button>
                                )}
                            </div>
                        ) : isHost && details.canCheckIn ? (
                            <div className="space-y-2">
                                <p className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                                    <span>When the guest arrives, check the name against their ID, then mark them as checked in.</span>
                                </p>
                                <button
                                    id="tour-booking-checkin"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void changeCheckIn(true)}
                                    className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                >
                                    <DoorOpen className="w-4 h-4" />
                                    {busy ? 'Saving…' : 'Mark as checked in'}
                                </button>
                            </div>
                        ) : isHost && details.status === 'accepted' && details.checkInOpensOn ? (
                            <p className="text-xs text-center text-neutral-500 dark:text-neutral-400">
                                You can check the guest in from {formatDateLong(details.checkInOpensOn)}.
                            </p>
                        ) : !isHost && details.status === 'accepted' ? (
                            <p className="text-xs text-center text-neutral-600 dark:text-neutral-300">
                                Show this reference to the host when you check in.
                            </p>
                        ) : null}

                        {confirmation && (
                            <div className="space-y-2">
                                <div id="tour-booking-save" className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        disabled={saving !== null}
                                        onClick={() => void saveConfirmation('photo')}
                                        className="h-11 rounded-xl bg-[#1E3A8A] hover:bg-[#1E40AF] text-white text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                    >
                                        <ImageIcon className="w-4 h-4" />
                                        {saving === 'photo' ? 'Preparing…' : 'Save photo'}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving !== null}
                                        onClick={() => void saveConfirmation('pdf')}
                                        className="h-11 rounded-xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#111111] text-sm font-semibold text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                    >
                                        <FileText className="w-4 h-4" />
                                        {saving === 'pdf' ? 'Preparing…' : 'Save PDF'}
                                    </button>
                                </div>
                                <p className="text-[11px] text-center text-neutral-500 dark:text-neutral-400">
                                    {saved ?? 'Show it at check-in. Not a payment receipt.'}
                                </p>
                            </div>
                        )}

                        {error && <p className="text-xs text-center font-medium text-red-600 dark:text-red-400">{error}</p>}

                        <div className="flex gap-2">
                            {onOpenChat && details.enquiryId && (
                                <button
                                    type="button"
                                    onClick={() => onOpenChat(details.enquiryId as string)}
                                    className="flex-1 h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <MessageSquare className="w-4 h-4" />
                                    Open chat
                                </button>
                            )}
                            {details.bookingRef && (
                                <button
                                    type="button"
                                    onClick={() => void copyRef()}
                                    className="flex-1 h-11 rounded-xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#111111] text-sm font-semibold text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                                    {copied ? 'Copied' : 'Copy reference'}
                                </button>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );

    return (
        <>
            {createPortal(sheet, document.body)}
        </>
    );
};