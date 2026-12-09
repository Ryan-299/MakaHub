import { useFirstVisitTour } from './useFirstVisitTour';

// First-visit guide for the Messages page (seeker side).
export const useMessagesTour = (ready: boolean): void => {
    useFirstVisitTour('rentike_tour_messages_v1', ready, () => [
        {
            el: document.getElementById('tour-msg-inbox'),
            popover: {
                title: 'Inbox',
                description:
                    'Your conversations with landlords and hosts. Every enquiry you send, and their replies, lives here.',
            },
        },
        {
            el: document.getElementById('tour-msg-activity'),
            popover: {
                title: 'Activity',
                description:
                    'When a landlord or host replies to a comment you left on a listing, you’ll see it here.',
            },
        },
        {
            el: document.getElementById('tour-msg-system'),
            popover: {
                title: 'System',
                description:
                    'Updates from Rentike: changes to your account, like a new phone number or password, plus announcements.',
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
};