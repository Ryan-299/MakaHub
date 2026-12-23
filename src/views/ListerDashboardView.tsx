import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Key,
  Eye,
  MessageSquare,
  PlusCircle,
  ArrowRight,
  Phone,
  Sun,
  Moon,
  House,
  BedDouble,
  CalendarDays,
  Clock,
  Share2,
  ExternalLink,
  Wallet,
  Percent,
  Lightbulb,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { useListerDashboardTour } from '../components/useListerTours';
import { shareListing } from '../utils/shareListing';
import { usePushStatus } from '../utils/pushNotifications';
import { BookingDetailsSheet } from '../components/BookingDetailsSheet';
import type { PropertyListing } from '../types';
import {
  COLORS,
  Card,
  StatTile,
  LineChart,
  Donut,
  StackedBars,
  Funnel,
  WeekBars,
  PairBars,
  Ring,
  CalendarStrip,
  trend,
  MIN_VIEWS_FOR_PATTERN,
  CountUp,
  DashboardMotionStyles,
  Reveal,
  stagger,
} from '../components/dashboard/DashboardCharts';

// ---------------------------------------------------------------------------
// Lister dashboard: "All listings" plus a view for each listing, for rentals
// (bronze) and BnBs (blue). The numbers come from convex/dashboard.ts and
// update live, so nobody needs to refresh.
// ---------------------------------------------------------------------------

// Counts up from the last value, so live updates move smoothly.
const AnimatedCount: React.FC<{ value: number; duration?: number }> = ({ value, duration = 1200 }) => (
  <CountUp value={Math.max(0, Number(value) || 0)} duration={duration} />
);

const ksh = (amount: number) => `KSh ${Math.round(amount).toLocaleString('en-US')}`;
const sumArrays = (arrays: number[][], length: number) =>
  Array.from({ length }, (_, i) => arrays.reduce((sum, a) => sum + (a[i] ?? 0), 0));
const monthShort = (date: string) => {
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).toUpperCase();
};
const formatDay = (date: string) => {
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(ms)
    ? date
    : new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

type Overview = NonNullable<ReturnType<typeof useOverview>>;
type ListingStats = Overview['listings'][number];
const useOverview = () => useQuery(api.dashboard.listerOverview);

const REQUEST_STATUSES = ['pending', 'suggested', 'accepted', 'declined', 'expired', 'cancelled'] as const;
type RequestCounts = Record<(typeof REQUEST_STATUSES)[number], number>;

type Tip = {
  title: string;
  note: string;
  tone: 'red' | 'amber' | 'green' | 'blue';
  onClick?: () => void;
  /** The listings this tip is about, shown as chips (All listings view). */
  items?: { label: string; onClick: () => void }[];
};
const MAX_CHIPS = 6;

/** A general rule that helps listings get seen, with how this lister is doing on it. */
type Rule = { title: string; hint: string; status: string; state: 'done' | 'todo' | 'neutral'; onClick?: () => void };
const ruleDot: Record<Rule['state'], string> = { done: COLORS.green, todo: COLORS.amber, neutral: COLORS.grey };

const tipStyle: Record<Tip['tone'], { bg: string; dot: string }> = {
  red: { bg: 'bg-red-50 dark:bg-red-950/30', dot: COLORS.red },
  amber: { bg: 'bg-amber-50 dark:bg-amber-950/30', dot: COLORS.amber },
  green: { bg: 'bg-emerald-50 dark:bg-emerald-950/30', dot: COLORS.green },
  blue: { bg: 'bg-blue-50 dark:bg-blue-950/30', dot: COLORS.blue },
};

const TipsCard: React.FC<{ tips: Tip[]; rules: Rule[]; guests: boolean }> = ({ tips, rules, guests }) => (
  <Card>
    <div className="flex items-center gap-2.5">
      <span className="w-9 h-9 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-300 flex items-center justify-center">
        <Lightbulb className="w-5 h-5" />
      </span>
      <h2 className="text-base font-bold text-neutral-950 dark:text-[#F5F5F5]">Tips</h2>
    </div>
    {tips.length > 0 && (
      <div className="space-y-2.5 mb-4">
        {tips.slice(0, 3).map((tip, tipIndex) => {
          const inner = (
            <>
              <span className="mt-1.5 w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: tipStyle[tip.tone].dot }} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-neutral-950 dark:text-[#F5F5F5]">{tip.title}</span>
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">{tip.note}</span>
                {tip.items && tip.items.length > 0 && (
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {tip.items.slice(0, MAX_CHIPS).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.onClick}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/80 dark:bg-black/30 border border-black/10 dark:border-white/10 text-neutral-800 dark:text-neutral-200 hover:bg-white dark:hover:bg-black/50 cursor-pointer"
                      >
                        {item.label}
                      </button>
                    ))}
                    {tip.items.length > MAX_CHIPS && (
                      <span className="text-[11px] px-1 py-1 text-neutral-500">+{tip.items.length - MAX_CHIPS} more</span>
                    )}
                  </span>
                )}
              </span>
            </>
          );
          const className = `rk-rise w-full text-left flex gap-3 items-start rounded-xl p-3 ${tipStyle[tip.tone].bg}`;
          return tip.onClick ? (
            <button key={tip.title} type="button" onClick={tip.onClick} className={`${className} cursor-pointer`} style={stagger(tipIndex + 1, 80)}>
              {inner}
            </button>
          ) : (
            <div key={tip.title} className={className} style={stagger(tipIndex + 1, 80)}>
              {inner}
            </div>
          );
        })}
      </div>
    )}
    <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200 -mb-2">
      {guests ? 'Little things guests love' : 'Little things tenants love'}
    </p>
    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
      {rules.map((rule, ruleIndex) => {
        const inner = (
          <>
            <span
              className="mt-0.5 w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
              style={{ background: ruleDot[rule.state] }}
            >
              {rule.state === 'done' ? '✓' : rule.state === 'todo' ? '!' : '·'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-neutral-950 dark:text-[#F5F5F5]">{rule.title}</span>
              <span className="block text-xs text-neutral-600 dark:text-neutral-400">{rule.hint}</span>
              <span className={`block text-xs font-semibold mt-0.5 ${rule.state === 'todo' ? 'text-amber-700 dark:text-amber-300' : 'text-neutral-500 dark:text-[#A3A3A3]'}`}>
                {rule.status}
              </span>
            </span>
          </>
        );
        return (
          <li key={rule.title} className="rk-rise" style={stagger(ruleIndex + 2, 70)}>
            {rule.onClick ? (
              <button type="button" onClick={rule.onClick} className="w-full text-left flex gap-3 items-start py-2.5 cursor-pointer hover:opacity-80">
                {inner}
              </button>
            ) : (
              <div className="flex gap-3 items-start py-2.5">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  </Card>
);

/** How complete a listing is (things that bring more views and calls). */
const listingChecks = (p: PropertyListing, isBnb: boolean) => {
  const photos = p.images?.length ?? 0;
  const checks = [
    { label: 'Cover photo added', ok: Boolean(p.coverPhoto || photos > 0) },
    { label: photos >= 6 ? `${photos} photos` : `At least 6 photos (you have ${photos})`, ok: photos >= 6 },
    { label: 'Description of 100+ characters', ok: (p.description?.trim().length ?? 0) >= 100 },
    { label: 'House tour video', ok: Boolean(p.video) },
    { label: '3 or more amenities', ok: (p.amenities?.length ?? 0) >= 3 },
    isBnb
      ? { label: 'Check-in time set', ok: Boolean(p.bnb?.checkInTime) }
      : { label: 'Rent and deposit filled in', ok: p.monthlyRent > 0 },
  ];
  const passed = checks.filter((c) => c.ok).length;
  return { checks, percent: Math.round((passed / checks.length) * 100), photos };
};

export const ListerDashboardView: React.FC = () => {
  const {
    currentUser,
    listerListings = [],
    setCurrentView,
    setSelectedPropertyId,
    setTargetEnquiryId,
    setListerListingsFilter,
    resolvedTheme,
    toggleTheme,
  } = useApp();

  const isDark = resolvedTheme === 'dark';
  // Which dashboard: the profile role decides (BnB Host -> BnBs). Listers who
  // own both rentals and BnBs also get a Rentals | BnBs switch.
  const roleIsBnbHost = currentUser?.listerSubtype === 'BnB Host';
  const hasBnbs = listerListings.some((p) => p.type === 'BnB');
  const hasRentals = listerListings.some((p) => p.type !== 'BnB');
  const showSideSwitch = hasBnbs && hasRentals;

  const [dashboardSide, setDashboardSide] = useState<'rentals' | 'bnbs'>(roleIsBnbHost ? 'bnbs' : 'rentals');
  useEffect(() => {
    setDashboardSide(roleIsBnbHost ? 'bnbs' : 'rentals');
  }, [roleIsBnbHost]);

  const isBnbHost = showSideSwitch ? dashboardSide === 'bnbs' : roleIsBnbHost;
  const accent = isBnbHost ? COLORS.blue : COLORS.bronze;

  useListerDashboardTour(Boolean(currentUser), isBnbHost);

  // "all" or one listing's id
  const [selected, setSelected] = useState<string>('all');
  useEffect(() => setSelected('all'), [isBnbHost]);

  const overview = useOverview();
  // Is this phone getting pop-ups? (for the notifications tip)
  const registerPushDevice = useMutation(api.pushSubscriptions.register);
  const push = usePushStatus(registerPushDevice);

  // BnB: find a booking by reference or guest name, and open its details.
  const [bookingSearch, setBookingSearch] = useState('');
  const [showAllStays, setShowAllStays] = useState(false);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const searching = bookingSearch.trim().length >= 2;
  const searchResults = useQuery(api.requests.findBookings, searching ? { search: bookingSearch.trim() } : 'skip');
  const statsById = useMemo(
    () => new Map((overview?.listings ?? []).map((row) => [row.propertyId, row])),
    [overview]
  );

  const sideListings = useMemo(
    () => listerListings.filter((p) => (isBnbHost ? p.type === 'BnB' : p.type !== 'BnB')),
    [listerListings, isBnbHost]
  );
  const activeListings = useMemo(() => sideListings.filter((p) => p.status === 'Approved'), [sideListings]);
  // With only one live listing, the dashboard is always about that listing.
  const selectedListing =
    activeListings.length === 1
      ? activeListings[0]
      : activeListings.find((p) => String(p.id) === selected) ?? null;
  const shown = selectedListing ? [selectedListing] : activeListings;
  const shownStats = shown
    .map((p) => statsById.get(String(p.id)))
    .filter((row): row is ListingStats => Boolean(row));

  const days = overview?.days ?? [];
  const total = (pick: (row: ListingStats) => number) => shownStats.reduce((sum, row) => sum + pick(row), 0);
  const savesOf = (p: PropertyListing) => Number((p as { saveCount?: number }).saveCount ?? 0);
  const totalSaves = shown.reduce((sum, p) => sum + savesOf(p), 0);
  const nameOf = (id: string) => activeListings.find((p) => String(p.id) === id)?.name ?? 'Listing';

  const views = { now: total((r) => r.viewsThisMonth), before: total((r) => r.viewsLastMonth) };
  const calls = { now: total((r) => r.callsThisMonth), before: total((r) => r.callsLastMonth) };
  const enquiries = { now: total((r) => r.enquiriesThisMonth), before: total((r) => r.enquiriesLastMonth) };
  const requestCounts: RequestCounts = { pending: 0, suggested: 0, accepted: 0, declined: 0, expired: 0, cancelled: 0 };
  for (const r of shownStats) {
    for (const key of REQUEST_STATUSES) requestCounts[key] += Number(r.requestCounts?.[key] ?? 0);
  }
  const requestsThisMonth: number = REQUEST_STATUSES.reduce((sum: number, key) => sum + requestCounts[key], 0);
  const replied = shownStats.filter((r) => r.replyHours !== null);
  const replyHours = replied.length
    ? Math.round(
      (replied.reduce((sum, r) => sum + (r.replyHours as number) * r.replyCount, 0) /
        replied.reduce((sum, r) => sum + r.replyCount, 0)) *
      10
    ) / 10
    : null;

  const daily = {
    views: sumArrays(shownStats.map((r) => r.daily.views), days.length),
    calls: sumArrays(shownStats.map((r) => r.daily.calls), days.length),
    enquiries: sumArrays(shownStats.map((r) => r.daily.enquiries), days.length),
  };
  const weekday = sumArrays(shownStats.map((r) => r.weekday), 7);

  // BnB totals (next 30 days)
  const bnbRows = shownStats.filter((r) => r.bnb);
  const nightsBooked = bnbRows.reduce((sum, r) => sum + (r.bnb?.nightsBooked ?? 0), 0);
  const nightsOpen = bnbRows.reduce((sum, r) => sum + (r.bnb?.nightsOpen ?? 0), 0);
  const occupancy = nightsBooked + nightsOpen > 0 ? Math.round((nightsBooked / (nightsBooked + nightsOpen)) * 100) : 0;
  const earnings = bnbRows.reduce((sum, r) => sum + (r.bnb?.estEarnings ?? 0), 0);
  const stays = (overview?.upcomingStays ?? []).filter((s) => shown.some((p) => String(p.id) === s.propertyId));

  const totalVacancies = shown.filter((p) => p.type !== 'BnB').reduce((sum, p) => sum + (Number(p.vacancies) || 0), 0);

  const goToMessages = (enquiryId?: string | null) => {
    setTargetEnquiryId(enquiryId ?? null);
    setCurrentView('lister-enquiries');
  };
  const openListing = (p: PropertyListing) => {
    setSelectedPropertyId(p.id);
    setCurrentView('property-detail');
  };

  // ---- Tips ----------------------------------------------------------------
  const tips: Tip[] = [];
  const waiting = requestCounts.pending;
  if (waiting > 0) {
    tips.push({
      title: `${waiting} ${isBnbHost ? 'booking' : 'viewing'} ${waiting === 1 ? 'request is' : 'requests are'} waiting for you`,
      note: 'Reply within 48 hours or they close. Tap to open your messages.',
      tone: 'amber',
      onClick: () => goToMessages(null),
    });
  }
  // One tip per kind of fix, so the same advice never repeats. In the
  // "All listings" view the listings it applies to show as chips; tapping a
  // chip opens that listing's own dashboard with its checklist.
  type Found = { p: PropertyListing; single: string; chip?: string };
  const noun = isBnbHost ? 'BnB' : 'listing';
  const many = shown.length > 1;
  const group = (found: Found[], several: (n: number) => string, note: string, tone: Tip['tone']) => {
    if (found.length === 0) return;
    if (!many) {
      tips.push({ title: found[0].single, note, tone });
      return;
    }
    tips.push({
      title: several(found.length),
      note,
      tone,
      items: found.map((f) => ({
        label: f.chip ? `${f.p.name} · ${f.chip}` : f.p.name,
        onClick: () => setSelected(String(f.p.id)),
      })),
    });
  };
  const plural = (n: number, one: string, more: string) => (n === 1 ? `1 ${noun} ${one}` : `${n} ${noun}s ${more}`);

  const paused: Found[] = [];
  const ending: Found[] = [];
  const quietAsk: Found[] = [];
  const viewsUp: Found[] = [];
  let withPhotos = 0;
  let withAmenities = 0;
  let withVideo = 0;
  let calendarOpen = 0;
  for (const p of shown) {
    const row = statsById.get(String(p.id));
    if (!row) continue;
    const { checks, photos } = listingChecks(p, isBnbHost);
    const ok = (label: string) => checks.find((c) => c.label === label)?.ok ?? true;
    if (photos >= 6) withPhotos++;
    if (ok('3 or more amenities')) withAmenities++;
    if (ok('House tour video')) withVideo++;
    if (isBnbHost && p.bnb && !p.bnb.accepting) paused.push({ p, single: 'Bookings are paused' });
    const openEnded = Boolean((p.bnb as { openEnded?: boolean } | undefined)?.openEnded);
    const daysLeft = row.bnb?.periodEnd
      ? Math.round((Date.parse(`${row.bnb.periodEnd}T00:00:00Z`) - Date.parse(`${overview?.today}T00:00:00Z`)) / 86400000)
      : -1;
    if (isBnbHost && p.bnb?.accepting && (openEnded || daysLeft >= 30)) calendarOpen++;
    if (isBnbHost && row.bnb?.periodEnd && !openEnded) {
      if (daysLeft >= 0 && daysLeft <= 7) {
        ending.push({ p, single: `Your dates end ${formatDay(row.bnb.periodEnd)}`, chip: `ends ${formatDay(row.bnb.periodEnd)}` });
      }
    }
    if (row.viewsThisMonth >= 5 && row.enquiriesThisMonth === 0 && row.callsThisMonth === 0) {
      quietAsk.push({ p, single: "People look but don't ask", chip: `${row.viewsThisMonth} views` });
    }
    if (row.viewsLastMonth > 0 && row.viewsThisMonth > row.viewsLastMonth) {
      viewsUp.push({ p, single: 'Views are up', chip: `+${row.viewsThisMonth - row.viewsLastMonth}` });
    }
  }
  group(paused, (n) => `${n} ${n === 1 ? 'BnB is' : 'BnBs are'} paused`, "Guests can't request a stay until you turn bookings back on.", 'red');
  group(ending, (n) => `${n} ${n === 1 ? 'BnB' : 'BnBs'}: dates end within a week`, 'Extend your dates so guests can keep booking.', 'amber');
  group(quietAsk, (n) => plural(n, "gets views but no enquiries", "get views but no enquiries"), 'Check that the price, cover photo and description are clear.', 'blue');
  group(viewsUp, (n) => `Views are up on ${n} ${n === 1 ? noun : `${noun}s`}`, 'More people opened them this month than last month.', 'green');
  const busiest = weekday.indexOf(Math.max(...weekday));
  const weekendViews = weekday[4] + weekday[5] + weekday[6];
  const weekViews = weekday.reduce((sum, v) => sum + v, 0);
  if (isBnbHost && weekViews >= MIN_VIEWS_FOR_PATTERN && busiest >= 4 && weekendViews > weekViews / 2) {
    tips.push({ title: 'Weekends are your busiest', note: 'Most guests look from Friday. Keep weekends open.', tone: 'blue' });
  }

  // ---- Tips: friendly general rules, with this lister's progress
  const listingsCount = shown.length;
  const progress = (done: number): Pick<Rule, 'status' | 'state'> =>
    listingsCount === 1
      ? { status: done === 1 ? 'Done. Nice!' : 'Not yet', state: done === 1 ? 'done' : 'todo' }
      : {
        status: done === listingsCount ? `All ${listingsCount} ${noun}s done. Well done!` : `${done} of ${listingsCount} ${noun}s done`,
        state: done === listingsCount ? 'done' : 'todo',
      };
  const toListings = () => setCurrentView('my-listings');
  const replyText = replyHours === null ? '' : replyHours < 1 ? 'under an hour' : `${replyHours} ${replyHours === 1 ? 'hour' : 'hours'}`;
  const rules: Rule[] = [
    {
      title: 'Show it off with at least 6 sharp photos',
      hint: isBnbHost
        ? 'The bedroom, bathroom, toilet and the view. Bright daylight works best.'
        : 'The living room, bedroom, bathroom and toilet. Bright daylight works best.',
      ...progress(withPhotos),
      onClick: toListings,
    },
    {
      title: 'Add one short, clear house tour video',
      hint: "It's the next best thing to visiting in person.",
      ...progress(withVideo),
      onClick: toListings,
    },
    {
      title: isBnbHost ? "Tell guests what's waiting for them" : 'Tell tenants what comes with the house',
      hint: isBnbHost
        ? 'Wi-Fi, parking, a hot shower, TV: the extras that make a stay comfortable.'
        : 'Water, parking, security, Wi-Fi: the little things that make life easy.',
      ...progress(withAmenities),
      onClick: toListings,
    },
    ...(push.status === 'checking' || push.status === 'unsupported'
      ? []
      : [
        {
          title: 'Turn on notifications on this phone',
          hint: isBnbHost
            ? 'So you hear about stay requests the moment they arrive.'
            : 'So you hear about viewing requests the moment they arrive.',
          ...(push.status === 'on'
            ? { status: 'On for this phone. Nice!', state: 'done' as const }
            : push.status === 'blocked'
              ? { status: 'Blocked. Allow notifications for Rentike in your phone settings.', state: 'todo' as const }
              : push.status === 'ios-install'
                ? { status: 'On iPhone, add Rentike to your Home Screen first.', state: 'todo' as const }
                : {
                  status: push.busy ? 'Turning on…' : 'Tap to turn on',
                  state: 'todo' as const,
                  onClick: () => {
                    void push.turnOn();
                  },
                }),
        },
      ]),
    {
      title: isBnbHost ? 'Reply to stay requests quickly' : 'Reply to viewing requests quickly',
      hint: isBnbHost ? 'Guests love a host who answers fast.' : 'A fast answer makes tenants feel welcome.',
      ...(replyHours === null
        ? { status: "We'll show your reply time after your first request.", state: 'neutral' as const }
        : replyHours <= 24
          ? { status: `You usually reply in ${replyText}. Nice!`, state: 'done' as const }
          : { status: `You usually reply in ${replyText}. Try for under a day.`, state: 'todo' as const }),
    },
    isBnbHost
      ? {
        title: 'Keep your calendar open for the next month',
        hint: 'Guests like to plan their trips ahead.',
        ...progress(calendarOpen),
        onClick: toListings,
      }
      : {
        title: 'Keep your vacancies up to date',
        hint: "So nobody travels to see a house that's already taken.",
        status: 'Tap to update',
        state: 'neutral',
        onClick: () => {
          setListerListingsFilter('vacancies');
          setCurrentView('my-listings');
        },
      },
  ];
  // One listing on its own already has the "Listing strength" checklist for
  // photos, video and amenities, so only the habits show here.
  const visibleRules = listingsCount === 1 ? rules.slice(3) : rules;

  // Time-aware greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const loading = overview === undefined;
  const count = (value: number) => (loading ? '—' : <AnimatedCount value={value} />);

  // ---- Sections ------------------------------------------------------------
  const interestChart = (
    <Card title="Interest, last 30 days" subtitle="Counted by Rentike automatically.">
      <LineChart
        days={days}
        series={
          isBnbHost
            ? [
              { label: 'Views', color: COLORS.blue, values: daily.views },
              { label: 'Requests & chats', color: COLORS.green, values: daily.enquiries },
              { label: 'Call taps', color: COLORS.amber, values: daily.calls },
            ]
            : [
              { label: 'Views', color: COLORS.bronze, values: daily.views },
              { label: 'Call taps', color: COLORS.green, values: daily.calls },
              { label: 'Enquiries', color: COLORS.blue, values: daily.enquiries },
            ]
        }
      />
    </Card>
  );

  const funnel = (
    <Card title={isBnbHost ? 'From view to booking' : 'From view to enquiry'} subtitle="This month.">
      <Funnel
        steps={
          isBnbHost
            ? [
              { label: 'Views', value: views.now, color: COLORS.blue },
              { label: 'Stay requests', value: requestsThisMonth, color: COLORS.green },
              { label: 'Booked', value: requestCounts.accepted, color: '#1E1A16' },
            ]
            : [
              { label: 'Views', value: views.now, color: COLORS.bronze },
              { label: 'Call taps', value: calls.now, color: COLORS.green },
              { label: 'Enquiries', value: enquiries.now, color: COLORS.blue },
            ]
        }
      />
    </Card>
  );

  const busiestDays = (
    <Card title="Busiest days" subtitle="Views by day of the week, this month and last.">
      <WeekBars values={weekday} color={accent} />
    </Card>
  );

  const replyCard = (
    <Reveal className={`rounded-2xl p-5 flex flex-col gap-2 justify-center ${isBnbHost ? 'bg-[#1E3A8A] text-[#EEF2FF]' : 'bg-[#1E1A16] text-[#F7F2EA]'}`}>
      <span className="text-[11px] font-bold uppercase tracking-wider opacity-80">You usually reply in</span>
      <span className="font-editorial text-5xl leading-none">
        {replyHours === null ? (
          '—'
        ) : replyHours < 1 ? (
          'under an hour'
        ) : (
          <>
            <CountUp value={replyHours} decimals={Number.isInteger(replyHours) ? 0 : 1} duration={1100} />{' '}
            {replyHours === 1 ? 'hour' : 'hours'}
          </>
        )}
      </span>
      <span className="text-xs opacity-80">
        {replyHours === null
          ? 'Shows once you answer your first request.'
          : 'Fast replies will earn a "Usually responds within a day" badge.'}
      </span>
    </Reveal>
  );

  type StayRow = {
    requestId: string;
    bookingRef: string | null;
    seekerName: string;
    propertyName: string;
    roomName: string | null;
    checkIn: string;
    nights: number;
    guests: number;
    status: string;
    checkedInAt: number | null;
  };
  const stayRow = (stay: StayRow, stayIndex: number) => (
    <button
      key={stay.requestId}
      type="button"
      onClick={() => setDetailsId(stay.requestId)}
      style={stagger(stayIndex + 1, 70)}
      className="rk-rise w-full flex items-center gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 text-left cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#181818]"
    >
      <span className="w-12 shrink-0 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-center py-1">
        <span className="block text-[10px] font-bold text-blue-900 dark:text-blue-300">{monthShort(stay.checkIn)}</span>
        <span className="block text-lg font-extrabold text-blue-900 dark:text-blue-200">{Number(stay.checkIn.slice(8, 10)) || ''}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-neutral-950 dark:text-white truncate">
          {stay.seekerName}
          {shown.length > 1 || searching ? ` · ${stay.propertyName}` : ''}
          {stay.roomName ? ` · ${stay.roomName}` : ''}
        </span>
        <span className="block text-xs text-neutral-500 dark:text-[#A3A3A3] truncate">
          {stay.bookingRef ? `${stay.bookingRef} · ` : ''}
          {stay.guests} {stay.guests === 1 ? 'guest' : 'guests'} · {stay.nights} {stay.nights === 1 ? 'night' : 'nights'}
        </span>
      </span>
      <span
        className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${stay.checkedInAt
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200'
          : stay.status === 'accepted'
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
          }`}
      >
        {stay.checkedInAt ? 'Checked in' : stay.status === 'accepted' ? 'Confirmed' : 'Waiting for you'}
      </span>
    </button>
  );

  const staysCard = (
    <Card title="Upcoming stays" subtitle="Confirmed, and requests waiting for you. Tap one for its details.">
      {/* Find a booking: the guest's reference at the gate, or their name */}
      <label className="flex items-center gap-2 rounded-xl border border-[#E2D3C2] dark:border-neutral-700 bg-white dark:bg-[#111111] px-3 h-11 focus-within:border-[#2563EB]">
        <Search className="w-4 h-4 shrink-0 text-[#2563EB]" />
        <span className="sr-only">Find a booking by reference or guest name</span>
        <input
          type="search"
          value={bookingSearch}
          onChange={(event) => setBookingSearch(event.target.value)}
          placeholder="Find a booking: RNT-… or guest name"
          autoCapitalize="characters"
          className="flex-1 min-w-0 bg-transparent text-sm text-neutral-900 dark:text-[#F5F5F5] placeholder:text-neutral-400 focus:outline-none"
        />
        {searching && searchResults && (
          <span className="shrink-0 text-[11px] text-neutral-500">
            {searchResults.length} {searchResults.length === 1 ? 'match' : 'matches'}
          </span>
        )}
      </label>

      {searching ? (
        searchResults === undefined ? (
          <p className="text-xs text-neutral-500">Searching…</p>
        ) : searchResults.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-[#8A8A8A]">
            No booking found. Check the reference with the guest, or search their name.
          </p>
        ) : (
          <div className="space-y-2">{searchResults.map(stayRow)}</div>
        )
      ) : stays.length === 0 ? (
        <p className="text-xs text-neutral-500 dark:text-[#8A8A8A]">No upcoming stays yet. Booking requests from guests will show here.</p>
      ) : (
        <div className="space-y-2">
          {(showAllStays ? stays : stays.slice(0, 5)).map(stayRow)}
          {stays.length > 5 && (
            <button
              type="button"
              onClick={() => setShowAllStays((all) => !all)}
              className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
            >
              {showAllStays ? 'Show fewer' : `Show all ${stays.length} stays`}
            </button>
          )}
        </div>
      )}

      {detailsId && (
        <BookingDetailsSheet
          requestId={detailsId}
          onClose={() => setDetailsId(null)}
          onOpenChat={(enquiryId) => {
            setDetailsId(null);
            goToMessages(enquiryId);
          }}
        />
      )}
    </Card>
  );

  const listingTable = (
    <Card title={isBnbHost ? 'How each BnB is doing' : 'How each listing is doing'} subtitle="This month. Tap a name to see that listing on its own.">
      <div className="overflow-x-auto -mx-1">
        <table className="w-full min-w-[620px] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-neutral-500 dark:text-[#8A8A8A]">
              <th className="px-2 py-2 font-bold">{isBnbHost ? 'BnB' : 'Listing'}</th>
              <th className="px-2 py-2 font-bold">Views</th>
              <th className="px-2 py-2 font-bold">Saves (all time)</th>
              <th className="px-2 py-2 font-bold">Call taps</th>
              <th className="px-2 py-2 font-bold">{isBnbHost ? 'Requests' : 'Enquiries'}</th>
              <th className="px-2 py-2 font-bold">{isBnbHost ? 'Occupancy (30 days)' : 'Vacancies'}</th>
              <th className="px-2 py-2 font-bold">Trend</th>
            </tr>
          </thead>
          <tbody>
            {activeListings.map((p, rowIndex) => {
              const row = statsById.get(String(p.id));
              const t = trend(row?.viewsThisMonth ?? 0, row?.viewsLastMonth ?? 0);
              return (
                <tr key={p.id} className="rk-rise border-t border-neutral-100 dark:border-neutral-800" style={stagger(rowIndex + 1, 45)}>
                  <td className="px-2 py-3">
                    <button type="button" onClick={() => setSelected(String(p.id))} className="font-semibold text-left hover:underline cursor-pointer" style={{ color: accent }}>
                      {p.name} →
                    </button>
                  </td>
                  <td className="px-2 py-3"><CountUp value={row?.viewsThisMonth ?? 0} /></td>
                  <td className="px-2 py-3"><CountUp value={savesOf(p)} /></td>
                  <td className="px-2 py-3"><CountUp value={row?.callsThisMonth ?? 0} /></td>
                  <td className="px-2 py-3"><CountUp value={isBnbHost ? row?.requestsThisMonth ?? 0 : row?.enquiriesThisMonth ?? 0} /></td>
                  <td className="px-2 py-3">
                    {isBnbHost ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="w-16 h-2 rounded-full bg-blue-100 dark:bg-blue-950 overflow-hidden">
                          <span className="block h-2 bg-[#2563EB] rk-grow-x" style={{ width: `${row?.bnb?.occupancy ?? 0}%` }} />
                        </span>
                        {row?.bnb?.occupancy ?? 0}%
                      </span>
                    ) : (
                      p.vacancies
                    )}
                  </td>
                  <td className="px-2 py-3">
                    <span
                      className={`text-[11px] font-bold px-2 py-1 rounded-full ${t.tone === 'up'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : t.tone === 'down'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                          : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
                        }`}
                    >
                      {t.tone === 'flat' ? 'Same' : t.text.replace(' vs last month', '')}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );

  const strengthCard = selectedListing && (() => {
    const { checks, percent } = listingChecks(selectedListing, isBnbHost);
    return (
      <Card title="Listing strength" subtitle="Stronger listings get more views and calls.">
        <div className="flex flex-wrap items-center gap-5">
          <Ring percent={percent} color={percent >= 70 ? COLORS.green : percent >= 40 ? COLORS.amber : COLORS.red} />
          <ul className="flex-1 min-w-[180px] space-y-1.5 text-xs">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-2">
                <span className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold text-white ${c.ok ? 'bg-emerald-600' : 'bg-amber-500'}`}>
                  {c.ok ? '✓' : '!'}
                </span>
                <span className={c.ok ? 'text-neutral-800 dark:text-neutral-200' : 'text-amber-800 dark:text-amber-300'}>{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </Card>
    );
  })();

  // ---- Page ----------------------------------------------------------------
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[var(--rentike-bg)] pb-24 text-neutral-900 dark:text-[#F5F5F5] font-sans transition-colors duration-200">
      <DashboardMotionStyles />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5 pb-6 border-b border-[#E5DCD0] dark:border-neutral-800">
          <div className="min-w-0 flex flex-col items-start">
            <div className="w-full flex flex-wrap items-center gap-2 mb-3">
              <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                {getGreeting()}, {currentUser?.name || 'there'}
              </span>
              <span className="px-2 py-1 rounded-full bg-[#EBDFD1] dark:bg-[#30271F] text-[#946B46] dark:text-[#C49A6C] text-[9px] font-bold uppercase tracking-wider">
                {currentUser?.listerSubtype || 'Lister'}
              </span>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="sm:hidden ml-auto shrink-0 flex items-center rounded-full p-1 border border-[#E2D3C2] dark:border-neutral-700 bg-[#F7F3EC] dark:bg-[#181818] shadow-[4px_4px_10px_rgba(0,0,0,0.12),-3px_-3px_9px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.6)] transition-colors"
              >
                <span className={`w-8 h-8 rounded-full flex items-center justify-center ${!isDark ? 'bg-white text-neutral-600 shadow-sm' : 'text-neutral-500'}`}>
                  <Sun className="w-4 h-4" />
                </span>
                <span className={`w-8 h-8 rounded-full flex items-center justify-center ${isDark ? 'bg-[#C49A6C] text-white shadow-sm' : 'text-[#B88792]'}`}>
                  <Moon className="w-4 h-4" />
                </span>
              </button>
            </div>

            <h1 className="font-editorial font-semibold text-[34px] sm:text-[42px] lg:text-[48px] leading-[1.05] tracking-tight text-[#111111] dark:text-[#F5F5F5]">
              Your{' '}
              <span style={{ color: isBnbHost ? COLORS.blue : undefined }} className={isBnbHost ? '' : 'text-[var(--rentike-bronze)]'}>
                Dashboard
              </span>
            </h1>

            <p className="mt-2 text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
              {isBnbHost
                ? 'How your BnBs are doing: views, requests, booked nights and earnings.'
                : 'How your listings are doing: views, calls, enquiries and vacancies.'}
            </p>
          </div>

          <div className="w-fit shrink-0">
            <button
              type="button"
              id="btn-lister-add-property-primary"
              onClick={() => setCurrentView('add-property')}
              className="inline-flex items-center justify-center gap-2.5 w-auto px-3 py-2 rounded-xl bg-[#F7F3EC] dark:bg-[#181818] text-[#242424] dark:text-[#F5F1E8] border border-[#E2D3C2] dark:border-[#34302B] shadow-[4px_4px_10px_rgba(0,0,0,0.10),-3px_-3px_8px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.55)] hover:border-[#C49A6C] transition-all duration-200 active:scale-[0.97] cursor-pointer"
            >
              <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-[#EBDFD0] dark:bg-[#352A21] text-[#946B46] dark:text-[#C49A6C]">
                <PlusCircle className="w-4 h-4" />
              </span>
              <span className="text-xs sm:text-sm font-semibold whitespace-nowrap">Add New Listing</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#A67C52] dark:text-[#C49A6C]" />
            </button>
          </div>
        </div>

        {/* Rentals | BnBs switch: only for listers who own both */}
        {showSideSwitch && (
          <div id="tour-dash-switch" role="tablist" aria-label="Dashboard view" className="inline-flex items-center gap-2">
            {([
              { side: 'rentals', label: 'Rentals', Icon: House, active: 'bg-[#242424] text-white shadow-sm' },
              { side: 'bnbs', label: 'BnBs', Icon: BedDouble, active: 'bg-[#2563EB] text-white shadow-sm' },
            ] as const).map(({ side, label, Icon, active }) => {
              const isOn = dashboardSide === side;
              return (
                <button
                  key={side}
                  type="button"
                  role="tab"
                  aria-selected={isOn}
                  onClick={() => setDashboardSide(side)}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${isOn
                    ? active
                    : 'border border-[#E2D3C2] bg-transparent text-[#6B6259] hover:bg-[#F0E8DD] dark:border-[#38312A] dark:text-[#D6C8B7] dark:hover:bg-[#252525]'
                    }`}
                >
                  <Icon className={`h-4 w-4 ${isOn ? 'text-white' : side === 'bnbs' ? 'text-[#2563EB]' : 'text-[#C49A6C]'}`} />
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {/* All listings | one listing */}
        {activeListings.length > 1 && (
          <nav aria-label="Choose a listing" className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {[{ id: 'all', name: isBnbHost ? 'All BnBs' : 'All listings' }, ...activeListings.map((p) => ({ id: String(p.id), name: p.name }))].map((item) => {
              const isOn = selected === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isOn}
                  onClick={() => setSelected(item.id)}
                  className={`shrink-0 h-10 px-4 rounded-full text-sm font-semibold transition-colors cursor-pointer ${isOn
                    ? 'text-white'
                    : 'bg-white dark:bg-[#111111] text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-[#292929]'
                    }`}
                  style={isOn ? { background: accent } : undefined}
                >
                  {item.name}
                </button>
              );
            })}
          </nav>
        )}

        {/* One listing: what it is, and quick actions */}
        {selectedListing && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-[#292929] bg-white dark:bg-[#111111] p-4">
            <div className="min-w-0">
              <p className="text-base font-bold text-neutral-950 dark:text-white truncate">{selectedListing.name}</p>
              <p className="text-xs text-neutral-500 dark:text-[#A3A3A3] truncate">
                {selectedListing.type} · {[selectedListing.location?.estate, selectedListing.location?.county].filter(Boolean).join(', ')} ·{' '}
                {selectedListing.bnb ? `${ksh(selectedListing.bnb.pricePerNight)} a night` : `${ksh(selectedListing.monthlyRent)}/mo`}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void shareListing(selectedListing)} className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-bold text-white cursor-pointer" style={{ background: accent }}>
                <Share2 className="w-4 h-4" /> Share link
              </button>
              <button type="button" onClick={() => openListing(selectedListing)} className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-bold border border-neutral-200 dark:border-neutral-700 cursor-pointer">
                <ExternalLink className="w-4 h-4" /> Open
              </button>
            </div>
          </div>
        )}

        {/* Number tiles */}
        <div id="tour-dash-stats" className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {isBnbHost ? (
            <>
              <StatTile
                label={selectedListing ? 'Views' : 'Active BnBs'}
                value={selectedListing ? count(views.now) : <AnimatedCount value={activeListings.length} />}
                note={selectedListing ? trend(views.now, views.before).text : `${views.now} views this month`}
                tone={selectedListing ? trend(views.now, views.before).tone : 'muted'}
                icon={selectedListing ? <Eye className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                onClick={selectedListing ? undefined : () => { setListerListingsFilter('active'); setCurrentView('my-listings'); }}
              />
              <StatTile label="Nights booked" value={count(nightsBooked)} note={`Next 30 days · ${nightsOpen} still open`} icon={<CalendarDays className="w-4 h-4" />} />
              <StatTile label="Occupancy" value={loading ? '—' : <><AnimatedCount value={occupancy} />%</>} note="Booked nights out of open nights" icon={<Percent className="w-4 h-4" />} />
              <StatTile
                label="Stay requests"
                value={count(requestsThisMonth)}
                note={requestCounts.pending > 0 ? `${requestCounts.pending} waiting for you` : 'This month'}
                tone={requestCounts.pending > 0 ? 'down' : 'muted'}
                icon={<MessageSquare className="w-4 h-4" />}
                onClick={() => goToMessages(null)}
              />
              <StatTile label="Est. earnings (KSh)" value={count(earnings)} note="Booked nights × price, next 30 days" icon={<Wallet className="w-4 h-4" />} />
            </>
          ) : (
            <>
              <StatTile
                id="lister-stat-active-listings"
                label={selectedListing ? 'Saves' : 'Active listings'}
                value={<AnimatedCount value={selectedListing ? totalSaves : activeListings.length} />}
                note={selectedListing ? 'People who saved it (all time)' : `${new Set(activeListings.map((p) => p.location?.county).filter(Boolean)).size} ${new Set(activeListings.map((p) => p.location?.county).filter(Boolean)).size === 1 ? 'county' : 'counties'}`}
                icon={<Building2 className="w-4 h-4" />}
                onClick={selectedListing ? undefined : () => { setListerListingsFilter('active'); setCurrentView('my-listings'); }}
              />
              <StatTile
                id="lister-stat-total-vacancies"
                label="Vacancies"
                value={<AnimatedCount value={totalVacancies} />}
                note="Available for rent"
                tone="up"
                icon={<Key className="w-4 h-4" />}
                onClick={() => { setListerListingsFilter('vacancies'); setCurrentView('my-listings'); }}
              />
              <StatTile id="lister-stat-views-month" label="Views" value={count(views.now)} note={trend(views.now, views.before).text} tone={trend(views.now, views.before).tone} icon={<Eye className="w-4 h-4" />} />
              <StatTile label="Call taps" value={count(calls.now)} note={trend(calls.now, calls.before).text} tone={trend(calls.now, calls.before).tone} icon={<Phone className="w-4 h-4" />} />
              <StatTile
                id="lister-stat-seeker-enquiries"
                label="Enquiries"
                value={count(enquiries.now)}
                note={requestCounts.pending > 0 ? `${requestCounts.pending} viewing ${requestCounts.pending === 1 ? 'request' : 'requests'} waiting` : trend(enquiries.now, enquiries.before).text}
                tone={requestCounts.pending > 0 ? 'down' : trend(enquiries.now, enquiries.before).tone}
                icon={<MessageSquare className="w-4 h-4" />}
                onClick={() => goToMessages(null)}
              />
            </>
          )}
        </div>

        {activeListings.length === 0 ? (
          <Card title={isBnbHost ? 'No live BnBs yet' : 'No live listings yet'}>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Once a listing is approved, its views, calls and enquiries show up here.
            </p>
          </Card>
        ) : isBnbHost ? (
          selectedListing ? (
            // ---- One BnB
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card title="Next five weeks" subtitle="Booked nights include dates you blocked yourself.">
                  {statsById.get(String(selectedListing.id))?.bnb ? (
                    <CalendarStrip
                      start={statsById.get(String(selectedListing.id))!.bnb!.calendarStart}
                      statuses={statsById.get(String(selectedListing.id))!.bnb!.calendar}
                    />
                  ) : (
                    <p className="text-xs text-neutral-500">The calendar shows once the dates are set.</p>
                  )}
                </Card>
                {busiestDays}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {staysCard}
                <TipsCard tips={tips} rules={visibleRules} guests={isBnbHost} />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {interestChart}
                {funnel}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {strengthCard}
                {replyCard}
              </div>
            </>
          ) : (
            // ---- All BnBs
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card title="Stay requests this month" subtitle="What happened to the requests you received.">
                  <Donut
                    centerLabel="requests"
                    slices={[
                      { label: 'Confirmed', value: requestCounts.accepted, color: COLORS.green },
                      { label: 'Waiting for you', value: requestCounts.pending, color: COLORS.amber },
                      { label: 'New dates suggested', value: requestCounts.suggested, color: COLORS.blue },
                      { label: 'Declined', value: requestCounts.declined, color: COLORS.red },
                      { label: 'Expired or cancelled', value: requestCounts.expired + requestCounts.cancelled, color: COLORS.grey },
                    ]}
                    emptyText="No stay requests yet this month. Share your BnB links to bring guests in."
                  />
                </Card>
                {interestChart}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {staysCard}
                <TipsCard tips={tips} rules={visibleRules} guests={isBnbHost} />
              </div>
              {listingTable}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {funnel}
                <Reveal className="rounded-2xl p-5 bg-[#1E3A8A] text-[#EEF2FF] flex flex-col gap-2 justify-center">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#BFD0FA]">Estimated earnings, next 30 days</span>
                  <span className="font-editorial text-5xl leading-none">
                    KSh <AnimatedCount value={earnings} />
                  </span>
                  <span className="text-xs text-[#C7D2FE]">
                    <CountUp value={nightsBooked} /> booked {nightsBooked === 1 ? 'night' : 'nights'} × your nightly prices. Includes nights you blocked yourself.
                  </span>
                </Reveal>
              </div>
              {replyCard}
            </>
          )
        ) : selectedListing ? (
          // ---- One rental
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {strengthCard}
              {interestChart}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card title="This month vs last month">
                <PairBars
                  color={COLORS.bronze}
                  items={[
                    { label: 'Views', before: views.before, now: views.now },
                    { label: 'Call taps', before: calls.before, now: calls.now },
                    { label: 'Enquiries', before: enquiries.before, now: enquiries.now },
                  ]}
                />
              </Card>
              {busiestDays}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <TipsCard tips={tips} rules={visibleRules} guests={isBnbHost} />
              {funnel}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card title="Viewing requests this month">
                <Donut
                  centerLabel="requests"
                  slices={[
                    { label: 'Confirmed', value: requestCounts.accepted, color: COLORS.green },
                    { label: 'Waiting for you', value: requestCounts.pending, color: COLORS.amber },
                    { label: 'New date suggested', value: requestCounts.suggested, color: COLORS.blue },
                    { label: 'Declined', value: requestCounts.declined, color: COLORS.red },
                    { label: 'Expired or cancelled', value: requestCounts.expired + requestCounts.cancelled, color: COLORS.grey },
                  ]}
                  emptyText="No viewing requests yet this month."
                />
              </Card>
              {replyCard}
            </div>
          </>
        ) : (
          // ---- All rentals
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {interestChart}
              <Card title="Where your views go" subtitle="Views this month, by listing.">
                <Donut
                  centerLabel="views"
                  slices={(() => {
                    const palette = [COLORS.bronze, COLORS.blue, COLORS.green, COLORS.amber];
                    const rows = [...shownStats].sort((a, b) => b.viewsThisMonth - a.viewsThisMonth);
                    const top = rows.slice(0, 4).map((r, i) => ({ label: nameOf(r.propertyId), value: r.viewsThisMonth, color: palette[i] }));
                    const rest = rows.slice(4).reduce((sum, r) => sum + r.viewsThisMonth, 0);
                    return rest > 0 ? [...top, { label: 'Others', value: rest, color: COLORS.grey }] : top;
                  })()}
                  emptyText="No views yet this month. Share your listing links."
                />
              </Card>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card
                title="Enquiries by listing"
                subtitle="This month. Tap one to see it on its own."
                right={
                  <span className="flex gap-3 text-[11px] text-neutral-500">
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: COLORS.green }} />Call taps</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: COLORS.blue }} />Enquiries</span>
                  </span>
                }
              >
                {calls.now + enquiries.now === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-[#8A8A8A]">
                    No call taps or enquiries yet this month. They show here per listing as they come in.
                  </p>
                ) : (
                  <StackedBars
                    rows={activeListings.map((p) => {
                      const row = statsById.get(String(p.id));
                      return {
                        label: p.name,
                        parts: [
                          { label: 'Call taps', value: row?.callsThisMonth ?? 0, color: COLORS.green },
                          { label: 'Enquiries', value: row?.enquiriesThisMonth ?? 0, color: COLORS.blue },
                        ],
                      };
                    })}
                    onPick={(index) => setSelected(String(activeListings[index].id))}
                  />
                )}
              </Card>
              <TipsCard tips={tips} rules={visibleRules} guests={isBnbHost} />
            </div>
            {listingTable}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {funnel}
              {busiestDays}
            </div>
            {replyCard}
          </>
        )}

        <p className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-[#8A8A8A]">
          <Clock className="w-3.5 h-3.5" />
          Views and call taps count each person once per listing per month. Your own visits never count.
        </p>
      </div>
    </div>
  );
};