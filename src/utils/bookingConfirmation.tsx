// The same logo as the login screen (light theme: dark icon and letters).
import logoUrl from '../assets/2D light mode.webp';
import { formatTime } from '../components/BnbBookingCard';
import { formatDateLong, ksh } from './requestsUi';

// ---------------------------------------------------------------------------
// Booking confirmation of a confirmed BnB stay, saved as a photo (to keep in
// the gallery or send on WhatsApp) or as a PDF (to keep or print).
// It is NOT a payment receipt: nobody pays on Rentike, and it says so.
// No extra libraries: the photo is drawn on a canvas, and the PDF is a
// one-page A4 file with that photo on it.
// ---------------------------------------------------------------------------

export type ConfirmationData = {
    bookingRef: string;
    guestName: string;
    hostName: string;
    propertyName: string;
    roomName: string | null;
    checkIn: string;
    checkOut: string;
    checkInTime: string | null;
    checkOutTime: string | null;
    guests: number;
    nights: number;
    estimatedTotal: number;
    confirmedAt: number | null;
    checkedInAt: number | null;
};

const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;
const NOT_A_RECEIPT =
    'This is a booking confirmation, not a payment receipt. Pay the host directly. Rentike never asks you to send money to a personal number.';

/** A moment as "Wed, 23/12/2026 at 2:14 PM" in Kenya time. */
export const formatMoment = (ms: number): string => {
    const kenya = new Date(ms + KENYA_OFFSET_MS);
    const date = kenya.toISOString().slice(0, 10);
    const time = `${String(kenya.getUTCHours()).padStart(2, '0')}:${String(kenya.getUTCMinutes()).padStart(2, '0')}`;
    return `${formatDateLong(date)} at ${formatTime(time) ?? time}`;
};

const todayText = () => formatDateLong(new Date(Date.now() + KENYA_OFFSET_MS).toISOString().slice(0, 10));

/** The lines of the confirmation, shared by the picture and the printout. */
const confirmationRows = (data: ConfirmationData): { label: string; value: string; sub?: string }[] => [
    { label: 'Guest', value: data.guestName },
    { label: 'BnB', value: `${data.propertyName}${data.roomName ? ` · ${data.roomName}` : ''}` },
    ...(data.hostName ? [{ label: 'Host', value: data.hostName }] : []),
    {
        label: 'Check-in',
        value: formatDateLong(data.checkIn),
        ...(data.checkInTime ? { sub: `from ${formatTime(data.checkInTime)}` } : {}),
    },
    {
        label: 'Check-out',
        value: formatDateLong(data.checkOut),
        ...(data.checkOutTime ? { sub: `by ${formatTime(data.checkOutTime)}` } : {}),
    },
    {
        label: 'Guests · Nights',
        value: `${data.guests} ${data.guests === 1 ? 'guest' : 'guests'} · ${data.nights} ${data.nights === 1 ? 'night' : 'nights'}`,
    },
    { label: 'Estimated total', value: ksh(data.estimatedTotal) },
    ...(data.confirmedAt ? [{ label: 'Confirmed on', value: formatMoment(data.confirmedAt) }] : []),
];

// ---- Picture ---------------------------------------------------------------

/** The app's own fonts, so the picture looks like Rentike. */
const appFonts = () => {
    const sans = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
    const probe = document.createElement('span');
    probe.className = 'font-editorial';
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    const serif = getComputedStyle(probe).fontFamily || 'Georgia, serif';
    probe.remove();
    return { sans, serif };
};

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
};

/** Splits text into lines that fit `width`. */
const wrap = (ctx: CanvasRenderingContext2D, text: string, width: number): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > width && line) {
            lines.push(line);
            line = word;
        } else {
            line = next;
        }
    }
    if (line) lines.push(line);
    return lines;
};

/** Shrinks the font until the text fits, then cuts it with "…" if it still doesn't. */
const fit = (ctx: CanvasRenderingContext2D, text: string, width: number, weight: string, size: number, family: string): string => {
    let current = size;
    ctx.font = `${weight} ${current}px ${family}`;
    while (ctx.measureText(text).width > width && current > 22) {
        current -= 2;
        ctx.font = `${weight} ${current}px ${family}`;
    }
    if (ctx.measureText(text).width <= width) return text;
    let cut = text;
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
    return `${cut}…`;
};

/** The logo picture, ready to draw (null if it can't be loaded). */
const loadLogo = async (): Promise<HTMLImageElement | null> => {
    try {
        const image = new Image();
        image.src = logoUrl;
        await image.decode();
        return image.naturalWidth > 0 ? image : null;
    } catch {
        return null;
    }
};

/**
 * A logo picture that is only the house icon (about square) gets the
 * "RENTIKE 254" name written under it; a full wordmark picture doesn't.
 */
const isIconOnly = (width: number, height: number) => height > 0 && width / height < 1.6;

/**
 * The Anurati font, if the app already loads it (an @font-face in the CSS,
 * like the one behind the login screen's name). Null if it isn't there.
 */
const brandFamily = async (): Promise<string | null> => {
    try {
        const faces: FontFace[] = [];
        document.fonts.forEach((face) => faces.push(face));
        const face = faces.find((f) => /anurati/i.test(f.family));
        if (!face) return null;
        await face.load();
        return `"${face.family.replace(/["']/g, '')}"`;
    } catch {
        return null;
    }
};

/** "RENTIKE" with the bronze "254" badge, centred on x. */
const drawWordmark = (
    ctx: CanvasRenderingContext2D,
    centerX: number,
    baseline: number,
    family: string,
    brand: string | null
) => {
    const letters = 'RENTIKE';
    // Anurati when the app has it, otherwise a light, widely spaced look.
    const nameFont = brand ? `400 50px ${brand}, ${family}` : `300 52px ${family}`;
    ctx.font = nameFont;
    const spacing = brand ? 10 : 14;
    const wordWidth = [...letters].reduce((sum, ch) => sum + ctx.measureText(ch).width + spacing, -spacing);
    ctx.font = `600 38px ${family}`;
    const badgeW = ctx.measureText('254').width + 30;
    const total = wordWidth + 18 + badgeW;
    let x = centerX - total / 2;
    ctx.fillStyle = '#1E1A16';
    ctx.font = nameFont;
    for (const ch of letters) {
        ctx.fillText(ch, x, baseline);
        x += ctx.measureText(ch).width + spacing;
    }
    x += 18 - spacing;
    ctx.fillStyle = '#B48353';
    roundRect(ctx, x, baseline - 46, badgeW, 58, 10);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 38px ${family}`;
    ctx.fillText('254', x + 15, baseline - 3);
};

/** Draws the confirmation (1080 px wide, good for WhatsApp). */
const drawConfirmationCanvas = async (data: ConfirmationData): Promise<HTMLCanvasElement> => {
    try {
        await document.fonts?.ready;
    } catch {
        // Fonts not ready: the picture uses the fallback fonts.
    }
    const { sans } = appFonts();
    const logo = await loadLogo();
    const brand = await brandFamily();
    const W = 1080;
    const pad = 96;
    const inner = W - pad * 2;
    const rows = confirmationRows(data);

    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) throw new Error('Canvas is not available.');
    measure.font = `500 28px ${sans}`;
    const noteLines = wrap(measure, NOT_A_RECEIPT, inner - 56);
    const rowsHeight = rows.reduce((sum, row) => sum + (row.sub ? 100 : 76), 0);

    // Logo size: a full wordmark up to 560 x 220; a house icon 150 high + the name under it.
    let logoW = 0;
    let logoH = 0;
    const iconOnly = logo ? isIconOnly(logo.naturalWidth, logo.naturalHeight) : true;
    if (logo) {
        const maxW = iconOnly ? 220 : 560;
        const maxH = iconOnly ? 150 : 220;
        const scale = Math.min(maxW / logo.naturalWidth, maxH / logo.naturalHeight);
        logoW = Math.round(logo.naturalWidth * scale);
        logoH = Math.round(logo.naturalHeight * scale);
    }
    const headerH = 56 + logoH + (iconOnly ? 96 : 24) + 44 + 36;
    const H = 40 + headerH + 150 + rowsHeight + 40 + noteLines.length * 40 + 56 + 120;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available.');

    // Page and card
    ctx.fillStyle = '#F7F3EC';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, 40, 40, W - 80, H - 80, 36);
    ctx.fill();
    ctx.strokeStyle = '#E2D3C2';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Logo, centred (the house icon and RENTIKE 254, as on the login screen)
    let y = 40 + 56;
    if (logo) {
        ctx.drawImage(logo, (W - logoW) / 2, y, logoW, logoH);
        y += logoH;
    }
    if (iconOnly) {
        y += 76;
        drawWordmark(ctx, W / 2, y, sans, brand);
        y += 20;
    } else {
        y += 24;
    }
    ctx.fillStyle = '#9A9188';
    ctx.font = `500 24px ${sans}`;
    ctx.textAlign = 'center';
    ctx.fillText('rentike.co.ke', W / 2, y + 30);
    ctx.textAlign = 'left';
    y += 44 + 36;
    ctx.fillStyle = '#EFE6DA';
    ctx.fillRect(pad, y - 20, inner, 2);

    // Reference and status
    y += 46;
    ctx.fillStyle = '#6B6259';
    ctx.font = `700 24px ${sans}`;
    ctx.fillText('BOOKING CONFIRMATION', pad, y);
    y += 84;
    ctx.fillStyle = '#1E3A8A';
    ctx.font = `800 78px ${sans}`;
    ctx.fillText(data.bookingRef, pad, y);
    const status = data.checkedInAt ? 'Checked in' : 'Confirmed';
    ctx.font = `700 26px ${sans}`;
    const pillW = ctx.measureText(status).width + 44;
    ctx.fillStyle = data.checkedInAt ? '#DBEAFE' : '#EAF3DE';
    roundRect(ctx, W - pad - pillW, y - 50, pillW, 52, 26);
    ctx.fill();
    ctx.fillStyle = data.checkedInAt ? '#1E40AF' : '#27500A';
    ctx.fillText(status, W - pad - pillW + 22, y - 14);

    // Rows
    y += 30;
    for (const row of rows) {
        const height = row.sub ? 100 : 76;
        ctx.fillStyle = '#EFE6DA';
        ctx.fillRect(pad, y, inner, 2);
        ctx.fillStyle = '#6B6259';
        ctx.font = `500 28px ${sans}`;
        ctx.fillText(row.label, pad, y + 50);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#1E1A16';
        const value = fit(ctx, row.value, inner - 300, '700', 30, sans);
        ctx.fillText(value, W - pad, y + 50);
        if (row.sub) {
            ctx.fillStyle = '#6B6259';
            ctx.font = `500 24px ${sans}`;
            ctx.fillText(row.sub, W - pad, y + 84);
        }
        ctx.textAlign = 'left';
        y += height;
    }

    // Not a receipt
    y += 24;
    const noteH = noteLines.length * 40 + 40;
    ctx.fillStyle = '#FAEEDA';
    roundRect(ctx, pad, y, inner, noteH, 20);
    ctx.fill();
    ctx.fillStyle = '#633806';
    ctx.font = `500 28px ${sans}`;
    noteLines.forEach((line, i) => ctx.fillText(line, pad + 28, y + 46 + i * 40));
    y += noteH + 64;

    // Footer
    ctx.fillStyle = '#9A9188';
    ctx.font = `500 24px ${sans}`;
    ctx.textAlign = 'center';
    ctx.fillText(`Show this at check-in · Saved on ${todayText()}`, W / 2, y);
    ctx.textAlign = 'left';

    return canvas;
};

const canvasBlob = (canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Blob> =>
    new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the file.'))), type, 0.92)
    );

/** The confirmation as a PNG photo. */
export const drawConfirmationImage = async (data: ConfirmationData): Promise<Blob> =>
    canvasBlob(await drawConfirmationCanvas(data), 'image/png');

/** A one-page A4 PDF with the confirmation photo on it (JPEG inside, as PDFs allow). */
export const drawConfirmationPdf = async (data: ConfirmationData): Promise<Blob> => {
    const canvas = await drawConfirmationCanvas(data);
    const jpeg = new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg')).arrayBuffer());

    // A4 in points, with a margin; the photo is scaled to fit.
    const pageW = 595;
    const pageH = 842;
    const margin = 40;
    const scale = Math.min((pageW - margin * 2) / canvas.width, (pageH - margin * 2) / canvas.height);
    const drawW = Math.round(canvas.width * scale * 100) / 100;
    const drawH = Math.round(canvas.height * scale * 100) / 100;
    const x = Math.round(((pageW - drawW) / 2) * 100) / 100;
    const y = Math.round((pageH - margin - drawH) * 100) / 100;

    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const add = (part: string | Uint8Array) => {
        const bytes = typeof part === 'string' ? encoder.encode(part) : part;
        parts.push(bytes);
        length += bytes.length;
    };
    const object = (body: string) => {
        offsets.push(length);
        add(`${offsets.length} 0 obj\n${body}\nendobj\n`);
    };

    const content = `q ${drawW} 0 0 ${drawH} ${x} ${y} cm /Im0 Do Q`;
    add('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    object('<< /Type /Catalog /Pages 2 0 R >>');
    object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    offsets.push(length);
    add(
        `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
    );
    add(jpeg);
    add('\nendstream\nendobj\n');
    object(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(`<< /Title (Rentike booking ${data.bookingRef}) /Producer (Rentike 254) >>`);

    const xref = length;
    add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
    for (const offset of offsets) add(`${String(offset).padStart(10, '0')} 00000 n \n`);
    add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const bytes = new Uint8Array(length);
    let at = 0;
    for (const part of parts) {
        bytes.set(part, at);
        at += part.length;
    }
    return new Blob([bytes], { type: 'application/pdf' });
};

/**
 * Phones: opens the share menu (WhatsApp, Save to gallery or Files…).
 * Computers, or if sharing isn't possible: downloads the file.
 */
const shareOrDownload = async (
    blob: Blob,
    fileName: string,
    title: string
): Promise<'shared' | 'downloaded' | 'cancelled'> => {
    const file = new File([blob], fileName, { type: blob.type });
    const isPhone = window.matchMedia?.('(pointer: coarse)').matches === true;

    if (isPhone && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title });
            return 'shared';
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
            // Sharing not allowed here: fall back to a download.
        }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'downloaded';
};

export const saveConfirmationPdf = async (data: ConfirmationData) =>
    shareOrDownload(await drawConfirmationPdf(data), `Rentike-booking-${data.bookingRef}.pdf`, `Rentike booking ${data.bookingRef}`);

export const saveConfirmationImage = async (data: ConfirmationData) =>
    shareOrDownload(await drawConfirmationImage(data), `Rentike-booking-${data.bookingRef}.png`, `Rentike booking ${data.bookingRef}`);