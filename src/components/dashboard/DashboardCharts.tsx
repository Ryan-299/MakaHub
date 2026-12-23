import React, { useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Small, hand-drawn charts for the lister dashboard (no chart library, so the
// app stays light). Colours are passed in: bronze for rentals, blue for BnBs.
// ---------------------------------------------------------------------------

export const COLORS = {
    bronze: '#9A6B3C',
    blue: '#2563EB',
    green: '#15803D',
    amber: '#E8A33D',
    red: '#D2483C',
    grey: '#A8A29E',
    sand: '#C9B8A3',
};

const shortDate = (date: string): string => {
    const ms = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(ms)) return date;
    return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

// ---- Motion -----------------------------------------------------------------
// Bars grow, lines draw, donuts sweep round and numbers count up, each one
// when it scrolls into view (so charts lower down the page animate too).
// People who turn on "reduce motion" on their phone get everything still.

const reducedMotion = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** True once the element has scrolled into view (and stays true). */
export const useInView = <T extends Element>(): [React.RefObject<T | null>, boolean] => {
    const ref = useRef<T | null>(null);
    const [inView, setInView] = useState(
        () => reducedMotion() || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined'
    );
    useEffect(() => {
        if (inView) return;
        const element = ref.current;
        if (!element) {
            setInView(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setInView(true);
                    observer.disconnect();
                }
            },
            { threshold: 0.15, rootMargin: '0px 0px -40px 0px' }
        );
        observer.observe(element);
        return () => observer.disconnect();
    }, [inView]);
    return [ref, inView];
};

/**
 * grown: false until the chart is on screen, then true right after a paint,
 * so CSS transitions run from zero. settled: true once the opening animation
 * is over, so later live updates move smoothly without the opening delays.
 */
const useGrow = (active: boolean, settleMs = 1800): { grown: boolean; settled: boolean } => {
    const [grown, setGrown] = useState(reducedMotion);
    const [settled, setSettled] = useState(reducedMotion);
    useEffect(() => {
        if (grown || !active) return;
        let second = 0;
        const first = requestAnimationFrame(() => {
            second = requestAnimationFrame(() => setGrown(true));
        });
        return () => {
            cancelAnimationFrame(first);
            cancelAnimationFrame(second);
        };
    }, [grown, active]);
    useEffect(() => {
        if (!grown || settled) return;
        const timer = window.setTimeout(() => setSettled(true), settleMs);
        return () => window.clearTimeout(timer);
    }, [grown, settled, settleMs]);
    return { grown, settled };
};

/** A CSS transition, or none for people who asked for less motion. */
const move = (property: string, ms: number, delayMs = 0, easing = EASE): string =>
    reducedMotion() ? 'none' : `${property} ${ms}ms ${easing} ${delayMs}ms`;

/**
 * Counts from the last shown value to the new one (from 0 the first time),
 * starting once `active` is true (i.e. the number is on screen).
 */
export const useCountUp = (value: number, duration = 900, active = true, decimals = 0): number => {
    const target = Number.isFinite(value) ? value : 0;
    const [shown, setShown] = useState(() => (reducedMotion() ? target : 0));
    const current = useRef(shown);
    useEffect(() => {
        if (reducedMotion()) {
            current.current = target;
            setShown(target);
            return;
        }
        if (!active) return;
        const from = current.current;
        if (from === target) return;
        const start = performance.now();
        let frame = 0;
        const tick = (now: number) => {
            const t = Math.min((now - start) / duration, 1);
            const next = from + (target - from) * (1 - Math.pow(1 - t, 3));
            current.current = next;
            setShown(next);
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [target, duration, active]);
    const factor = Math.pow(10, decimals);
    return Math.round(shown * factor) / factor;
};

/** A number that counts up when it scrolls into view. */
export const CountUp: React.FC<{ value: number; duration?: number; decimals?: number }> = ({ value, duration = 900, decimals = 0 }) => {
    const [ref, inView] = useInView<HTMLSpanElement>();
    const shown = useCountUp(value, duration, inView, decimals);
    return (
        <span ref={ref} className="tabular-nums">
            {shown.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
        </span>
    );
};

/** Any block that slides up when it scrolls into view. */
export const Reveal: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => {
    const [ref, inView] = useInView<HTMLDivElement>();
    return (
        <div ref={ref} className={`${inView ? 'rk-rise' : 'rk-wait'} ${className}`}>
            {children}
        </div>
    );
};

/** Entrance animations for cards, tiles, rows and calendar days. Render once per page. */
export const DashboardMotionStyles: React.FC = () => (
    <style>{`
@media (prefers-reduced-motion: no-preference) {
  .rk-wait { opacity: 0; }
  .rk-wait .rk-rise, .rk-wait .rk-pop, .rk-wait .rk-fade, .rk-wait .rk-grow-x { animation: none; opacity: 0; }
  .rk-rise { animation: rk-rise 520ms ${EASE} both; }
  .rk-pop { animation: rk-pop 360ms ${EASE} both; }
  .rk-fade { animation: rk-fade 600ms ease-out both; }
  .rk-grow-x { animation: rk-grow-x 900ms ${EASE} 300ms both; transform-origin: left center; }
  #tour-dash-stats > *:nth-child(2) { animation-delay: 70ms; }
  #tour-dash-stats > *:nth-child(3) { animation-delay: 140ms; }
  #tour-dash-stats > *:nth-child(4) { animation-delay: 210ms; }
  #tour-dash-stats > *:nth-child(5) { animation-delay: 280ms; }
}
@keyframes rk-rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
@keyframes rk-pop { from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; } }
@keyframes rk-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes rk-grow-x { from { transform: scaleX(0); } to { transform: none; } }
`}</style>
);

/** Stagger for lists: each item starts a little after the one before. */
export const stagger = (index: number, stepMs = 50): React.CSSProperties => ({ animationDelay: `${index * stepMs}ms` });

// ---- Layout pieces ---------------------------------------------------------

export const Card: React.FC<{
    title?: string;
    subtitle?: string;
    right?: React.ReactNode;
    className?: string;
    children: React.ReactNode;
}> = ({ title, subtitle, right, className = '', children }) => {
    const [ref, inView] = useInView<HTMLElement>();
    return (
        <section
            ref={ref}
            className={`${inView ? 'rk-rise' : 'rk-wait'} bg-white dark:bg-[#111111] rounded-2xl border border-neutral-200 dark:border-[#292929] p-5 shadow-xs flex flex-col gap-4 min-w-0 ${className}`}
        >
            {(title || right) && (
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                        {title && <h2 className="text-sm font-bold text-neutral-950 dark:text-[#F5F5F5]">{title}</h2>}
                        {subtitle && <p className="text-[11px] text-neutral-500 dark:text-[#8A8A8A] mt-0.5">{subtitle}</p>}
                    </div>
                    {right}
                </div>
            )}
            {children}
        </section>
    );
};

/** Colour key. A `count` is shown after the label, e.g. "Views (2)", and counts up. */
export const Legend: React.FC<{ items: { label: string; color: string; count?: number }[] }> = ({ items }) => (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-500 dark:text-[#A3A3A3]">
        {items.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: item.color }} />
                {item.label}
                {item.count !== undefined && (
                    <>
                        {' '}(<CountUp value={item.count} />)
                    </>
                )}
            </span>
        ))}
    </div>
);

export type Tone = 'up' | 'down' | 'flat' | 'muted';

/** "▲ 3 vs last month" style note. */
export const trend = (now: number, before: number): { text: string; tone: Tone } => {
    if (now === before) return { text: now === 0 ? 'Nothing yet this month' : 'Same as last month', tone: 'flat' };
    const diff = now - before;
    return {
        text: `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)} vs last month`,
        tone: diff > 0 ? 'up' : 'down',
    };
};

const toneClass: Record<Tone, string> = {
    up: 'text-emerald-700 dark:text-emerald-400',
    down: 'text-red-600 dark:text-red-400',
    flat: 'text-neutral-500 dark:text-[#8A8A8A]',
    muted: 'text-neutral-500 dark:text-[#8A8A8A]',
};

export const StatTile: React.FC<{
    label: string;
    value: React.ReactNode;
    note: string;
    tone?: Tone;
    icon?: React.ReactNode;
    onClick?: () => void;
    id?: string;
}> = ({ label, value, note, tone = 'muted', icon, onClick, id }) => {
    const [ref, inView] = useInView<HTMLElement>();
    const body = (
        <>
            <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-neutral-500 dark:text-[#8A8A8A] uppercase tracking-wider">{label}</span>
                {icon && (
                    <span className="w-8 h-8 shrink-0 rounded-lg bg-neutral-100 dark:bg-[#181818] flex items-center justify-center text-neutral-800 dark:text-[#E0E0E0]">
                        {icon}
                    </span>
                )}
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-neutral-950 dark:text-[#F5F5F5] truncate">{value}</div>
            <p className={`text-[11px] font-semibold truncate ${toneClass[tone]}`} title={note}>
                {note}
            </p>
        </>
    );
    const className = `${inView ? 'rk-rise' : 'rk-wait'} w-full text-left bg-white dark:bg-[#111111] p-5 rounded-2xl border border-neutral-200 dark:border-[#292929] shadow-xs space-y-2 min-w-0`;
    return onClick ? (
        <button
            ref={ref as React.RefObject<HTMLButtonElement | null>}
            id={id}
            type="button"
            onClick={onClick}
            className={`${className} hover:bg-[#F7F7F7] dark:hover:bg-[#181818] hover:border-neutral-300 dark:hover:border-[#383838] transition-colors cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-black dark:focus:ring-white`}
        >
            {body}
        </button>
    ) : (
        <div ref={ref as React.RefObject<HTMLDivElement | null>} id={id} className={className}>
            {body}
        </div>
    );
};

// ---- Line chart (last 30 days) ---------------------------------------------

export const LineChart: React.FC<{
    days: string[];
    series: { label: string; color: string; values: number[] }[];
}> = ({ days, series }) => {
    const W = 600;
    const H = 200;
    const top = 12;
    const bottom = 180;
    const max = Math.max(1, ...series.flatMap((s) => s.values));
    const x = (i: number) => (days.length <= 1 ? 0 : (i / (days.length - 1)) * W);
    const y = (value: number) => bottom - (value / max) * (bottom - top);
    const total = series.map((s) => `${s.label} ${s.values.reduce((a, b) => a + b, 0)}`).join(', ');
    const [ref, inView] = useInView<HTMLDivElement>();
    const { grown } = useGrow(inView);

    return (
        <div ref={ref} className="space-y-2">
            <svg viewBox={`0 0 ${W} ${H + 20}`} className="w-full h-auto" role="img" aria-label={`Last 30 days: ${total}`}>
                {[0, 0.5, 1].map((f) => (
                    <line key={f} x1="0" x2={W} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" className="text-neutral-200 dark:text-neutral-800" strokeWidth="1" />
                ))}
                <text x={W} y={y(max) - 2} textAnchor="end" fontSize="11" className="fill-neutral-400">
                    {max}
                </text>
                {series[0] && (
                    <path
                        d={`M0 ${bottom} ${series[0].values.map((v, i) => `L${x(i)} ${y(v)}`).join(' ')} L${W} ${bottom} Z`}
                        fill={series[0].color}
                        style={{ opacity: grown ? 0.1 : 0, transition: move('opacity', 900, 700, 'ease-out') }}
                    />
                )}
                {series.map((s, index) => (
                    <polyline
                        key={s.label}
                        points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
                        fill="none"
                        stroke={s.color}
                        strokeWidth="3"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        pathLength={1}
                        strokeDasharray="1"
                        style={{
                            strokeDashoffset: grown ? 0 : 1,
                            opacity: grown ? 1 : 0,
                            transition: reducedMotion()
                                ? 'none'
                                : `stroke-dashoffset 1400ms ${EASE} ${index * 180}ms, opacity 200ms linear ${index * 180}ms`,
                        }}
                    />
                ))}
                {days.length > 0 && (
                    <g fontSize="11" className="fill-neutral-400">
                        <text x="0" y={H + 16}>{shortDate(days[0])}</text>
                        <text x={W / 2} y={H + 16} textAnchor="middle">{shortDate(days[Math.floor(days.length / 2)])}</text>
                        <text x={W} y={H + 16} textAnchor="end">{shortDate(days[days.length - 1])}</text>
                    </g>
                )}
            </svg>
            <Legend items={series.map((s) => ({ label: s.label, count: s.values.reduce((a, b) => a + b, 0), color: s.color }))} />
        </div>
    );
};

// ---- Donut -----------------------------------------------------------------

export const Donut: React.FC<{
    slices: { label: string; value: number; color: string }[];
    centerLabel: string;
    emptyText?: string;
}> = ({ slices, centerLabel, emptyText = 'Nothing yet this month' }) => {
    const total = slices.reduce((sum, s) => sum + s.value, 0);
    const r = 62;
    const c = 2 * Math.PI * r;
    let offset = 0;
    const SWEEP_MS = 1000;
    const [ref, inView] = useInView<HTMLDivElement>();
    const { grown, settled } = useGrow(inView);
    const shownTotal = useCountUp(total, 900, inView);

    return (
        <div ref={ref} className="flex flex-wrap items-center gap-6">
            <svg width="160" height="160" viewBox="0 0 170 170" role="img" aria-label={`${total} ${centerLabel}: ${slices.map((s) => `${s.label} ${s.value}`).join(', ')}`}>
                <circle cx="85" cy="85" r={r} fill="none" stroke="currentColor" className="text-neutral-100 dark:text-neutral-800" strokeWidth="22" />
                {total > 0 &&
                    slices.map((s) => {
                        if (s.value <= 0) return null;
                        const length = (s.value / total) * c;
                        const el = (
                            <circle
                                key={s.label}
                                cx="85"
                                cy="85"
                                r={r}
                                fill="none"
                                stroke={s.color}
                                strokeWidth="22"
                                strokeDashoffset={-offset}
                                transform="rotate(-90 85 85)"
                                style={{
                                    strokeDasharray: `${grown ? length : 0} ${c}`,
                                    // Opening: each slice picks up where the last one ended, so
                                    // the ring sweeps round once. Later updates just ease.
                                    transition: settled
                                        ? move('stroke-dasharray', 500)
                                        : move('stroke-dasharray', Math.max(120, (length / c) * SWEEP_MS), 150 + (offset / c) * SWEEP_MS, 'linear'),
                                }}
                            />
                        );
                        offset += length;
                        return el;
                    })}
                <text x="85" y="84" textAnchor="middle" fontSize="30" fontWeight="800" className="fill-neutral-950 dark:fill-white">
                    {shownTotal}
                </text>
                <text x="85" y="104" textAnchor="middle" fontSize="12" className="fill-neutral-500">
                    {total === 1 ? centerLabel.replace(/s$/, '') : centerLabel}
                </text>
            </svg>
            <div className="flex flex-col gap-2 text-sm min-w-0">
                {total === 0 ? (
                    <p className="text-xs text-neutral-500 dark:text-[#8A8A8A]">{emptyText}</p>
                ) : (
                    slices
                        .filter((s) => s.value > 0)
                        .map((s, i) => (
                            <div key={s.label} className="rk-rise flex items-center gap-2 min-w-0" style={stagger(i + 2, 90)}>
                                <span className="w-3 h-3 shrink-0 rounded" style={{ background: s.color }} />
                                <span className="truncate text-neutral-700 dark:text-neutral-300">{s.label}</span>
                                <span className="font-bold text-neutral-950 dark:text-white">
                                    <CountUp value={s.value} />
                                </span>
                            </div>
                        ))
                )}
            </div>
        </div>
    );
};

// ---- Bars ------------------------------------------------------------------

export const StackedBars: React.FC<{
    rows: { label: string; parts: { label: string; value: number; color: string }[] }[];
    onPick?: (index: number) => void;
}> = ({ rows, onPick }) => {
    const max = Math.max(1, ...rows.map((row) => row.parts.reduce((sum, p) => sum + p.value, 0)));
    const [ref, inView] = useInView<HTMLDivElement>();
    const { grown, settled } = useGrow(inView);
    if (rows.length === 0) return <p className="text-xs text-neutral-500">No listings yet.</p>;
    return (
        <div ref={ref} className="space-y-3">
            {rows.map((row, index) => {
                const total = row.parts.reduce((sum, p) => sum + p.value, 0);
                const inner = (
                    <>
                        <div className="flex justify-between gap-2 text-xs">
                            <span className="font-semibold text-neutral-900 dark:text-white truncate">{row.label}</span>
                            <span className="text-neutral-500 dark:text-[#A3A3A3] shrink-0">
                                <CountUp value={total} />
                            </span>
                        </div>
                        <div className="flex h-3 rounded-full overflow-hidden bg-neutral-100 dark:bg-neutral-800 mt-1.5">
                            {row.parts.map((p) => (
                                <div
                                    key={p.label}
                                    style={{
                                        width: grown ? `${(p.value / max) * 100}%` : '0%',
                                        background: p.color,
                                        transition: move('width', 800, settled ? 0 : index * 70),
                                    }}
                                />
                            ))}
                        </div>
                    </>
                );
                return onPick ? (
                    <button key={row.label + index} type="button" onClick={() => onPick(index)} className="block w-full text-left cursor-pointer">
                        {inner}
                    </button>
                ) : (
                    <div key={row.label + index}>{inner}</div>
                );
            })}
        </div>
    );
};

export const Funnel: React.FC<{ steps: { label: string; value: number; color: string }[] }> = ({ steps }) => {
    const first = Math.max(1, steps[0]?.value ?? 1);
    const [ref, inView] = useInView<HTMLDivElement>();
    const { grown, settled } = useGrow(inView);
    return (
        <div ref={ref} className="space-y-2.5">
            {steps.map((step, index) => (
                <div key={step.label} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 text-xs text-neutral-500 dark:text-[#A3A3A3]">{step.label}</span>
                    <div className="flex-1 h-7 rounded-lg bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                        <div
                            className="h-7 rounded-lg flex items-center px-2.5 text-xs font-bold text-white min-w-[2rem]"
                            style={{
                                width: grown ? `${Math.min(100, Math.max(8, (step.value / first) * 100))}%` : '0%',
                                background: step.color,
                                transition: move('width', 900, settled ? 0 : index * 140),
                            }}
                        >
                            <CountUp value={step.value} />
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MIN_VIEWS_FOR_PATTERN = 5;

export const WeekBars: React.FC<{ values: number[]; color: string }> = ({ values, color }) => {
    const max = Math.max(1, ...values);
    const best = values.indexOf(Math.max(...values));
    // Only name a busiest day when there is enough data and one clear winner.
    const sorted = [...values].sort((a, b) => b - a);
    const total = values.reduce((sum, v) => sum + v, 0);
    const any = total >= MIN_VIEWS_FOR_PATTERN && sorted[0] > sorted[1];
    const [ref, inView] = useInView<HTMLDivElement>();
    const { grown, settled } = useGrow(inView);
    return (
        <div ref={ref} className="space-y-2">
            <div className="flex items-end gap-2 h-36 border-b border-neutral-200 dark:border-neutral-800">
                {values.map((value, i) => (
                    <div key={WEEKDAYS[i]} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                        <span className="text-[10px] text-neutral-500">{value > 0 ? <CountUp value={value} /> : ''}</span>
                        <div
                            className="w-full rounded-t-md"
                            style={{
                                height: grown ? `${(value / max) * 100}%` : '0%',
                                background: color,
                                opacity: any && i === best ? 1 : 0.45,
                                transition: move('height', 800, settled ? 0 : i * 70),
                            }}
                        />
                    </div>
                ))}
            </div>
            <div className="flex gap-2 text-[11px] text-neutral-500 dark:text-[#A3A3A3] text-center">
                {WEEKDAYS.map((d) => (
                    <span key={d} className="flex-1">{d}</span>
                ))}
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-[#A3A3A3]">
                {any ? `${WEEKDAYS[best]} is your busiest day. Share your link the evening before.` : 'Not enough views yet to show a pattern.'}
            </p>
        </div>
    );
};

export const PairBars: React.FC<{
    items: { label: string; before: number; now: number }[];
    color: string;
}> = ({ items, color }) => {
    const max = Math.max(1, ...items.flatMap((i) => [i.before, i.now]));
    const [ref, inView] = useInView<HTMLDivElement>();
    const { grown, settled } = useGrow(inView);
    return (
        <div ref={ref} className="space-y-3">
            <div className="flex items-end justify-around gap-3 h-36 border-b border-neutral-200 dark:border-neutral-800">
                {items.map((item, index) => (
                    <div key={item.label} className="flex items-end gap-1.5 h-full">
                        <div
                            className="w-5 rounded-t-md"
                            style={{ height: grown ? `${(item.before / max) * 100}%` : '0%', background: COLORS.sand, transition: move('height', 800, settled ? 0 : index * 120) }}
                            title={`Last month: ${item.before}`}
                        />
                        <div
                            className="w-5 rounded-t-md"
                            style={{ height: grown ? `${(item.now / max) * 100}%` : '0%', background: color, transition: move('height', 800, settled ? 0 : index * 120 + 80) }}
                            title={`This month: ${item.now}`}
                        />
                    </div>
                ))}
            </div>
            <div className="flex justify-around gap-3 text-center text-[11px] text-neutral-500 dark:text-[#A3A3A3]">
                {items.map((item) => (
                    <span key={item.label}>
                        {item.label}
                        <br />
                        <b className="text-neutral-900 dark:text-white">
                            <CountUp value={item.before} /> → <CountUp value={item.now} />
                        </b>
                    </span>
                ))}
            </div>
            <Legend items={[{ label: 'Last month', color: COLORS.sand }, { label: 'This month', color }]} />
        </div>
    );
};

export const Ring: React.FC<{ percent: number; color: string }> = ({ percent, color }) => {
    const r = 52;
    const c = 2 * Math.PI * r;
    const [ref, inView] = useInView<SVGSVGElement>();
    const { grown } = useGrow(inView);
    const shown = useCountUp(percent, 1100, inView);
    return (
        <svg ref={ref} width="130" height="130" viewBox="0 0 130 130" role="img" aria-label={`Listing strength ${percent}%`}>
            <circle cx="65" cy="65" r={r} fill="none" stroke="currentColor" className="text-neutral-100 dark:text-neutral-800" strokeWidth="14" />
            <circle
                cx="65"
                cy="65"
                r={r}
                fill="none"
                stroke={color}
                strokeWidth="14"
                strokeLinecap="round"
                transform="rotate(-90 65 65)"
                style={{ strokeDasharray: `${grown ? (percent / 100) * c : 0} ${c}`, transition: move('stroke-dasharray', 1100) }}
            />
            <text x="65" y="72" textAnchor="middle" fontSize="26" fontWeight="800" className="fill-neutral-950 dark:fill-white">
                {shown}%
            </text>
        </svg>
    );
};

// ---- BnB calendar (five weeks from today) ----------------------------------

export type NightStatus = 'booked' | 'requested' | 'free' | 'closed';

export const CalendarStrip: React.FC<{ start: string; statuses: NightStatus[] }> = ({ start, statuses }) => {
    const startMs = Date.parse(`${start}T00:00:00Z`);
    const lead = Number.isNaN(startMs) ? 0 : (new Date(startMs).getUTCDay() + 6) % 7;
    const style: Record<NightStatus, string> = {
        booked: 'bg-[#2563EB] text-white',
        requested: 'bg-[#E8A33D] text-[#1E1A16]',
        free: 'bg-white dark:bg-[#1B1B1B] text-neutral-900 dark:text-white border border-neutral-200 dark:border-neutral-700',
        closed: 'bg-neutral-100 dark:bg-neutral-900 text-neutral-400',
    };
    const counts = statuses.reduce(
        (acc, s) => ({ ...acc, [s]: acc[s] + 1 }),
        { booked: 0, requested: 0, free: 0, closed: 0 } as Record<NightStatus, number>
    );
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold text-neutral-400">
                {WEEKDAYS.map((d) => (
                    <span key={d}>{d.toUpperCase()}</span>
                ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: lead }).map((_, i) => (
                    <span key={`lead-${i}`} />
                ))}
                {statuses.map((status, i) => {
                    const date = new Date(startMs + i * 24 * 60 * 60 * 1000);
                    return (
                        <div
                            key={i}
                            title={`${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}: ${status}`}
                            className={`rk-pop h-9 rounded-lg flex items-center justify-center text-xs font-bold ${style[status]}`}
                            style={stagger(i, 18)}
                        >
                            {date.getUTCDate()}
                        </div>
                    );
                })}
            </div>
            <Legend
                items={[
                    { label: 'Booked', count: counts.booked, color: '#2563EB' },
                    { label: 'Requested', count: counts.requested, color: '#E8A33D' },
                    { label: 'Free', count: counts.free, color: '#E5E5E5' },
                ]}
            />
        </div>
    );
};