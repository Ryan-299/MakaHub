import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Mail, MessageCircle, MessageSquare, MoreHorizontal, Send, X } from 'lucide-react';
import {
    SHARE_SHEET_EVENT,
    copyShareText,
    isPhoneOrTablet,
    type ShareSheetData,
} from '../utils/shareListing';

// Rentike's share panel, opened by shareListing() from any card or listing.
// Mounted once in App.tsx.
export const ShareSheet: React.FC = () => {
    const [data, setData] = useState<ShareSheetData | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        const open = (event: Event) => {
            const detail = (event as CustomEvent<ShareSheetData>).detail;
            if (!detail?.url) return;
            setCopied(false);
            setData(detail);
        };

        window.addEventListener(SHARE_SHEET_EVENT, open);
        return () => window.removeEventListener(SHARE_SHEET_EVENT, open);
    }, []);

    useEffect(() => {
        if (!data) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setData(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [data]);

    if (!data) return null;

    const close = () => setData(null);
    const message = `${data.text}\n${data.url}`;
    const onPhone = isPhoneOrTablet();
    const canUsePhoneMenu = onPhone && typeof navigator.share === 'function';

    const targets: {
        key: string;
        label: string;
        href: string;
        icon: React.ReactNode;
        circle: string;
    }[] = [
            {
                key: 'whatsapp',
                label: 'WhatsApp',
                href: `https://wa.me/?text=${encodeURIComponent(message)}`,
                icon: <MessageCircle className="h-6 w-6" />,
                circle: 'bg-[#25D366] text-white',
            },
            {
                key: 'facebook',
                label: 'Facebook',
                href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(data.url)}`,
                icon: <span className="text-2xl font-bold leading-none">f</span>,
                circle: 'bg-[#1877F2] text-white',
            },
            {
                key: 'x',
                label: 'X',
                href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(data.text)}&url=${encodeURIComponent(data.url)}`,
                icon: <span className="text-xl font-bold leading-none">X</span>,
                circle: 'bg-black text-white border border-white/20',
            },
            {
                key: 'telegram',
                label: 'Telegram',
                href: `https://t.me/share/url?url=${encodeURIComponent(data.url)}&text=${encodeURIComponent(data.text)}`,
                icon: <Send className="h-5 w-5" />,
                circle: 'bg-[#229ED9] text-white',
            },
            ...(onPhone
                ? [
                    {
                        key: 'sms',
                        label: 'Messages',
                        href: `sms:?&body=${encodeURIComponent(message)}`,
                        icon: <MessageSquare className="h-5 w-5" />,
                        circle: 'bg-[#2563EB] text-white',
                    },
                ]
                : []),
            {
                key: 'email',
                label: 'Email',
                href: `mailto:?subject=${encodeURIComponent(data.title)}&body=${encodeURIComponent(message)}`,
                icon: <Mail className="h-5 w-5" />,
                circle: 'bg-[#6B6259] text-white',
            },
        ];

    const handleCopy = async () => {
        const ok = await copyShareText(data.url);
        if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        }
    };

    const handlePhoneMenu = async () => {
        try {
            await navigator.share({ title: data.title, text: data.text, url: data.url });
            close();
        } catch {
            // Cancelled: keep the panel open.
        }
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/55 p-4"
            onClick={close}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Share this listing"
                onClick={(event) => event.stopPropagation()}
                className="relative w-full max-w-md rounded-3xl border border-[#E2D3C2] bg-[#F7F3EC] p-5 text-[#242424] shadow-2xl dark:border-[#38312A] dark:bg-[#181818] dark:text-[#F5F1E8]"
            >
                <button
                    type="button"
                    onClick={close}
                    aria-label="Close"
                    className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#6B6259] hover:bg-[#EFE4D5] dark:text-[#D6C8B7] dark:hover:bg-[#24201C] cursor-pointer"
                >
                    <X className="h-5 w-5" />
                </button>

                <h2 className="pr-10 text-center font-editorial text-xl font-semibold">Share this listing</h2>

                {/* The listing being shared, like a small card */}
                <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[#E2D3C2] bg-[#FFFDF9] p-2.5 dark:border-[#38312A] dark:bg-[#1F1F1F]">
                    {data.image ? (
                        <img
                            src={data.image}
                            alt=""
                            className="h-14 w-14 shrink-0 rounded-xl object-cover"
                        />
                    ) : (
                        <div className="h-14 w-14 shrink-0 rounded-xl bg-[#EFE4D5] dark:bg-[#2A2622]" />
                    )}
                    <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{data.title}</p>
                        {data.priceLine && (
                            <p className="text-xs font-semibold text-[var(--rentike-bronze)]">{data.priceLine}</p>
                        )}
                        {data.area && (
                            <p className="truncate text-[11px] text-[#766B60] dark:text-[#A3A3A3]">{data.area}</p>
                        )}
                    </div>
                </div>

                {/* Apps */}
                <div className="mt-5 flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                    {targets.map((target) => (
                        <a
                            key={target.key}
                            href={target.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => window.setTimeout(close, 300)}
                            className="flex w-16 shrink-0 flex-col items-center gap-1.5 text-center"
                        >
                            <span className={`flex h-14 w-14 items-center justify-center rounded-full ${target.circle}`}>
                                {target.icon}
                            </span>
                            <span className="text-[11px] font-medium">{target.label}</span>
                        </a>
                    ))}

                    {canUsePhoneMenu && (
                        <button
                            type="button"
                            onClick={handlePhoneMenu}
                            className="flex w-16 shrink-0 flex-col items-center gap-1.5 text-center cursor-pointer"
                        >
                            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EFE4D5] text-[#6B6259] dark:bg-[#2A2622] dark:text-[#D6C8B7]">
                                <MoreHorizontal className="h-6 w-6" />
                            </span>
                            <span className="text-[11px] font-medium">More</span>
                        </button>
                    )}
                </div>

                {/* The link itself, with Copy */}
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-[#E2D3C2] bg-[#FFFDF9] p-1.5 pl-3 dark:border-[#38312A] dark:bg-[#1F1F1F]">
                    <span className="min-w-0 flex-1 truncate text-xs text-[#6B6259] dark:text-[#D6C8B7]">
                        {data.url.replace(/^https?:\/\//, '')}
                    </span>
                    <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#242424] px-4 py-2 text-xs font-semibold text-white dark:bg-[#F5F1E8] dark:text-[#121212] cursor-pointer"
                    >
                        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};