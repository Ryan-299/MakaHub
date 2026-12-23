import { useCallback, useEffect, useState } from 'react';

// ---------------------------------------------------------------------------
// Phone pop-up notifications: shared by the "Turn on notifications" card and
// the dashboard tip, so both turn them on the same way.
// ---------------------------------------------------------------------------

/** Sent when this phone starts getting pop-ups, so other prompts can hide. */
export const PUSH_ENABLED_EVENT = 'rentike:push-enabled';

export type PushStatus = 'checking' | 'on' | 'off' | 'blocked' | 'ios-install' | 'unsupported';

export type RegisterPushDevice = (device: {
    endpoint: string;
    p256dh: string;
    auth: string;
    expirationTime?: number;
}) => Promise<unknown>;

export const decodeVapidKey = (key: string): Uint8Array<ArrayBuffer> => {
    const padded = key + '='.repeat((4 - (key.length % 4)) % 4);
    const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
};

export const isIos = () =>
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isInstalledApp = () =>
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isPushSupported = () =>
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

export const hasDeviceSubscription = async (): Promise<boolean> => {
    try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        return Boolean(subscription);
    } catch {
        return false;
    }
};

/** Is this phone set up for Rentike pop-ups? */
export const readPushStatus = async (): Promise<Exclude<PushStatus, 'checking'>> => {
    if (isIos() && !isInstalledApp()) return 'ios-install';
    if (!isPushSupported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    if (Notification.permission === 'granted' && (await hasDeviceSubscription())) return 'on';
    return 'off';
};

/**
 * After the person allowed notifications: signs this phone up for pop-ups and
 * saves it in Convex. Throws if something is missing.
 */
export const subscribeThisDevice = async (register: RegisterPushDevice): Promise<void> => {
    const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
    if (!publicKey) {
        throw new Error('VAPID public key is unavailable.');
    }

    const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<ServiceWorkerRegistration>((_, reject) =>
            setTimeout(() => reject(new Error('Service worker was not ready after 10 seconds.')), 10000)
        ),
    ]);

    let subscription = await registration.pushManager.getSubscription();
    let created: PushSubscription | null = null;

    if (!subscription) {
        subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: decodeVapidKey(publicKey),
        });
        created = subscription;
    }

    try {
        const keys = subscription.toJSON().keys;
        if (!keys?.p256dh || !keys?.auth) {
            throw new Error('Browser push subscription is missing its keys.');
        }
        await register({
            endpoint: subscription.endpoint,
            p256dh: keys.p256dh,
            auth: keys.auth,
            expirationTime: subscription.expirationTime ?? undefined,
        });
    } catch (error) {
        if (created) await created.unsubscribe().catch(() => false);
        throw error;
    }

    try {
        window.dispatchEvent(new Event(PUSH_ENABLED_EVENT));
    } catch {
        // Nothing else needs to know.
    }
};

/**
 * This phone's pop-up status, plus a "turn on" action for a button tap.
 * turnOn() must be called straight from the tap so phones show the question.
 */
export const usePushStatus = (register: RegisterPushDevice) => {
    const [status, setStatus] = useState<PushStatus>('checking');
    const [busy, setBusy] = useState(false);

    const refresh = useCallback(() => {
        void readPushStatus().then(setStatus).catch(() => setStatus('unsupported'));
    }, []);

    useEffect(() => {
        refresh();
        window.addEventListener(PUSH_ENABLED_EVENT, refresh);
        return () => window.removeEventListener(PUSH_ENABLED_EVENT, refresh);
    }, [refresh]);

    const turnOn = useCallback(async () => {
        if (busy) return;
        setBusy(true);
        try {
            const permission = await Notification.requestPermission();
            if (permission === 'denied') {
                setStatus('blocked');
                return;
            }
            if (permission !== 'granted') return;
            await subscribeThisDevice(register);
            setStatus('on');
        } catch (error) {
            console.error('Rentike: turning on notifications failed:', error);
            refresh();
        } finally {
            setBusy(false);
        }
    }, [busy, register, refresh]);

    return { status, busy, turnOn };
};