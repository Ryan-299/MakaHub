import { useEffect } from 'react';
import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import './tour.css';

// Shared first-visit guide (driver.js). Each guide is shown once per device;
// Skip, the X or the last button all end it for good on that device.

export type TourCandidate = {
    el: Element | null;
    popover: NonNullable<DriveStep['popover']>;
};

const hasSeenTour = (key: string): boolean => {
    try {
        return window.localStorage.getItem(key) === '1';
    } catch {
        // Storage blocked (private mode etc.): don't risk showing it every visit.
        return true;
    }
};

const markTourSeen = (key: string): void => {
    try {
        window.localStorage.setItem(key, '1');
    } catch {
        // Ignore: the guide may simply show again next time.
    }
};

export const isVisible = (el: Element | null): el is HTMLElement => {
    if (!(el instanceof HTMLElement)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
};

// The first element matching the selector that is actually on screen
// (the phone and desktop navigation can both exist, with one hidden).
export const firstVisible = (selector: string): HTMLElement | null => {
    const match = Array.from(document.querySelectorAll(selector)).find(isVisible);
    return match instanceof HTMLElement ? match : null;
};

export const useFirstVisitTour = (
    tourKey: string,
    ready: boolean,
    getCandidates: () => TourCandidate[]
): void => {
    useEffect(() => {
        if (!ready || hasSeenTour(tourKey)) return;

        let tour: ReturnType<typeof driver> | null = null;

        // Short delay so the page has settled before we measure it.
        const timer = window.setTimeout(() => {
            const steps: DriveStep[] = getCandidates()
                .filter((c) => isVisible(c.el))
                .map((c) => ({ element: c.el as HTMLElement, popover: c.popover }));

            if (steps.length === 0) return;

            tour = driver({
                steps,
                showProgress: true,
                progressText: '{{current}} of {{total}}',
                nextBtnText: 'Next',
                prevBtnText: 'Back',
                doneBtnText: 'Got it',
                allowClose: true,
                overlayColor: '#0D0D0D',
                overlayOpacity: 0.55,
                stagePadding: 6,
                stageRadius: 14,
                popoverOffset: 16,
                popoverClass: 'rentike-tour',
                onPopoverRender: (popover, { state }) => {
                    const index = state.activeIndex ?? 0;
                    const isLast = index === steps.length - 1;

                    // No "Back" on the first step.
                    if (index === 0) popover.previousButton.style.display = 'none';

                    // A clear "Skip" so people can explore on their own.
                    if (!isLast) {
                        const skip = document.createElement('button');
                        skip.type = 'button';
                        skip.className = 'rentike-tour-skip';
                        skip.textContent = 'Skip';
                        skip.addEventListener('click', () => tour?.destroy());
                        popover.footerButtons.prepend(skip);
                    }
                },
                onDestroyed: () => markTourSeen(tourKey),
            });

            tour.drive();
        }, 800);

        return () => {
            window.clearTimeout(timer);
            if (tour && tour.isActive()) tour.destroy();
        };
        // getCandidates is read once when the guide starts; it doesn't need to restart it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, tourKey]);
};