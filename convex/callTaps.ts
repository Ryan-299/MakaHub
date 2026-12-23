import { mutation } from "./_generated/server";
import { v } from "convex/values";

// ---------------------------------------------------------------------------
// Records a tap on a listing's Call button, for the lister dashboard.
// Same rules as views: signed-in seekers and listers only, one per person per
// listing per month, and the owner's own taps never count.
// It never stops the call: the screen dials even if this fails.
// ---------------------------------------------------------------------------

const kenyaMonth = (): string => {
    const kenyaNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
    return `${kenyaNow.getUTCFullYear()}-${String(kenyaNow.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const record = mutation({
    args: { propertyId: v.id("properties") },
    handler: async (ctx, args) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) return { counted: false, reason: "not-signed-in" };

        const caller = await ctx.db
            .query("users")
            .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
            .first();
        if (!caller || (caller.role !== "seeker" && caller.role !== "lister")) {
            return { counted: false, reason: "not-seeker-or-lister" };
        }

        const property = await ctx.db.get(args.propertyId);
        if (!property) return { counted: false, reason: "not-found" };
        if (property.lister.id === identity.subject) return { counted: false, reason: "own-property" };

        const month = kenyaMonth();
        const existing = await ctx.db
            .query("callTaps")
            .withIndex("by_caller_property_month", (q) =>
                q.eq("callerId", identity.subject).eq("propertyId", args.propertyId).eq("month", month)
            )
            .first();
        if (existing) return { counted: false, reason: "already-counted-this-month" };

        await ctx.db.insert("callTaps", {
            propertyId: args.propertyId,
            listerId: property.lister.id,
            callerId: identity.subject,
            month,
            tappedAt: Date.now(),
        });
        return { counted: true, reason: "new-tap" };
    },
});