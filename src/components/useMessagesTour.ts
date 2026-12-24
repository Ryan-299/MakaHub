import { useFirstVisitTour, firstVisible } from './useFirstVisitTour';

// First-visit guides for the seeker's Activity and Updates pages.
// They have their own names, so people who saw the old Messages guide get
// these short ones once too.
export const useMessagesTour = (ready: boolean, page: 'activity' | 'updates' = 'activity'): void => {
    useFirstVisitTour('rentike_tour_activity_v1', ready && page === 'activity', () => [
        {
            el: firstVisible('#tour-msg-heading'),
            popover: {
                title: 'Activity',
                description:
                    'Your viewing and booking requests, and your chats with landlords and hosts. Tap one to open it.',
            },
        },
        {
            // Only shown to people who also list properties and have unread lister updates.
            el: document.getElementById('tour-msg-lister-banner'),
            popover: {
                title: 'Your listings',
                description:
                    'Messages from seekers about your own listings are in Lister view. Tap here to switch.',
            },
        },
    ]);

    useFirstVisitTour('rentike_tour_updates_v1', ready && page === 'updates', () => [
        {
            el: firstVisible('#tour-msg-activity'),
            popover: {
                title: 'Updates',
                description:
                    'When a landlord or host replies to a review or comment you left, you’ll see it here.',
            },
        },
        {
            el: firstVisible('#tour-msg-system'),
            popover: {
                title: 'System',
                description:
                    'Updates from Rentike: changes to your account, like a new phone number or password, plus announcements.',
            },
        },
    ]);
};