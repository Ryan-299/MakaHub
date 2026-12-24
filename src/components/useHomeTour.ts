import { useFirstVisitTour, firstVisible } from './useFirstVisitTour';

// First-visit guide for the seeker home page.
export const useHomeTour = (ready: boolean, isSignedIn: boolean): void => {
    useFirstVisitTour('rentike_tour_home_v1', ready, () => [
        {
            el: document.getElementById('tour-search'),
            popover: {
                title: 'Search & filters',
                description:
                    'Type a town, estate or property name. Tap the sliders icon to filter by price, area and type.',
            },
        },
        {
            el: document.getElementById('tour-tabs'),
            popover: {
                title: 'Rentals, BnBs & Shops',
                description: 'Switch between houses to rent, BnBs to book and shops to lease.',
            },
        },
        {
            el: firstVisible('[data-tour="listing-card"]'),
            popover: {
                title: 'Open a listing',
                description: isSignedIn
                    ? 'Tap any listing to see its photos, price and exact location.'
                    : 'Tap any listing to see its photos, price and exact location. You’ll create a quick free account the first time.',
            },
        },
        {
            el: firstVisible('[data-tour="nav-map"]'),
            popover: {
                title: 'Explore the map',
                description: 'See available places near you on the map.',
            },
        },
        {
            el: firstVisible('[data-tour="nav-activity"]'),
            popover: {
                title: 'Activity',
                description:
                    'Your viewing and booking requests, and your chats with landlords and hosts.',
            },
        },
        {
            el: firstVisible('[data-tour="nav-saved"]'),
            popover: {
                title: 'Saved is in Profile',
                description: isSignedIn
                    ? 'Tap the little heart on any listing to save it. Your saved places live in Profile.'
                    : 'Tap the little heart on any listing to save it. Your saved places live in Profile (saving needs a free account).',
            },
        },
    ]);
};