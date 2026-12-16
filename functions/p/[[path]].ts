// Cloudflare Pages Function for shared listing links:
//   rentike.co.ke/p/<words>-<code>
//
// People who open the link get the normal Rentike app (which then opens the
// listing). Link-preview robots (WhatsApp, Facebook, X, Telegram ...) don't
// run the app, so this adds the listing's photo, name and price to the
// page's preview tags before sending it.
//
// If anything goes wrong, the normal page is sent unchanged (Rentike's
// general preview), so the link always still works.

// Public address of Rentike's live Convex backend (already visible in the
// app's own code; not a secret). CONVEX_URL in Cloudflare settings overrides it.
const DEFAULT_CONVEX_URL = 'https://laudable-bee-458.eu-west-1.convex.cloud';

// Cloudflare provides HTMLRewriter at run time.
declare const HTMLRewriter: any;

interface SharePreview {
    name: string;
    type: string;
    monthlyRent: number;
    pricePerNight: number;
    estate: string;
    county: string;
    image: string;
}

interface Context {
    request: Request;
    env: { ASSETS: { fetch: (input: Request | URL | string) => Promise<Response> }; CONVEX_URL?: string };
}

const formatKes = (amount: number): string => {
    if (Math.abs(amount) >= 1_000_000) {
        return `KSh ${(amount / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
    }
    return `KSh ${amount.toLocaleString('en-US')}`;
};

const codeFromPath = (pathname: string): string | null => {
    const match = pathname.match(/^\/p\/(?:[a-z0-9-]*-)?([a-z0-9]{8})\/?$/i);
    return match ? match[1].toLowerCase() : null;
};

const loadPreview = async (convexUrl: string, code: string): Promise<SharePreview | null> => {
    try {
        const response = await fetch(`${convexUrl}/api/query`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                path: 'shareListing:getSharePreview',
                args: { code },
                format: 'json',
            }),
            signal: AbortSignal.timeout(3000),
        });

        if (!response.ok) return null;

        const result = (await response.json()) as { status?: string; value?: SharePreview | null };
        return result.status === 'success' && result.value ? result.value : null;
    } catch {
        return null;
    }
};

export const onRequestGet = async ({ request, env }: Context): Promise<Response> => {
    const url = new URL(request.url);

    // The app's page (index.html). Pages serves it for "/".
    const page = await env.ASSETS.fetch(new URL('/', url));

    const code = codeFromPath(url.pathname);
    if (!code || !page.ok) return page;

    const listing = await loadPreview(env.CONVEX_URL || DEFAULT_CONVEX_URL, code);
    if (!listing || !listing.name) return page;

    const area = [listing.estate, listing.county].filter(Boolean).join(', ');
    const where = area ? ` in ${area}` : '';

    const price =
        listing.type === 'BnB'
            ? listing.pricePerNight > 0
                ? `${formatKes(listing.pricePerNight)} a night`
                : ''
            : listing.monthlyRent > 0
                ? `${formatKes(listing.monthlyRent)}/mo`
                : '';

    const kind = listing.type === 'Mixed Units' ? 'Homes' : listing.type || 'Home';
    const title = `${listing.name} | Rentike 254`;
    const description =
        `${kind}${where}${price ? `, ${price}` : ''}. ` +
        'See photos, location and details on Rentike 254.';
    const pageUrl = `${url.origin}${url.pathname}`;

    const setContent = (value: string) => ({
        element(element: any) {
            element.setAttribute('content', value);
        },
    });

    let rewriter = new HTMLRewriter()
        .on('title', {
            element(element: any) {
                element.setInnerContent(title);
            },
        })
        .on('meta[name="description"]', setContent(description))
        .on('meta[property="og:title"]', setContent(title))
        .on('meta[property="og:description"]', setContent(description))
        .on('meta[property="og:url"]', setContent(pageUrl))
        .on('meta[name="twitter:title"]', setContent(title))
        .on('meta[name="twitter:description"]', setContent(description))
        .on('link[rel="canonical"]', {
            element(element: any) {
                element.setAttribute('href', pageUrl);
            },
        });

    if (listing.image) {
        // Phone photos are often several MB, and WhatsApp skips big preview
        // images. Cloudflare crops it to a 1200x630 landscape JPEG (the size WhatsApp
        // and Facebook use for big previews, usually
        // 100-250 KB) and keeps it cached. The original photo is untouched.
        const previewImage =
            `${url.origin}/cdn-cgi/image/width=1200,height=630,fit=cover,gravity=auto,quality=70,format=jpeg/${listing.image}`;

        rewriter = rewriter
            .on('meta[property="og:image"]', setContent(previewImage))
            .on('meta[property="og:image:alt"]', setContent(listing.name))
            .on('meta[name="twitter:image"]', setContent(previewImage))
            .on('meta[name="twitter:card"]', setContent('summary_large_image'));
    }

    const rewritten = rewriter.transform(page);
    const headers = new Headers(rewritten.headers);
    headers.set('Cache-Control', 'public, max-age=300');

    return new Response(rewritten.body, { status: 200, headers });
};