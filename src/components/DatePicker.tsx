import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

// ---------------------------------------------------------------------------
// Rentike's own date picker, so every phone shows the same calendar:
// day/month/year, weeks starting on Monday, rounded days, and the chosen day
// in bronze (or blue for BnBs). Dates go in and out as "YYYY-MM-DD".
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;
const WEEK_HEADINGS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const parse = (date: string | undefined | null): Date | null => {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const ms = Date.parse(`${date}T00:00:00Z`);
    return Number.isNaN(ms) ? null : new Date(ms);
};
const toIso = (year: number, month: number, day: number): string =>
    new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
const kenyaToday = (): string =>
    new Date(Math.floor((Date.now() + KENYA_OFFSET_MS) / DAY_MS) * DAY_MS).toISOString().slice(0, 10);

/** "2026-12-24" -> "24/12/2026". */
export const formatDMY = (date: string | undefined | null): string => {
    const d = parse(date);
    if (!d) return '';
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};

/** "2026-12-24" -> "Thu, 24/12/2026". */
export const formatPickedDate = (date: string | undefined | null): string => {
    const d = parse(date);
    return d ? `${WEEKDAYS_SHORT[d.getUTCDay()]}, ${formatDMY(date)}` : '';
};

type DatePickerProps = {
    id?: string;
    value: string;
    onChange: (date: string) => void;
    min?: string;
    max?: string;
    placeholder?: string;
    /** Colour of the chosen day. Bronze for rentals, blue for BnBs. */
    accent?: string;
    /** Days that can't be chosen, shown crossed out (e.g. booked nights). */
    unavailable?: ReadonlySet<string>;
};

export const DatePicker: React.FC<DatePickerProps> = ({
    id,
    value,
    onChange,
    min,
    max,
    placeholder = 'Choose a day',
    accent = 'var(--rentike-bronze, #A67C52)',
    unavailable,
}) => {
    const [open, setOpen] = useState(false);
    const startMonth = () => {
        const d = parse(value) ?? parse(min) ?? parse(kenyaToday()) ?? new Date();
        return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    };
    const [view, setView] = useState(startMonth);
    const wrapRef = useRef<HTMLDivElement>(null);

    // Close when tapping outside or pressing Escape.
    useEffect(() => {
        if (!open) return;
        const onPointer = (event: MouseEvent | TouchEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onPointer);
        document.addEventListener('touchstart', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onPointer);
            document.removeEventListener('touchstart', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const toggle = () => {
        if (!open) setView(startMonth());
        setOpen((current) => !current);
    };

    const today = kenyaToday();
    const inRange = (date: string) => (!min || date >= min) && (!max || date <= max);
    const isAllowed = (date: string) => inRange(date) && !unavailable?.has(date);
    const monthIndex = view.year * 12 + view.month;
    const minDate = parse(min);
    const maxDate = parse(max);
    const canGoBack = !minDate || monthIndex > minDate.getUTCFullYear() * 12 + minDate.getUTCMonth();
    const canGoForward = !maxDate || monthIndex < maxDate.getUTCFullYear() * 12 + maxDate.getUTCMonth();
    const shiftMonth = (by: number) => {
        const next = monthIndex + by;
        setView({ year: Math.floor(next / 12), month: next % 12 });
    };

    const lead = (new Date(Date.UTC(view.year, view.month, 1)).getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
    const panelId = id ? `${id}-calendar` : undefined;

    return (
        <div ref={wrapRef} className="relative">
            <button
                id={id}
                type="button"
                onClick={toggle}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={panelId}
                className="w-full h-12 pl-3.5 pr-3 rounded-xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#1B1B1B] flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-black/15 dark:focus-visible:ring-white/20 cursor-pointer"
                style={open ? { borderColor: accent, boxShadow: `0 0 0 1px ${accent}` } : undefined}
            >
                <CalendarDays className="w-4 h-4 shrink-0" style={{ color: accent }} />
                <span className={`flex-1 text-sm ${value ? 'font-semibold text-neutral-900 dark:text-[#F5F5F5]' : 'text-neutral-400'}`}>
                    {value ? formatPickedDate(value) : placeholder}
                </span>
                <ChevronDown className={`w-4 h-4 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {open && (
                <div
                    id={panelId}
                    role="dialog"
                    aria-label="Choose a date"
                    className="mt-2 rounded-2xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#1B1B1B] p-3 sm:p-4 shadow-[0_12px_32px_rgba(30,26,22,0.14)]"
                >
                    <div className="flex items-center justify-between mb-3">
                        <button
                            type="button"
                            onClick={() => shiftMonth(-1)}
                            disabled={!canGoBack}
                            aria-label="Previous month"
                            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:bg-[#F3ECE3] dark:hover:bg-[#262626] disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <p className="font-editorial text-lg font-semibold text-neutral-950 dark:text-[#F5F5F5]" aria-live="polite">
                            {MONTHS[view.month]} {view.year}
                        </p>
                        <button
                            type="button"
                            onClick={() => shiftMonth(1)}
                            disabled={!canGoForward}
                            aria-label="Next month"
                            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:bg-[#F3ECE3] dark:hover:bg-[#262626] disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 mb-1">
                        {WEEK_HEADINGS.map((heading) => (
                            <span key={heading} className="text-center text-[11px] font-bold text-neutral-400 py-1">
                                {heading}
                            </span>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                        {Array.from({ length: lead }).map((_, i) => (
                            <span key={`lead-${i}`} />
                        ))}
                        {Array.from({ length: daysInMonth }).map((_, i) => {
                            const day = i + 1;
                            const date = toIso(view.year, view.month, day);
                            const allowed = isAllowed(date);
                            const crossed = inRange(date) && Boolean(unavailable?.has(date));
                            const chosen = date === value;
                            const isToday = date === today;
                            const d = new Date(Date.UTC(view.year, view.month, day));
                            return (
                                <button
                                    key={date}
                                    type="button"
                                    disabled={!allowed}
                                    aria-pressed={chosen}
                                    aria-label={`${WEEKDAYS_LONG[d.getUTCDay()]} ${day} ${MONTHS[view.month]} ${view.year}${isToday ? ', today' : ''}${crossed ? ', booked' : ''}`}
                                    onClick={() => {
                                        onChange(date);
                                        setOpen(false);
                                    }}
                                    className={`h-10 rounded-full text-sm font-semibold transition-colors ${chosen
                                        ? 'text-white'
                                        : allowed
                                            ? 'text-neutral-900 dark:text-[#F5F5F5] hover:bg-[#F3ECE3] dark:hover:bg-[#262626] cursor-pointer'
                                            : `text-neutral-300 dark:text-neutral-600 cursor-not-allowed ${crossed ? 'line-through' : ''}`
                                        }`}
                                    style={
                                        chosen
                                            ? { background: accent }
                                            : isToday
                                                ? { boxShadow: `inset 0 0 0 1.5px ${accent}` }
                                                : undefined
                                    }
                                >
                                    {day}
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex items-center justify-between mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                        <button
                            type="button"
                            onClick={() => {
                                onChange('');
                                setOpen(false);
                            }}
                            className="text-xs font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                        >
                            Clear
                        </button>
                        {isAllowed(today) && (
                            <button
                                type="button"
                                onClick={() => {
                                    onChange(today);
                                    setOpen(false);
                                }}
                                className="text-xs font-bold cursor-pointer"
                                style={{ color: accent }}
                            >
                                Today
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};