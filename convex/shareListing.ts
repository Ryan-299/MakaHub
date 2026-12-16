import { query } from "./_generated/server";
import { v } from "convex/values";

// ---------------------------------------------------------------
// Link previews for shared listings (rentike.co.ke/p/<words>-<code>).
//
// Public and read-only. Used by the Cloudflare function in
// functions/p/[[path]].ts so WhatsApp, Facebook and others can show
// the listing's photo, name and price.
//
// Returns approved listings only, and only what a preview needs:
// never phone numbers, messages, lister details or anything private.
// ---------------------------------------------------------------

const isWebUrl = (value: unknown): value is string =>
    typeof value === "string" && /^https?:\/\//i.test(value);

export const getSharePreview = query({
    args: { code: v.string() },
    handler: async (ctx, args) => {
        const code = args.code.trim().toLowerCase();
        if (!/^[a-z0-9]{8}$/.test(code)) return null;

        const approved = await ctx.db
            .query("properties")
            .withIndex("by_status", (q) => q.eq("status", "Approved"))
            .collect();

        const doc = approved.find((listing) =>
            String(listing._id).toLowerCase().endsWith(code)
        ) as any;

        if (!doc) return null;

        // Cover photo first, then the first photo.
        let image = "";

        if (doc.coverPhotoStorageId) {
            try {
                image = (await ctx.storage.getUrl(doc.coverPhotoStorageId)) ?? "";
            } catch {
                image = "";
            }
        }

        if (!image && isWebUrl(doc.coverPhoto)) image = doc.coverPhoto;

        if (!image && Array.isArray(doc.imageStorageIds) && doc.imageStorageIds[0]) {
            try {
                image = (await ctx.storage.getUrl(doc.imageStorageIds[0])) ?? "";
            } catch {
                image = "";
            }
        }

        if (!image && Array.isArray(doc.images) && isWebUrl(doc.images[0])) {
            image = doc.images[0];
        }

        return {
            name: typeof doc.name === "string" ? doc.name : "",
            type: typeof doc.type === "string" ? doc.type : "",
            monthlyRent: typeof doc.monthlyRent === "number" ? doc.monthlyRent : 0,
            pricePerNight:
                typeof doc.bnb?.pricePerNight === "number" ? doc.bnb.pricePerNight : 0,
            estate: typeof doc.location?.estate === "string" ? doc.location.estate : "",
            county: typeof doc.location?.county === "string" ? doc.location.county : "",
            image,
        };
    },
});