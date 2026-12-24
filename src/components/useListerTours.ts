import { useFirstVisitTour, firstVisible } from './useFirstVisitTour';

// First-visit guide for the lister dashboard.
export const useListerDashboardTour = (ready: boolean, isBnbHost: boolean): void => {
    useFirstVisitTour('rentike_tour_lister_dashboard_v1', ready, () => [
        {
            el: document.getElementById('btn-lister-add-property-primary'),
            popover: {
                title: 'Add New Listing',
                description: 'Add a rental, BnB or shop in a few minutes.',
            },
        },
        {
            // Only shown to listers who have both rentals and BnBs.
            el: document.getElementById('tour-dash-switch'),
            popover: {
                title: 'Rentals & BnBs',
                description: 'Switch to see the numbers for your rentals and your BnBs separately.',
            },
        },
        {
            el: document.getElementById('tour-dash-stats'),
            popover: {
                title: 'Your numbers',
                description: isBnbHost
                    ? '<b>Active BnBs</b>: live and visible to guests.<br><b>Open Nights</b>: nights guests can still book in the next 30 days.<br><b>Views</b>: different guests who opened your BnBs this month.<br><b>Booking Requests</b>: guests who messaged you.<br>Tap any card for details.'
                    : '<b>Active Listings</b>: live and visible to seekers.<br><b>Total Vacancies</b>: empty units seekers can see.<br><b>Views</b>: different seekers who opened your listings this month.<br><b>Enquiries</b>: people who messaged you.<br>Tap any card for details.',
            },
        },
        {
            el: firstVisible('[data-tour="nav-listings"]'),
            popover: {
                title: 'Your listings',
                description:
                    'Edit a listing, update vacancies or available dates, or remove a listing.',
            },
        },
        {
            el: firstVisible('[data-tour="nav-lister-messages"]'),
            popover: {
                title: 'Activity',
                description:
                    'Viewing and booking requests, and your chats with seekers and guests. Accept, decline or check guests in here.',
            },
        },
        {
            el: firstVisible('[data-tour="nav-updates"]'),
            popover: {
                title: 'Updates',
                description:
                    'Saves, ratings and comments on your listings, plus approvals and notices from Rentike.',
            },
        },
    ]);
};

// First-visit guide for My Listings (only once the lister has at least one listing).
export const useMyListingsTour = (ready: boolean): void => {
    useFirstVisitTour('rentike_tour_my_listings_v1', ready, () => [
        {
            el: document.getElementById('tour-listings-filters'),
            popover: {
                title: 'Filter your listings',
                description:
                    '<b>Active</b>: live and visible to seekers.<br><b>Rejected</b>: needs a fix. Edit it and send it again.',
            },
        },
        {
            el: firstVisible('[data-tour="listings-edit"]'),
            popover: {
                title: 'Edit Listing',
                description:
                    'Change the photos, price, description or other details of a listing.',
            },
        },
        {
            el: firstVisible('[data-tour="listings-availability"]'),
            popover: {
                title: 'Update Availability',
                description:
                    'Rentals: set how many units are vacant, occupied or under repair.<br>BnBs: pause bookings or block nights that are taken.',
            },
        },
        {
            el: firstVisible('[data-tour="listings-preview-row"]'),
            popover: {
                title: 'Preview or remove',
                description:
                    '<b>Public Preview</b> shows your listing exactly as seekers see it. The bin icon removes a listing.',
            },
        },
    ]);
};