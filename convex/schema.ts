import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { bnbDetailsValidator } from "./validators";

const viewingSlot = v.union(
  v.literal("morning"),
  v.literal("afternoon"),
  v.literal("evening")
);

export default defineSchema({
  properties: defineTable({
    name: v.string(),
    type: v.string(),
    monthlyRent: v.number(),
    deposit: v.number(),
    serviceCharge: v.number(),
    agentFee: v.number(),
    viewingFee: v.optional(v.number()),
    waterDeposit: v.number(),
    electricityDeposit: v.optional(v.number()),
    garbageFee: v.optional(v.number()),
    otherFees: v.number(),
    location: v.object({
      county: v.string(),
      subCounty: v.string(),
      ward: v.string(),
      estate: v.string(),
      address: v.optional(v.string()),
      lat: v.number(),
      lng: v.number(),
      distanceMock: v.optional(v.number()),
    }),
    vacancies: v.number(),
    occupied: v.number(),
    underRepair: v.number(),
    amenities: v.array(v.string()),
    rating: v.number(),
    reviewCount: v.number(),
    timePosted: v.string(),
    images: v.array(v.string()),
    coverPhoto: v.optional(v.string()),
    video: v.optional(v.string()),
    videoName: v.optional(v.string()),
    videoSize: v.optional(v.number()),
    imageStorageIds: v.optional(v.array(v.id("_storage"))),
    coverPhotoStorageId: v.optional(v.id("_storage")),
    videoStorageId: v.optional(v.id("_storage")),
    description: v.string(),
    lister: v.object({
      id: v.string(),
      name: v.string(),
      type: v.string(),
      avatar: v.string(),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
      verified: v.boolean(),
    }),
    status: v.string(), // "Pending" | "Approved" | "Rejected" | "Flagged" | "Archived" | "Suspended"
    rejectionReason: v.optional(v.string()),
    featured: v.optional(v.boolean()),
    createdAt: v.string(),
    viewsCount: v.optional(v.number()),
    enquiriesCount: v.optional(v.number()),
    bnb: v.optional(bnbDetailsValidator),
  })
    .index("by_status", ["status"])
    .index("by_lister", ["lister.id"])
    .index("by_location", ["location.county", "location.subCounty"]),

  // Rental unit categories belonging to a physical property/building.
  // One property can contain multiple unit types.
  propertyUnitTypes: defineTable({
    propertyId: v.id("properties"),

    // Unit category and pricing
    type: v.string(),
    monthlyRent: v.number(),
    deposit: v.number(),
    serviceCharge: v.optional(v.number()),
    agentFee: v.optional(v.number()),
    viewingFee: v.optional(v.number()),
    waterDeposit: v.optional(v.number()),
    electricityDeposit: v.optional(v.number()),
    otherFees: v.optional(v.number()),

    // Availability for this specific unit category
    vacancies: v.number(),
    occupied: v.number(),
    underRepair: v.number(),

    // Features and media specific to this unit category
    amenities: v.optional(v.array(v.string())),
    description: v.optional(v.string()),
    images: v.optional(v.array(v.string())),
    coverPhoto: v.optional(v.string()),
    video: v.optional(v.string()),
    videoName: v.optional(v.string()),
    videoSize: v.optional(v.number()),

    // Convex Storage references
    imageStorageIds: v.optional(v.array(v.id("_storage"))),
    coverPhotoStorageId: v.optional(v.id("_storage")),
    videoStorageId: v.optional(v.id("_storage")),

    // How tenants pay for utilities
    waterBillingMethod: v.optional(v.string()),
    waterMonthlyCharge: v.optional(v.number()),
    electricityBillingMethod: v.optional(v.string()),
    electricityRate: v.optional(v.number()),

    // Record timestamps
    createdAt: v.string(),
    updatedAt: v.optional(v.string()),
  })
    .index("by_property", ["propertyId"])
    .index("by_property_type", ["propertyId", "type"]),



  // BnB booking requests and confirmed reservations
  bnbBookings: defineTable({
    propertyId: v.id("properties"),
    seekerId: v.string(),
    listerId: v.string(),

    checkIn: v.string(),
    checkOut: v.string(),
    nights: v.number(),
    guests: v.number(),

    pricePerNight: v.number(),
    cleaningFee: v.number(),
    estimatedTotal: v.number(),

    status: v.union(
      v.literal("Pending"),
      v.literal("Confirmed"),
      v.literal("Declined"),
      v.literal("Cancelled")
    ),

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_property", ["propertyId"])
    .index("by_seeker", ["seekerId"])
    .index("by_lister", ["listerId"])
    .index("by_property_status", ["propertyId", "status"]),


  // ---------------------------------------------------------------
  // Viewing requests (rentals) and booking requests (BnBs).
  // One row per request. The chat stays in "enquiries"; the note the
  // seeker types goes into that chat, so no free text is stored here.
  // ---------------------------------------------------------------
  requests: defineTable({
    kind: v.union(v.literal("viewing"), v.literal("booking")),

    propertyId: v.id("properties"),
    propertyName: v.string(),
    unitTypeId: v.optional(v.id("propertyUnitTypes")), // building with several unit types
    unitTypeName: v.optional(v.string()), // also the BnB room type's name
    roomTypeId: v.optional(v.string()), // BnB with several room types (bnb.unitTypes[].id)
    listerId: v.string(),
    seekerId: v.string(),
    seekerName: v.string(),
    enquiryId: v.optional(v.id("enquiries")), // the chat this request belongs to

    // Viewing (rentals): one date, one or more times of day
    viewingDate: v.optional(v.string()), // "YYYY-MM-DD"
    viewingSlots: v.optional(v.array(viewingSlot)),
    confirmedSlot: v.optional(viewingSlot), // the time the lister picked when accepting

    // Booking (BnBs): worked out by the server, never trusted from the phone
    checkIn: v.optional(v.string()), // "YYYY-MM-DD"
    checkOut: v.optional(v.string()),
    nights: v.optional(v.number()),
    guests: v.optional(v.number()),
    pricePerNight: v.optional(v.number()),
    cleaningFee: v.optional(v.number()),
    estimatedTotal: v.optional(v.number()),
    bookingRef: v.optional(v.string()), // e.g. "RNT-2041", set when confirmed
    checkedInAt: v.optional(v.number()), // BnB: when the host marked the guest as arrived
    reviewId: v.optional(v.string()), // the review the seeker left for this stay or viewing
    reviewPromptedAt: v.optional(v.number()), // "How was it? Leave a review." sent
    checkInRemindedAt: v.optional(v.number()), // host reminded to mark the check-in

    status: v.union(
      v.literal("pending"), // waiting for the lister
      v.literal("suggested"), // lister suggested other dates, waiting for the seeker
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("expired"), // nobody answered in time
      v.literal("cancelled") // the seeker withdrew it
    ),

    declineReason: v.optional(
      v.union(
        v.literal("taken"), // rental already taken
        v.literal("available_from"), // rental ready for viewing from a later date
        v.literal("dates_booked"), // BnB dates already booked
        v.literal("seeker_declined"), // seeker said no to suggested dates
        v.literal("other")
      )
    ),
    availableFrom: v.optional(v.string()), // "YYYY-MM-DD", with "available_from"
    notifyWhenAvailable: v.optional(v.boolean()),
    notifiedAt: v.optional(v.number()),

    // Other dates the lister suggested
    suggested: v.optional(
      v.object({
        viewingDate: v.optional(v.string()),
        viewingSlots: v.optional(v.array(viewingSlot)),
        checkIn: v.optional(v.string()),
        checkOut: v.optional(v.string()),
        nights: v.optional(v.number()),
        estimatedTotal: v.optional(v.number()),
      })
    ),

    // Times (milliseconds)
    createdAt: v.number(),
    updatedAt: v.number(),
    firstResponseAt: v.optional(v.number()), // lister's first answer (for reply time)
    closedAt: v.optional(v.number()),
    expiresAt: v.number(), // 48 hours after the last open step
  })
    .index("by_lister", ["listerId", "createdAt"])
    .index("by_seeker", ["seekerId", "createdAt"])
    .index("by_property_status", ["propertyId", "status"])
    .index("by_enquiry", ["enquiryId"])
    .index("by_status_expires", ["status", "expiresAt"])
    .index("by_available_from", ["declineReason", "availableFrom"])
    .index("by_status_checkin", ["status", "checkIn"])
    .index("by_status_checkout", ["status", "checkOut"])
    .index("by_status_viewing", ["status", "viewingDate"])
    .index("by_booking_ref", ["bookingRef"]),

  // History of every action on a request. Rows are only ever added.
  requestEvents: defineTable({
    requestId: v.id("requests"),
    at: v.number(),
    actorId: v.string(), // a user id, or "system"
    actorRole: v.union(v.literal("seeker"), v.literal("lister"), v.literal("system")),
    action: v.string(), // "created", "accepted", "declined", "suggested", "expired", ...
    details: v.optional(
      v.object({
        viewingDate: v.optional(v.string()),
        viewingSlots: v.optional(v.array(viewingSlot)),
        confirmedSlot: v.optional(viewingSlot),
        checkIn: v.optional(v.string()),
        checkOut: v.optional(v.string()),
        nights: v.optional(v.number()),
        guests: v.optional(v.number()),
        estimatedTotal: v.optional(v.number()),
        reason: v.optional(v.string()),
        availableFrom: v.optional(v.string()),
      })
    ),
  }).index("by_request", ["requestId", "at"]),

  // Call button taps, for the lister dashboard. Like views: one row per
  // person per listing per month, and the owner's own taps never count.
  callTaps: defineTable({
    propertyId: v.id("properties"),
    listerId: v.string(),
    callerId: v.string(),
    month: v.string(), // "YYYY-MM", Kenya time
    tappedAt: v.number(),
  })
    .index("by_caller_property_month", ["callerId", "propertyId", "month"])
    .index("by_lister_month", ["listerId", "month"])
    .index("by_property_month", ["propertyId", "month"]),

  users: defineTable({
    userId: v.string(),
    name: v.string(),
    email: v.string(),
    contactEmail: v.optional(v.string()),
    phone: v.string(),
    role: v.string(), // "seeker" | "lister" | "admin"
    listerSubtype: v.optional(v.string()),
    bio: v.optional(v.string()),
    joinedAt: v.string(),
    avatar: v.string(),
    savedPropertyIds: v.array(v.string()),
    isSuspended: v.optional(v.boolean()),
  })
    .index("by_userId", ["userId"])
    .index("by_phone", ["phone"]),

  contactEmailVerifications: defineTable({
    userId: v.string(),
    email: v.string(),
    codeHash: v.string(),
    expiresAt: v.number(),
    attempts: v.number(),
    createdAt: v.number(),
    lastSentAt: v.number(),
  }).index("by_userId", ["userId"]),


  enquiries: defineTable({
    propertyId: v.string(),
    propertyName: v.string(),
    seekerId: v.string(),
    seekerName: v.string(),
    seekerPhone: v.string(),
    seekerEmail: v.optional(v.string()),
    seekerAvatar: v.optional(v.string()),
    listerId: v.string(),
    message: v.string(),
    date: v.string(),
    createdAt: v.string(),
    status: v.string(), // "New" | "Replied" | "Archived"
    readByLister: v.optional(v.boolean()),
    readBySeeker: v.optional(v.boolean()),
    messages: v.optional(
      v.array(
        v.object({
          id: v.string(),
          enquiryId: v.string(),
          senderId: v.string(),
          senderName: v.string(),
          senderRole: v.string(),
          senderAvatar: v.optional(v.string()),
          message: v.string(),
          createdAt: v.string(),
        })
      )
    ),
  })
    .index("by_lister", ["listerId"])
    .index("by_seeker", ["seekerId"])
    .index("by_property", ["propertyId"]),

  reviews: defineTable({
    propertyId: v.string(),
    authorId: v.optional(v.string()),
    authorName: v.string(),
    authorAvatar: v.optional(v.string()),
    rating: v.optional(v.number()),
    date: v.string(),
    updatedAt: v.optional(v.string()),
    comment: v.optional(v.string()),
    wouldRecommend: v.optional(v.boolean()),
    reported: v.optional(v.boolean()),
    reply: v.optional(
      v.object({
        id: v.string(),
        reviewId: v.string(),
        propertyId: v.string(),
        listerId: v.string(),
        listerName: v.string(),
        listerSubtype: v.optional(v.string()),
        listerAvatar: v.optional(v.string()),
        replyText: v.string(),
        createdAt: v.string(),
        updatedAt: v.optional(v.string()),
      })
    ),
    // Set on reviews left after a real stay or viewing (older reviews have none)
    requestId: v.optional(v.string()),
    stayKind: v.optional(v.union(v.literal("stayed"), v.literal("viewed"))),
    stayDate: v.optional(v.string()), // "YYYY-MM-DD": check-in or viewing day
  })
    .index("by_property", ["propertyId"])
    .index("by_author", ["authorId"])
    .index("by_request", ["requestId"]),

  // A guest's private note to the host. Kept out of the reviews table so it
  // never goes to other people's phones with the public reviews.
  reviewNotes: defineTable({
    reviewId: v.id("reviews"),
    propertyId: v.string(),
    listerId: v.string(),
    authorId: v.string(),
    note: v.string(),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_review", ["reviewId"])
    .index("by_lister", ["listerId"]),
  propertyViews: defineTable({
    propertyId: v.id("properties"),
    listerId: v.string(),
    viewerId: v.string(),
    month: v.string(),
    viewedAt: v.string(),
  })
    .index("by_viewer_property_month", [
      "viewerId",
      "propertyId",
      "month",
    ])
    .index("by_lister_month", ["listerId", "month"])
    .index("by_property_month", ["propertyId", "month"]),
  reports: defineTable({
    type: v.string(),
    targetId: v.string(),
    targetTitle: v.string(),
    targetSubtitle: v.optional(v.string()),
    reason: v.string(),
    reporterCount: v.number(),
    status: v.string(),
    createdAt: v.string(),
    reporterUserId: v.optional(v.string()),
    reportedUserId: v.optional(v.string()),
    details: v.optional(v.string()),
    propertyId: v.optional(v.string()),
  })

    .index("by_status", ["status"])
    .index("by_target", ["targetId"])
    .index("by_reporter", ["reporterUserId"])
    .index("by_property", ["propertyId"]),

  notifications: defineTable({
    recipientUserId: v.string(),
    userId: v.optional(v.string()),
    actorUserId: v.optional(v.string()),
    title: v.string(),
    message: v.string(),
    time: v.string(),
    read: v.boolean(),
    type: v.string(),
    targetPropertyId: v.optional(v.string()),
    targetReviewId: v.optional(v.string()),
    targetEnquiryId: v.optional(v.string()),
    targetMessageId: v.optional(v.string()),

  }).index("by_recipient", ["recipientUserId"]),

  // Devices that have allowed Rentike phone notifications
  pushSubscriptions: defineTable({
    userId: v.string(),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    expirationTime: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_endpoint", ["endpoint"]),
});