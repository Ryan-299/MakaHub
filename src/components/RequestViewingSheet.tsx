import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ShieldCheck, X } from 'lucide-react';
import { useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { DatePicker } from './DatePicker';
import {
    VIEWING_SLOTS,
    MAX_VIEWING_DAYS_AHEAD,
    MAX_NOTE_LENGTH,
    kenyaTodayString,
    addDays,
    friendlyError,
    type ViewingSlot,
} from '../utils/requestsUi';

// ---------------------------------------------------------------------------
// "Request a viewing" pop-up for rentals and shops.
// The seeker picks a date and one or more times of day, and can add a note.
// The request appears as a card in both inboxes; the note goes into the chat.
// ---------------------------------------------------------------------------

export type ViewingUnitOption = {
    id: string;
    type: string;
    vacancies: number;
};

type RequestViewingSheetProps = {
    propertyId: string;
    propertyName: string;
    unitTypes?: ViewingUnitOption[]; // buildings with several unit types
    onClose: () => void;
    onSent: (enquiryId: string) => void;
};

export const RequestViewingSheet: React.FC<RequestViewingSheetProps> = ({
    propertyId,
    propertyName,
    unitTypes,
    onClose,
    onSent,
}) => {
    const createViewing = useMutation(api.requests.createViewing);

    const today = kenyaTodayString();
    const lastDay = addDays(today, MAX_VIEWING_DAYS_AHEAD);

    const units = (unitTypes ?? []).filter((unit) => unit.vacancies > 0);
    const [unitTypeId, setUnitTypeId] = useState<string | null>(
        units.length === 1 ? units[0].id : null
    );
    const [viewingDate, setViewingDate] = useState('');
    const [slots, setSlots] = useState<ViewingSlot[]>([]);
    const [note, setNote] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const needsUnit = units.length > 1 && !unitTypeId;
    const ready = Boolean(viewingDate) && slots.length > 0 && !needsUnit && !sending;

    const toggleSlot = (slot: ViewingSlot) => {
        setError(null);
        setSlots((current) =>
            current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot]
        );
    };

    const handleSend = async () => {
        if (!ready) return;
        setSending(true);
        setError(null);
        try {
            const result = await createViewing({
                propertyId: propertyId as Id<'properties'>,
                viewingDate,
                viewingSlots: slots,
                ...(unitTypeId ? { unitTypeId: unitTypeId as Id<'propertyUnitTypes'> } : {}),
                ...(note.trim() ? { note: note.trim() } : {}),
            });
            onSent(String(result.enquiryId));
        } catch (err) {
            setError(friendlyError(err, "Couldn't send your request. Please try again."));
        } finally {
            setSending(false);
        }
    };

    const sheet = (
        <div
            className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="request-viewing-title"
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#F8F5EF] dark:bg-[#151515] border border-[#E7DED2] dark:border-neutral-800 shadow-2xl p-5 sm:p-6 space-y-5"
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--rentike-bronze)]">
                            Request a viewing
                        </p>
                        <h2
                            id="request-viewing-title"
                            className="mt-1 text-2xl font-editorial font-semibold text-neutral-950 dark:text-[#F5F5F5] truncate"
                        >
                            {propertyName}
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-neutral-500 hover:bg-neutral-200/60 dark:hover:bg-[#262626] cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {units.length > 1 && (
                    <div className="space-y-2">
                        <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">Which unit?</p>
                        <div className="flex flex-wrap gap-2">
                            {units.map((unit) => (
                                <button
                                    key={unit.id}
                                    type="button"
                                    onClick={() => setUnitTypeId(unit.id)}
                                    aria-pressed={unitTypeId === unit.id}
                                    className={`px-3.5 py-2 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${unitTypeId === unit.id
                                        ? 'bg-[var(--rentike-bronze)] text-white border-transparent'
                                        : 'bg-white dark:bg-[#1B1B1B] text-neutral-800 dark:text-neutral-200 border-[#E2D3C2] dark:border-neutral-700'
                                        }`}
                                >
                                    {unit.type}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <div className="space-y-2">
                    <label htmlFor="viewing-date" className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                        Preferred viewing date
                    </label>
                    <DatePicker
                        id="viewing-date"
                        min={today}
                        max={lastDay}
                        value={viewingDate}
                        placeholder="Choose a day"
                        onChange={(date) => {
                            setViewingDate(date);
                            setError(null);
                        }}
                    />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Up to {MAX_VIEWING_DAYS_AHEAD} days from today.
                    </p>
                </div>

                <div className="space-y-2">
                    <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                        When are you free? <span className="font-normal">(pick one or more)</span>
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                        {VIEWING_SLOTS.map((slot) => {
                            const on = slots.includes(slot.value);
                            return (
                                <button
                                    key={slot.value}
                                    type="button"
                                    onClick={() => toggleSlot(slot.value)}
                                    aria-pressed={on}
                                    className={`min-h-[64px] rounded-xl border px-2 py-2 text-center transition-colors cursor-pointer ${on
                                        ? 'bg-[var(--rentike-bronze)] text-white border-transparent'
                                        : 'bg-white dark:bg-[#1B1B1B] text-neutral-800 dark:text-neutral-200 border-[#E2D3C2] dark:border-neutral-700'
                                        }`}
                                >
                                    <span className="flex items-center justify-center gap-1 text-sm font-semibold">
                                        {on && <Check className="w-3.5 h-3.5" />}
                                        {slot.label}
                                    </span>
                                    <span className={`block text-[11px] ${on ? 'text-white/85' : 'text-neutral-500 dark:text-neutral-400'}`}>
                                        {slot.hours}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="space-y-2">
                    <label htmlFor="viewing-note" className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                        Questions or a note for the lister <span className="font-normal">(optional)</span>
                    </label>
                    <textarea
                        id="viewing-note"
                        rows={3}
                        maxLength={MAX_NOTE_LENGTH}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g. Is there water every day? Is parking included?"
                        className="w-full resize-none rounded-xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#1B1B1B] p-3 text-sm text-neutral-900 dark:text-[#F5F5F5] placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[var(--rentike-bronze)]"
                    />
                </div>

                <p className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                        <strong className="font-semibold">Stay safe:</strong> Rentike never asks you for rent or a
                        deposit. Only pay for a house you have seen in person.
                    </span>
                </p>

                {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

                <div className="space-y-2">
                    <button
                        type="button"
                        onClick={() => void handleSend()}
                        disabled={!ready}
                        className="w-full h-12 rounded-xl bg-[#191919] dark:bg-[#F7F5F1] text-white dark:text-[#111111] text-sm font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                        {sending ? 'Sending…' : 'Request viewing'}
                    </button>
                    <p className="text-center text-[11px] text-neutral-500 dark:text-neutral-400">
                        We will inform you as soon as the lister replies.
                    </p>
                </div>
            </div>
        </div>
    );

    return createPortal(sheet, document.body);
};