import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Home,
  Map,
  CalendarCheck,
  Bell,
  User,
  LayoutDashboard,
  Building2,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { openSignInPrompt } from './SignInPrompt';
import { useUnseenSavedCount } from '../utils/savedBadge';

// ---------------------------------------------------------------------------
// Phone bottom bar: five tabs with a bronze circle that slides to the open tab
// inside a curved notch.
//
//   Seeker: Home · Map · Activity · Updates · Profile
//   Host:   Dashboard · Listings · Activity · Updates · Profile
//
// Activity = requests and chats (the Messages inbox for now).
// Updates  = saves, ratings, replies and System.
// Saved homes now live in Profile.
//
// Only transform and opacity animate, so the phone's graphics chip does the
// moving and the page itself is never redrawn.
// ---------------------------------------------------------------------------

const BAR_HEIGHT = 60;
const NOTCH_WIDTH = 92;
const BALL_SIZE = 46;
const NOTCH_DEPTH = 28;

// The bar's top edge dips smoothly under the circle.
const NOTCH_PATH = `M0 0 H12 C24 0 23 ${NOTCH_DEPTH} ${NOTCH_WIDTH / 2} ${NOTCH_DEPTH} C${NOTCH_WIDTH - 23} ${NOTCH_DEPTH} ${NOTCH_WIDTH - 24} 0 ${NOTCH_WIDTH - 12} 0 H${NOTCH_WIDTH} V${BAR_HEIGHT} H0 Z`;
// The same top edge as a line, so the curve shows against dark pages too.
const NOTCH_EDGE = `M0 0.5 H12 C24 0.5 23 ${NOTCH_DEPTH + 0.5} ${NOTCH_WIDTH / 2} ${NOTCH_DEPTH + 0.5} C${NOTCH_WIDTH - 23} ${NOTCH_DEPTH + 0.5} ${NOTCH_WIDTH - 24} 0.5 ${NOTCH_WIDTH - 12} 0.5 H${NOTCH_WIDTH}`;
// Edge colour: warm sand in light mode, soft bronze in dark mode.
const EDGE = 'border-[#DCCBB4] dark:border-[#6B5236]';

const MESSAGE_VIEWS = ['seeker-enquiries', 'my-enquiries', 'lister-enquiries'];

type Tab = {
  key: string;
  label: string;
  Icon: LucideIcon;
  active: boolean;
  badge?: number;
  tour?: string;
  onSelect: () => void;
};

const Badge: React.FC<{ count: number; className: string }> = ({ count, className }) =>
  count > 0 ? (
    <span
      className={`absolute min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center ${className}`}
    >
      {count > 99 ? '99+' : count}
    </span>
  ) : null;

export const MobileNavbar: React.FC = () => {
  const {
    currentView,
    setCurrentView,
    setSelectedPropertyId,
    setTargetEnquiryId,
    messageTab,
    setMessageTab,
    currentUser,
    savedProperties = [],
    seekerEnquiries = [],
    notifications = [],
    listerEnquiries = [],
    filterDrawerOpen,
    isListerMode
  } = useApp();
  const unseenSavedCount = useUnseenSavedCount(savedProperties, currentView);

  // ---- Unread counts (same totals as before, split between Activity and Updates)
  const unreadInboxCount = seekerEnquiries.filter(
    (enq) => !enq.readBySeeker
  ).length;

  const unreadActivityCount = notifications.filter(
    (notification) =>
      notification.type === 'review' &&
      notification.title === 'New Review Reply' &&
      !notification.read
  ).length;
  const unreadSystemCount = notifications.filter(
    (notification) =>
      notification.type === 'system' &&
      !notification.read &&
      !['Listing Submitted', 'Listing Resubmitted'].includes(notification.title)
  ).length;

  const unreadListerInboxCount = listerEnquiries.filter(
    (enq) => !enq.readByLister
  ).length;

  const unreadListerActivityCount = notifications.filter(
    (notification) =>
      (notification.recipientUserId || notification.userId) === currentUser?.id &&
      !notification.read &&
      (
        notification.type === 'activity' ||
        (notification.type === 'review' &&
          ['Property Saved', 'New Property Rating', 'New Property Comment'].includes(notification.title))
      )
  ).length;

  const unreadListerSystemCount = notifications.filter(
    (notification) =>
      (notification.recipientUserId || notification.userId) === currentUser?.id &&
      ['system', 'approval', 'rejection', 'flag'].includes(notification.type) &&
      !notification.read
  ).length;

  const listerOnlySystemUnread = notifications.filter(
    (n) =>
      (n.recipientUserId || n.userId) === currentUser?.id &&
      !n.read &&
      (
        ['approval', 'rejection', 'flag'].includes(n.type) ||
        (n.type === 'system' &&
          ['Listing Submitted', 'Listing Resubmitted'].includes(n.title))
      )
  ).length;

  const seekerActivityBadge = unreadInboxCount + unreadListerInboxCount;
  const seekerUpdatesBadge =
    unreadActivityCount + unreadSystemCount + unreadListerActivityCount + listerOnlySystemUnread;
  const listerActivityBadge = unreadListerInboxCount + unreadInboxCount;
  const listerUpdatesBadge =
    unreadListerActivityCount + unreadListerSystemCount + unreadActivityCount;

  // ---- Measure the bar so the circle lands in the middle of each tab
  const barRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() =>
    typeof window === 'undefined' ? 360 : Math.max(280, window.innerWidth - 20)
  );
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => setWidth(bar.clientWidth || width);
    measure();
    // Animate only after the first placement, so the bar doesn't slide in on load.
    const frame = requestAnimationFrame(() => setReady(true));
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', measure);
      };
    }
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterDrawerOpen, currentView]);

  const hidden =
    filterDrawerOpen || currentView === 'welcome' || currentView === 'login' || currentView === 'signup' || currentView === 'role-selection';

  const inMessages = MESSAGE_VIEWS.includes(currentView);
  const needsSignIn = (reason: string, go: () => void) => () => {
    if (!currentUser) {
      openSignInPrompt(reason);
      return;
    }
    go();
  };

  const openActivity = (view: 'seeker-enquiries' | 'lister-enquiries') => () => {
    setTargetEnquiryId(null);
    setMessageTab('inbox');
    setCurrentView(view);
  };
  const openUpdates = (view: 'seeker-enquiries' | 'lister-enquiries') => () => {
    setTargetEnquiryId(null);
    setMessageTab('activity');
    setCurrentView(view);
  };

  const profileTab: Tab = {
    key: 'profile',
    label: 'Profile',
    Icon: User,
    active: currentView === 'profile' || currentView === 'saved' || currentView === 'my-profile',
    badge: isListerMode ? 0 : unseenSavedCount,
    tour: isListerMode ? undefined : 'nav-saved',
    onSelect: needsSignIn('Sign in to view your account', () => setCurrentView('profile')),
  };

  const tabs: Tab[] = !isListerMode
    ? [
      {
        key: 'home',
        label: 'Home',
        Icon: Home,
        active: currentView === 'tenant-home',
        onSelect: () => setCurrentView('tenant-home'),
      },
      {
        key: 'map',
        label: 'Map',
        Icon: Map,
        active: currentView === 'map-explore',
        tour: 'nav-map',
        onSelect: () => {
          setSelectedPropertyId(null);
          setCurrentView('map-explore');
        },
      },
      {
        key: 'activity',
        label: 'Activity',
        Icon: CalendarCheck,
        active: inMessages && messageTab === 'inbox',
        badge: seekerActivityBadge,
        tour: 'nav-activity',
        onSelect: needsSignIn('Sign in to see your activity', openActivity('seeker-enquiries')),
      },
      {
        key: 'updates',
        label: 'Updates',
        Icon: Bell,
        active: inMessages && messageTab !== 'inbox',
        badge: seekerUpdatesBadge,
        onSelect: needsSignIn('Sign in to see your updates', openUpdates('seeker-enquiries')),
      },
      profileTab,
    ]
    : [
      {
        key: 'dashboard',
        label: 'Dashboard',
        Icon: LayoutDashboard,
        active: currentView === 'lister-dashboard',
        onSelect: () => setCurrentView('lister-dashboard'),
      },
      {
        key: 'listings',
        label: 'Listings',
        Icon: Building2,
        active: currentView === 'my-listings',
        tour: 'nav-listings',
        onSelect: () => setCurrentView('my-listings'),
      },
      {
        key: 'activity',
        label: 'Activity',
        Icon: CalendarCheck,
        active: inMessages && messageTab === 'inbox',
        badge: listerActivityBadge,
        tour: 'nav-lister-messages',
        onSelect: openActivity('lister-enquiries'),
      },
      {
        key: 'updates',
        label: 'Updates',
        Icon: Bell,
        active: inMessages && messageTab !== 'inbox',
        badge: listerUpdatesBadge,
        tour: 'nav-updates',
        onSelect: openUpdates('lister-enquiries'),
      },
      profileTab,
    ];

  // On pages that aren't a tab (a listing, the add form...), the bar goes flat.
  const activeIndex = tabs.findIndex((tab) => tab.active);
  const hasActive = activeIndex >= 0;
  const slot = width / tabs.length;
  const centerX = Math.round((hasActive ? activeIndex : 2) * slot + slot / 2);
  const activeTab = hasActive ? tabs[activeIndex] : null;
  const ActiveIcon = activeTab?.Icon ?? CalendarCheck;
  const motion = ready ? 'rk-nav-move' : '';

  // One beam sweep around the circle each time a new tab opens (not on load).
  const activeKey = activeTab?.key ?? null;
  const lastKeyRef = useRef<string | null>(null);
  const [sweep, setSweep] = useState(0);
  useEffect(() => {
    if (!activeKey) return;
    if (lastKeyRef.current !== null && lastKeyRef.current !== activeKey) setSweep((n) => n + 1);
    lastKeyRef.current = activeKey;
  }, [activeKey]);

  // And a small sweep around the Activity icon when something new lands there.
  const activityBadge = tabs.find((tab) => tab.key === 'activity')?.badge ?? 0;
  const lastActivityRef = useRef<number | null>(null);
  const [ping, setPing] = useState(0);
  useEffect(() => {
    if (lastActivityRef.current !== null && activityBadge > lastActivityRef.current) setPing((n) => n + 1);
    lastActivityRef.current = activityBadge;
  }, [activityBadge]);

  if (hidden) return null;

  return (
    <nav
      id="makaohub-mobile-bottom-nav"
      aria-label="Main"
      className="md:hidden fixed left-2.5 right-2.5 z-[9999]"
      style={{ bottom: 'calc(8px + env(safe-area-inset-bottom))' }}
    >
      <style>{`
        .rk-nav-move{transition:transform .5s cubic-bezier(.65,.05,.36,1),opacity .3s ease}
        .rk-nav-fade{transition:opacity .25s ease,transform .35s ease}
        @keyframes rkNavPop{0%{transform:scale(.4) translateY(8px);opacity:0}100%{transform:none;opacity:1}}
        .rk-nav-pop{animation:rkNavPop .45s cubic-bezier(.34,1.56,.64,1)}
        .rk-nav-ring{position:absolute;border-radius:9999px;pointer-events:none;opacity:0;background:conic-gradient(from 0deg,transparent 0 60%,rgba(242,194,123,.3) 72%,#F2C27B 86%,#fff 91%,transparent 100%);-webkit-mask:radial-gradient(closest-side,transparent calc(100% - 3.5px),#000 calc(100% - 3px),#000 calc(100% - .5px),transparent 100%);mask:radial-gradient(closest-side,transparent calc(100% - 3.5px),#000 calc(100% - 3px),#000 calc(100% - .5px),transparent 100%)}
        @keyframes rkNavSweep{0%{transform:rotate(-90deg);opacity:0}6%{opacity:1}80%{opacity:1}100%{transform:rotate(270deg);opacity:0}}
        .rk-nav-sweep{animation:rkNavSweep .75s cubic-bezier(.4,0,.2,1) .38s 1 both}
        .rk-nav-ping{animation:rkNavSweep .75s cubic-bezier(.4,0,.2,1) 1 both}
        @media (prefers-reduced-motion: reduce){.rk-nav-move,.rk-nav-fade{transition:none!important}.rk-nav-pop{animation:none!important}.rk-nav-ring{display:none}}
      `}</style>

      <div ref={barRef} className="relative" style={{ height: BAR_HEIGHT }}>
        {/* The bar: two plain halves and the notch between them, slid sideways */}
        <div className="absolute inset-0 overflow-hidden rounded-[22px] pointer-events-none">
          <div
            className={`absolute top-0 left-0 h-full flex will-change-transform ${motion}`}
            style={{
              width: width * 2 + NOTCH_WIDTH,
              transform: `translate3d(${centerX - width - NOTCH_WIDTH / 2}px,0,0)`,
            }}
          >
            <div className={`h-full shrink-0 bg-white dark:bg-[#1A1A1A] border-t ${EDGE}`} style={{ width: width + 1, marginRight: -1 }} />
            <div className="relative h-full shrink-0" style={{ width: NOTCH_WIDTH }}>
              <svg
                width={NOTCH_WIDTH}
                height={BAR_HEIGHT}
                viewBox={`0 0 ${NOTCH_WIDTH} ${BAR_HEIGHT}`}
                className="absolute inset-0 block text-white dark:text-[#1A1A1A]"
                aria-hidden="true"
              >
                <path d={NOTCH_PATH} fill="currentColor" />
                <path d={NOTCH_EDGE} fill="none" strokeWidth="1" className="stroke-[#DCCBB4] dark:stroke-[#6B5236]" />
              </svg>
              {/* Flat piece that covers the notch when no tab is open */}
              <div
                className={`absolute inset-0 bg-white dark:bg-[#1A1A1A] border-t ${EDGE} ${motion}`}
                style={{ opacity: hasActive ? 0 : 1 }}
              />
            </div>
            <div className={`h-full shrink-0 bg-white dark:bg-[#1A1A1A] border-t ${EDGE}`} style={{ width: width + 1, marginLeft: -1 }} />
          </div>
        </div>

        {/* Sides and bottom edge (the top edge slides with the notch) */}
        <div
          className={`absolute inset-0 rounded-[22px] border ${EDGE} pointer-events-none`}
          style={{ clipPath: 'inset(1px -1px -1px -1px)' }}
          aria-hidden="true"
        />

        {/* Tabs */}
        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((tab) => {
            const { Icon } = tab;
            return (
              <button
                key={tab.key}
                type="button"
                data-tour={tab.tour}
                aria-label={tab.badge ? `${tab.label}, ${tab.badge} new` : tab.label}
                aria-current={tab.active ? 'page' : undefined}
                onClick={tab.onSelect}
                className="relative flex flex-col items-center justify-center h-full text-neutral-500 dark:text-neutral-400 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--rentike-bronze)] focus-visible:-outline-offset-4 rounded-2xl"
              >
                <span
                  className="relative rk-nav-fade"
                  style={{
                    opacity: tab.active ? 0 : 1,
                    transform: tab.active ? 'translateY(-14px)' : 'none',
                  }}
                >
                  <Icon className="w-[22px] h-[22px]" strokeWidth={1.8} />
                  {tab.key === 'activity' && ping > 0 && !tab.active && (
                    <span key={ping} className="rk-nav-ring rk-nav-ping -inset-[8px]" />
                  )}
                  {!tab.active && <Badge count={tab.badge ?? 0} className="-top-1.5 -right-2.5" />}
                </span>
                <span
                  className="absolute bottom-1.5 text-[10px] font-semibold text-neutral-900 dark:text-white rk-nav-fade"
                  style={{ opacity: tab.active ? 1 : 0 }}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* The bronze circle with the open tab's icon */}
        <div
          aria-hidden="true"
          className={`absolute left-0 z-10 rounded-full bg-[var(--rentike-bronze)] text-white flex items-center justify-center will-change-transform pointer-events-none ${motion}`}
          style={{
            top: -BALL_SIZE / 2 + 1,
            width: BALL_SIZE,
            height: BALL_SIZE,
            transform: `translate3d(${centerX - BALL_SIZE / 2}px,0,0) scale(${hasActive ? 1 : 0.4})`,
            opacity: hasActive ? 1 : 0,
          }}
        >
          {sweep > 0 && <span key={sweep} className="rk-nav-ring rk-nav-sweep -inset-[4px]" />}
          <ActiveIcon key={activeTab?.key ?? 'none'} className="w-5 h-5 rk-nav-pop" strokeWidth={2} />
          <Badge count={activeTab?.badge ?? 0} className="-top-0.5 -right-0.5 border-2 border-white dark:border-[#1A1A1A]" />
        </div>
      </div>
    </nav>
  );
};