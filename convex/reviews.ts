import { query, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

// ---------------------------------------------------------------------------
// Who can review
//
// BnBs: guests whose booking was accepted and who were checked in by the host.
//   Reviews open on the check-out day.
// Rentals and commercial spaces: people whose viewing was accepted. Reviews
//   open once the viewing time has passed.
// Either way the review can be written or edited for 7 days, then it locks.
// One review per stay or viewing.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;
const REVIEW_WINDOW_DAYS = 7;
const MAX_COMMENT_LENGTH = 2000;
const MAX_NOTE_LENGTH = 1000;

type StayKind = "stayed" | "viewed";
type RequestDoc = Doc<"requests">;

// When each viewing time of day ends, in hours (Kenya time).
const SLOT_END_HOUR: Record<"morning" | "afternoon" | "evening", number> = {
  morning: 12,
  afternoon: 16,
  evening: 19,
};

/** "YYYY-MM-DD" -> day number, or null if the date is not real. */
const toDayNumber = (date: string | undefined | null): number | null => {
  if (!date) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(ms) ? null : ms / DAY_MS;
};

/** Midnight in Kenya at the start of this day, in milliseconds. */
const kenyaDayStart = (day: number): number => day * DAY_MS - KENYA_OFFSET_MS;

type StayWindow = {
  kind: StayKind;
  stayDate: string;
  opensAt: number;
  closesAt: number;
};

/**
 * The review window for an accepted stay or viewing, or null if this request
 * can never be reviewed (not accepted, or a booking that was never checked in).
 */
const reviewWindow = (request: RequestDoc): StayWindow | null => {
  if (request.status !== "accepted") return null;

  if (request.kind === "booking") {
    const checkOut = toDayNumber(request.checkOut);
    if (checkOut === null || !request.checkIn) return null;
    if (!request.checkedInAt) return null;
    return {
      kind: "stayed",
      stayDate: request.checkIn,
      opensAt: kenyaDayStart(checkOut),
      closesAt: kenyaDayStart(checkOut + REVIEW_WINDOW_DAYS),
    };
  }

  const viewingDay = toDayNumber(request.viewingDate);
  if (viewingDay === null || !request.viewingDate) return null;
  const slots = request.viewingSlots ?? [];
  const slot = request.confirmedSlot ?? slots[slots.length - 1] ?? "evening";
  return {
    kind: "viewed",
    stayDate: request.viewingDate,
    opensAt: kenyaDayStart(viewingDay) + SLOT_END_HOUR[slot] * 60 * 60 * 1000,
    closesAt: kenyaDayStart(viewingDay + REVIEW_WINDOW_DAYS),
  };
};

/** "Still to come": an accepted booking or viewing whose review hasn't opened. */
const isUpcoming = (request: RequestDoc, now: number): boolean => {
  if (request.status !== "accepted") return false;
  if (request.kind === "booking") {
    const checkOut = toDayNumber(request.checkOut);
    return checkOut !== null && now < kenyaDayStart(checkOut);
  }
  const window = reviewWindow(request);
  return window !== null && now < window.opensAt;
};

const daysLeft = (closesAt: number, now: number): number =>
  Math.max(1, Math.ceil((closesAt - now) / DAY_MS));

const kindForProperty = (property: Doc<"properties">): StayKind =>
  property.type === "BnB" ? "stayed" : "viewed";

const onlyGuestsText = (kind: StayKind) =>
  kind === "stayed"
    ? "Only guests who stayed can review."
    : "Only people who viewed can review.";

const lockedText = (kind: StayKind) =>
  kind === "stayed"
    ? "Reviews lock 7 days after check-out."
    : "Reviews lock 7 days after the viewing.";

/** The signed-in user's accepted requests for one property, newest first. */
const myAcceptedRequests = async (
  ctx: QueryCtx | MutationCtx,
  userId: string,
  propertyId: Id<"properties">
): Promise<RequestDoc[]> => {
  const mine = await ctx.db
    .query("requests")
    .withIndex("by_seeker", (q) => q.eq("seekerId", userId))
    .order("desc")
    .collect();
  return mine.filter(
    (request) =>
      String(request.propertyId) === String(propertyId) &&
      request.status === "accepted"
  );
};

const loadNote = async (ctx: QueryCtx | MutationCtx, reviewId: Id<"reviews">) =>
  await ctx.db
    .query("reviewNotes")
    .withIndex("by_review", (q) => q.eq("reviewId", reviewId))
    .first();

/** Adds, changes or (with an empty note) removes the private note for a review. */
const saveNote = async (
  ctx: MutationCtx,
  review: Doc<"reviews">,
  listerId: string,
  note: string
) => {
  const clean = note.trim();
  if (clean.length > MAX_NOTE_LENGTH) {
    throw new ConvexError("Keep the note to the host under 1000 characters.");
  }
  const existing = await loadNote(ctx, review._id);
  if (!clean) {
    if (existing) await ctx.db.delete(existing._id);
    return;
  }
  if (existing) {
    await ctx.db.patch(existing._id, { note: clean, updatedAt: Date.now() });
  } else {
    await ctx.db.insert("reviewNotes", {
      reviewId: review._id,
      propertyId: review.propertyId,
      listerId,
      authorId: review.authorId ?? "",
      note: clean,
      createdAt: Date.now(),
    });
  }
};

const deleteNote = async (ctx: MutationCtx, reviewId: Id<"reviews">) => {
  const existing = await loadNote(ctx, reviewId);
  if (existing) await ctx.db.delete(existing._id);
};

const checkStars = (rating: number | undefined): number => {
  if (
    rating === undefined ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    throw new ConvexError("Choose 1 to 5 stars.");
  }
  return rating;
};

// Create Activity notifications and one phone popup for a review.
const ratingLabel = (rating: number) =>
  rating === 1 ? "1 star" : `${rating} stars`;

const commentSnippet = (text: string) => {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > 100
    ? `${clean.slice(0, 97).trim()}...`
    : clean;
};

async function notifyListerOfReview(
  ctx: MutationCtx,
  details: {
    propertyId: string;
    reviewId: string;
    actorUserId: string;
    actorName: string;
    rating?: number;
    comment?: string;
  }
) {
  const propertyId = ctx.db.normalizeId(
    "properties",
    details.propertyId
  );

  if (!propertyId) return;

  const property = await ctx.db.get("properties", propertyId);
  if (!property?.lister?.id) return;

  const recipientUserId = property.lister.id;

  // Don't notify someone about their own property.
  if (recipientUserId === details.actorUserId) return;

  const rating = details.rating;
  const comment = details.comment
    ? commentSnippet(details.comment)
    : "";

  if (rating === undefined && !comment) return;

  const now = Date.now();

  // Activity notification for a star rating.
  if (rating !== undefined) {
    await ctx.db.insert("notifications", {
      recipientUserId,
      userId: recipientUserId,
      actorUserId: details.actorUserId,
      title: "New Property Rating",
      message: `${details.actorName} rated ${property.name} ${ratingLabel(rating)}.`,
      time: new Date(now).toISOString(),
      read: false,
      type: "review",
      targetPropertyId: details.propertyId,
      targetReviewId: details.reviewId,
    });
  }

  // Separate Activity notification for a written review.
  if (comment) {
    await ctx.db.insert("notifications", {
      recipientUserId,
      userId: recipientUserId,
      actorUserId: details.actorUserId,
      title: "New Property Comment",
      message: `${details.actorName} commented on ${property.name}:\n"${comment}"`,
      time: new Date(now + 1).toISOString(),
      read: false,
      type: "review",
      targetPropertyId: details.propertyId,
      targetReviewId: details.reviewId,
    });
  }

  // One phone popup for this review action.
  await ctx.scheduler.runAfter(
    0,
    internal.pushSender.sendToRecipient,
    {
      recipientUserId,
      title:
        rating !== undefined
          ? `⭐ ${details.actorName} rated ${property.name}`
          : `💬 ${details.actorName} reviewed ${property.name}`,
      message: comment ? `"${comment}"` : ratingLabel(rating!),
      url: "/",
    }
  );
}


export const listByProperty = query({
  args: { propertyId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("reviews")
      .withIndex("by_property", (q) => q.eq("propertyId", args.propertyId))
      .collect();
  },
});
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("reviews")
      .collect();
  },
});
export const listReportsForAdmin = query({
  args: {},

  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in.");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) =>
        q.eq("userId", identity.subject)
      )
      .first();

    if (!user || user.role !== "admin") {
      throw new Error("Admin access required.");
    }

    return await ctx.db
      .query("reports")
      .collect();
  },
});

// ---------------------------------------------------------------------------
// Can I review this listing? Drives the button or note on the listing page.
// ---------------------------------------------------------------------------

export type ReviewStatus =
  | { state: "signed_out"; kind: StayKind }
  | { state: "owner"; kind: StayKind }
  | { state: "none"; kind: StayKind }
  | { state: "upcoming"; kind: StayKind }
  | {
    state: "open";
    kind: StayKind;
    requestId: string;
    stayDate: string;
    daysLeft: number;
  }
  | {
    state: "reviewed";
    kind: StayKind;
    requestId: string;
    reviewId: string;
    stayDate: string;
    canEdit: boolean;
    daysLeft: number;
    note: string;
  };

export const myReviewStatus = query({
  args: { propertyId: v.string() },
  handler: async (ctx, args): Promise<ReviewStatus | null> => {
    const propertyId = ctx.db.normalizeId("properties", args.propertyId);
    if (!propertyId) return null;
    const property = await ctx.db.get(propertyId);
    if (!property) return null;

    const kind = kindForProperty(property);
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { state: "signed_out", kind };
    if (property.lister?.id === identity.subject) return { state: "owner", kind };

    const now = Date.now();
    const requests = await myAcceptedRequests(ctx, identity.subject, propertyId);

    // 1. A stay or viewing waiting for a review.
    for (const request of requests) {
      const window = reviewWindow(request);
      if (!window || request.reviewId) continue;
      if (now >= window.opensAt && now < window.closesAt) {
        return {
          state: "open",
          kind: window.kind,
          requestId: String(request._id),
          stayDate: window.stayDate,
          daysLeft: daysLeft(window.closesAt, now),
        };
      }
    }

    // 2. A review they already wrote (still editable first).
    let locked: ReviewStatus | null = null;
    for (const request of requests) {
      const window = reviewWindow(request);
      if (!window || !request.reviewId) continue;
      const reviewId = ctx.db.normalizeId("reviews", request.reviewId);
      const review = reviewId ? await ctx.db.get(reviewId) : null;
      if (!review || !reviewId) continue; // removed by an admin
      const canEdit = now < window.closesAt;
      const note = canEdit ? (await loadNote(ctx, reviewId))?.note ?? "" : "";
      const status: ReviewStatus = {
        state: "reviewed",
        kind: window.kind,
        requestId: String(request._id),
        reviewId: String(reviewId),
        stayDate: window.stayDate,
        canEdit,
        daysLeft: canEdit ? daysLeft(window.closesAt, now) : 0,
        note,
      };
      if (canEdit) return status;
      if (!locked) locked = status;
    }

    // 3. A booking or viewing still to come.
    const upcoming = requests.find((request) => isUpcoming(request, now));
    if (upcoming) {
      return {
        state: "upcoming",
        kind: upcoming.kind === "booking" ? "stayed" : "viewed",
      };
    }

    return locked ?? { state: "none", kind };
  },
});

/** Private notes guests left on the signed-in host's listings. */
export const privateNotesForMe = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const notes = await ctx.db
      .query("reviewNotes")
      .withIndex("by_lister", (q) => q.eq("listerId", identity.subject))
      .collect();
    return notes.map((note) => ({
      reviewId: String(note.reviewId),
      note: note.note,
    }));
  },
});


export const add = mutation({
  args: {
    propertyId: v.string(),
    authorId: v.optional(v.string()),
    authorName: v.optional(v.string()),
    authorAvatar: v.optional(v.string()),
    rating: v.optional(v.number()),
    date: v.optional(v.string()),
    comment: v.optional(v.string()),
    wouldRecommend: v.optional(v.boolean()),
    reported: v.optional(v.boolean()),
    requestId: v.optional(v.string()), // the stay or viewing being reviewed
    privateNote: v.optional(v.string()), // only the host sees this
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new ConvexError("Sign in to leave a review.");
    }

    const author = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) =>
        q.eq("userId", identity.subject)
      )
      .first();

    if (!author) {
      throw new ConvexError("Your Rentike account could not be found.");
    }

    const propertyId = ctx.db.normalizeId(
      "properties",
      args.propertyId
    );
    const property = propertyId ? await ctx.db.get(propertyId) : null;

    if (!propertyId || !property) {
      throw new ConvexError("Property not found.");
    }

    if (property.lister?.id === identity.subject) {
      throw new ConvexError("You can't review your own listing.");
    }

    const rating = checkStars(args.rating);
    const comment = (args.comment ?? "").trim();

    if (comment.length > MAX_COMMENT_LENGTH) {
      throw new ConvexError("Reviews cannot exceed 2000 characters.");
    }
    if ((args.privateNote ?? "").trim().length > MAX_NOTE_LENGTH) {
      throw new ConvexError("Keep the note to the host under 1000 characters.");
    }

    // Find the stay or viewing this review is for.
    const now = Date.now();
    const kind = kindForProperty(property);
    const requests = await myAcceptedRequests(ctx, identity.subject, propertyId);
    const wanted = args.requestId
      ? requests.filter((request) => String(request._id) === args.requestId)
      : requests;

    let request: RequestDoc | null = null;
    let window: StayWindow | null = null;
    for (const candidate of wanted) {
      const candidateWindow = reviewWindow(candidate);
      if (
        candidateWindow &&
        !candidate.reviewId &&
        now >= candidateWindow.opensAt &&
        now < candidateWindow.closesAt
      ) {
        request = candidate;
        window = candidateWindow;
        break;
      }
    }

    if (!request || !window) {
      for (const candidate of wanted) {
        if (!candidate.reviewId) continue;
        const candidateWindow = reviewWindow(candidate);
        if (candidateWindow && now >= candidateWindow.closesAt) continue;
        const reviewId = ctx.db.normalizeId("reviews", candidate.reviewId);
        if (!reviewId || !(await ctx.db.get(reviewId))) {
          throw new ConvexError("Your review for this was removed by Rentike.");
        }
        throw new ConvexError("You already reviewed this. You can edit your review instead.");
      }
      const upcoming = wanted.find((candidate) => isUpcoming(candidate, now));
      if (upcoming) {
        throw new ConvexError(
          upcoming.kind === "booking"
            ? "Review after your stay."
            : "Review after your viewing."
        );
      }
      const expired = wanted.find((candidate) => {
        const candidateWindow = reviewWindow(candidate);
        return candidateWindow !== null && now >= candidateWindow.closesAt;
      });
      if (expired) {
        throw new ConvexError(lockedText(expired.kind === "booking" ? "stayed" : "viewed"));
      }
      throw new ConvexError(onlyGuestsText(kind));
    }

    const authorName = author.name || "Rentike user";

    const reviewId = await ctx.db.insert("reviews", {
      propertyId: args.propertyId,
      authorId: identity.subject,
      authorName,
      authorAvatar: author.avatar,
      rating,
      date: new Date(now).toISOString(),
      ...(comment ? { comment } : {}),
      ...(args.wouldRecommend !== undefined ? { wouldRecommend: args.wouldRecommend } : {}),
      reported: false,
      requestId: String(request._id),
      stayKind: window.kind,
      stayDate: window.stayDate,
    });

    await ctx.db.patch(request._id, { reviewId: String(reviewId) });

    const review = await ctx.db.get(reviewId);
    if (review && args.privateNote) {
      await saveNote(ctx, review, property.lister.id, args.privateNote);
    }

    await notifyListerOfReview(ctx, {
      propertyId: args.propertyId,
      reviewId: reviewId.toString(),
      actorUserId: identity.subject,
      actorName: authorName,
      rating,
      comment: comment || undefined,
    });

    return reviewId;
  },
});



export const addReply = mutation({
  args: {
    reviewId: v.id("reviews"),
    propertyId: v.string(),
    listerId: v.string(),
    listerName: v.string(),
    listerSubtype: v.optional(v.string()),
    listerAvatar: v.optional(v.string()),
    replyText: v.string(),
    createdAt: v.string(),
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in to reply.");
    }

    const review = await ctx.db.get(args.reviewId);

    if (!review) {
      throw new Error("Review not found.");
    }

    if (review.reply) {
      throw new Error("This review already has a reply.");
    }

    const propertyId = ctx.db.normalizeId(
      "properties",
      review.propertyId
    );

    const property = propertyId
      ? await ctx.db.get("properties", propertyId)
      : null;

    if (!property || property.lister.id !== identity.subject) {
      throw new Error("Only the property owner can reply.");
    }

    const lister = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) =>
        q.eq("userId", identity.subject)
      )
      .first();

    if (!lister) {
      throw new Error("Lister account not found.");
    }

    const replyText = args.replyText.trim();

    if (!replyText || replyText.length > 1000) {
      throw new Error("Reply must contain 1–1000 characters.");
    }

    const listerName = lister.name || "Property Lister";
    const nowIso = new Date().toISOString();

    await ctx.db.patch(args.reviewId, {
      reply: {
        id: `reply-${Date.now()}`,
        reviewId: args.reviewId,
        propertyId: review.propertyId,
        listerId: identity.subject,
        listerName,
        listerSubtype: lister.listerSubtype,
        listerAvatar: lister.avatar,
        replyText,
        createdAt: nowIso,
      },
    });

    // Notify the original reviewer, not the property owner.
    const recipientUserId = review.authorId;

    if (recipientUserId && recipientUserId !== identity.subject) {
      await ctx.db.insert("notifications", {
        recipientUserId,
        userId: recipientUserId,
        actorUserId: identity.subject,
        title: "Lister Replied to Your Review",
        message: `${listerName} replied to your review of ${property.name}.`,
        time: nowIso,
        read: false,
        type: "review",
        targetPropertyId: review.propertyId,
        targetReviewId: args.reviewId.toString(),
      });

      await ctx.scheduler.runAfter(
        0,
        internal.pushSender.sendToRecipient,
        {
          recipientUserId,
          title: `💬 ${listerName} replied to your review`,
          message: `${property.name}: "${commentSnippet(replyText)}"`,
          url: "/",
        }
      );
    }
  },
});


export const editReply = mutation({
  args: {
    reviewId: v.id("reviews"),
    replyText: v.string(),
    updatedAt: v.string(),
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in to edit a reply.");
    }

    const review = await ctx.db.get(args.reviewId);

    if (!review || !review.reply) {
      throw new Error("Review reply not found.");
    }

    if (review.reply.listerId !== identity.subject) {
      throw new Error("You can only edit your own reply.");
    }

    const replyText = args.replyText.trim();

    if (!replyText || replyText.length > 1000) {
      throw new Error("Reply must contain 1–1000 characters.");
    }

    await ctx.db.patch(args.reviewId, {
      reply: {
        ...review.reply,
        replyText,
        updatedAt: new Date().toISOString(),
      },
    });
  },
});


export const editReview = mutation({
  args: {
    reviewId: v.id("reviews"),
    rating: v.optional(v.number()),
    comment: v.optional(v.string()),
    wouldRecommend: v.optional(v.boolean()),
    updatedAt: v.string(),
    privateNote: v.optional(v.string()), // "" removes the note
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new ConvexError("You must be signed in to edit a review.");
    }

    const review = await ctx.db.get(args.reviewId);

    if (!review) {
      throw new ConvexError("Review not found.");
    }

    if (review.authorId !== identity.subject) {
      throw new ConvexError("You can only edit your own review.");
    }

    const author = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) =>
        q.eq("userId", identity.subject)
      )
      .first();

    if (!author) {
      throw new ConvexError("User account not found.");
    }

    // Reviews left after a stay or viewing lock 7 days later.
    if (review.requestId) {
      const requestId = ctx.db.normalizeId("requests", review.requestId);
      const request = requestId ? await ctx.db.get(requestId) : null;
      const window = request ? reviewWindow(request) : null;
      if (!window || Date.now() >= window.closesAt) {
        throw new ConvexError(lockedText(review.stayKind ?? "stayed"));
      }
      if (args.rating !== undefined) checkStars(args.rating);
    }

    if (
      args.rating !== undefined &&
      (!Number.isFinite(args.rating) ||
        args.rating < 0 ||
        args.rating > 5)
    ) {
      throw new ConvexError("Ratings must be between 0 and 5.");
    }

    if (args.comment !== undefined && args.comment.length > MAX_COMMENT_LENGTH) {
      throw new ConvexError("Reviews cannot exceed 2000 characters.");
    }

    if (args.privateNote !== undefined) {
      if (!review.requestId) {
        throw new ConvexError("Notes to the host are only for reviews after a stay or viewing.");
      }
      const propertyId = ctx.db.normalizeId("properties", review.propertyId);
      const property = propertyId ? await ctx.db.get(propertyId) : null;
      if (property?.lister?.id) {
        await saveNote(ctx, review, property.lister.id, args.privateNote);
      }
    }

    // Identify what actually changed.
    const ratingChanged =
      args.rating !== undefined &&
      args.rating >= 1 &&
      args.rating !== review.rating;

    const newComment = (args.comment ?? "").trim();
    const oldComment = (review.comment ?? "").trim();

    const commentChanged =
      args.comment !== undefined &&
      newComment.length > 0 &&
      newComment !== oldComment;

    // Preserve fields that were not provided.
    await ctx.db.patch(args.reviewId, {
      ...(args.rating !== undefined
        ? { rating: args.rating }
        : {}),
      ...(args.comment !== undefined
        ? { comment: args.comment }
        : {}),
      ...(args.wouldRecommend !== undefined
        ? { wouldRecommend: args.wouldRecommend }
        : {}),
      updatedAt: args.updatedAt,
    });

    // Notify the lister only when stars or written text changed.
    if (ratingChanged || commentChanged) {
      await notifyListerOfReview(ctx, {
        propertyId: review.propertyId,
        reviewId: args.reviewId.toString(),
        actorUserId: identity.subject,
        actorName: author.name || "Rentike user",
        rating: ratingChanged ? args.rating : undefined,
        comment: commentChanged ? newComment : undefined,
      });
    }
  },
});

export const reportReview = mutation({
  args: {
    reviewId: v.id("reviews"),
    reason: v.string(),
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in to report a review.");
    }

    const review = await ctx.db.get(args.reviewId);

    if (!review) {
      throw new Error("Review not found.");
    }

    const cleanReason =
      args.reason.trim() || "Inappropriate review content";

    // Check whether this review already has an open report
    const existingReports = await ctx.db
      .query("reports")
      .withIndex("by_target", (q) =>
        q.eq("targetId", args.reviewId.toString())
      )
      .collect();

    const existingOpenReport = existingReports.find(
      (report) => report.status === "open"
    );

    if (existingOpenReport) {
      return existingOpenReport._id;
    }

    // Mark review as reported
    await ctx.db.patch(args.reviewId, {
      reported: true,
    });

    // Create persistent moderation report
    const reportId = await ctx.db.insert("reports", {
      type: "review",
      targetId: args.reviewId.toString(),
      targetTitle: `Review by ${review.authorName}`,
      targetSubtitle: "Reported review awaiting moderation",
      reason: cleanReason,
      reporterCount: 1,
      status: "open",
      createdAt: new Date().toISOString(),
      reporterUserId: identity.subject,
      propertyId: review.propertyId,
    });

    // Notify all admins
    const users = await ctx.db.query("users").collect();
    const admins = users.filter((user) => user.role === "admin");

    for (const admin of admins) {
      await ctx.db.insert("notifications", {
        recipientUserId: admin.userId,
        userId: identity.subject,
        title: "New Review Report",
        message: `A report has been submitted against a review by ${review.authorName}. Reason: ${args.reason}`,
        time: new Date().toISOString(),
        read: false,
        type: "report",
        targetReviewId: args.reviewId.toString(),
        targetPropertyId: review.propertyId,
      });
      await ctx.scheduler.runAfter(0, internal.pushSender.sendToRecipient, {
        recipientUserId: admin.userId,
        title: "🚩 New Review Report",
        message: `A review by ${review.authorName} was reported. Reason: ${cleanReason}`,
      });
    }


    return reportId;
  },
});
export const deleteReviewByAdmin = mutation({
  args: {
    reviewId: v.id("reviews"),
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in.");
    }

    const admin = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) =>
        q.eq("userId", identity.subject)
      )
      .first();

    if (!admin || admin.role !== "admin") {
      throw new Error("Admin access required.");
    }

    const review = await ctx.db.get(args.reviewId);

    if (!review) {
      throw new Error("Review not found.");
    }

    // The stay keeps its reviewId, so a removed review can't simply be posted again.
    await deleteNote(ctx, args.reviewId);
    await ctx.db.delete(args.reviewId);

    return {
      success: true,
      propertyId: review.propertyId,
    };
  },
});
export const updateReportStatusByAdmin = mutation({
  args: {
    reportId: v.id("reports"),
    status: v.union(
      v.literal("investigated"),
      v.literal("dismissed")
    ),
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in.");
    }

    const admin = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) =>
        q.eq("userId", identity.subject)
      )
      .first();

    if (!admin || admin.role !== "admin") {
      throw new Error("Admin access required.");
    }

    const report = await ctx.db.get(args.reportId);

    if (!report) {
      throw new Error("Report not found.");
    }

    await ctx.db.patch(args.reportId, {
      status: args.status,
    });

    return { success: true };
  },
});
export const deleteOwnReview = mutation({
  args: {
    reviewId: v.id("reviews"),
  },

  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      throw new Error("You must be signed in.");
    }

    const review = await ctx.db.get(args.reviewId);

    if (!review) {
      throw new Error("Review not found.");
    }

    if (!review.authorId || review.authorId !== identity.subject) {
      throw new Error("You can only delete your own review.");
    }

    await deleteNote(ctx, args.reviewId);
    await ctx.db.delete(args.reviewId);

    // Free the stay again, so they can write a new review while the 7 days last.
    if (review.requestId) {
      const requestId = ctx.db.normalizeId("requests", review.requestId);
      const request = requestId ? await ctx.db.get(requestId) : null;
      if (request && requestId && request.reviewId === String(args.reviewId)) {
        await ctx.db.patch(requestId, { reviewId: undefined });
      }
    }

    return {
      success: true,
      propertyId: review.propertyId,
    };
  },
});