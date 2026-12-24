import { query, mutation, internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { encryptMessage } from "./enquiries";

// ---------------------------------------------------------------------------
// Viewing requests (rentals) and booking requests (BnBs).
//
// A request is a record with buttons, not a chat message. Every action is
// also written to "requestEvents" (only ever added to, never changed), so
// Rentike has a history it can count on later (enquiries, reply times,
// confirmed bookings).
//
// The seeker's note and any "Other" reason go into the normal chat,
// encrypted the same way as every other message. No free text is kept here.
//
// Problems the person should read are thrown as ConvexError, because Convex
// hides the text of ordinary errors on the live site.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const KENYA_OFFSET_MS = 3 * 60 * 60 * 1000;
const ANSWER_WINDOW_MS = 48 * 60 * 60 * 1000; // time to answer before a request expires
const MAX_VIEWING_DAYS_AHEAD = 30;
const MAX_AVAILABLE_FROM_DAYS = 365;
const MAX_NOTE_LENGTH = 500;

const viewingSlot = v.union(
  v.literal("morning"),
  v.literal("afternoon"),
  v.literal("evening")
);
type Slot = "morning" | "afternoon" | "evening";
const SLOT_ORDER: Slot[] = ["morning", "afternoon", "evening"];

type RequestDoc = Doc<"requests">;
type Role = "seeker" | "lister" | "system";

// ---- Dates -----------------------------------------------------------------

/** "YYYY-MM-DD" -> day number, or null if the date is not real. */
const toDayNumber = (date: string | undefined | null): number | null => {
  if (!date) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms / DAY_MS;
};

const toDateString = (day: number): string =>
  new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Today's date in Kenya (UTC+3) as a day number. */
const kenyaToday = (): number =>
  Math.floor((Date.now() + KENYA_OFFSET_MS) / DAY_MS);

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SLOT_HOURS: Record<Slot, string> = {
  morning: "8am – 12pm",
  afternoon: "12pm – 4pm",
  evening: "4pm – 7pm",
};

/** "Thursday, 24/12/2026" (day/month/year, as used in Kenya). */
const formatDay = (day: number): string => {
  const d = new Date(day * DAY_MS);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${WEEKDAY_NAMES[d.getUTCDay()]}, ${dd}/${mm}/${d.getUTCFullYear()}`;
};

/** Chat messages show **text** in bold. Phone notifications get plain text. */
const bold = (text: string): string => `**${text}**`;
const plain = (text: string): string => text.replace(/\*\*/g, "");

const formatDate = (date: string): string => {
  const day = toDayNumber(date);
  return day === null ? date : formatDay(day);
};

const ksh = (amount: number) => `KSh ${Math.round(amount).toLocaleString("en-US")}`;

const cleanSlots = (slots: Slot[]): Slot[] =>
  SLOT_ORDER.filter((slot) => slots.includes(slot));

const slotsText = (slots: Slot[]): string => {
  const words = cleanSlots(slots);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
};

// ---- BnB calendar (same rules as BnbBookingCard on the phone) --------------

type BnbLike = {
  pricePerNight?: number;
  cleaningFee?: number;
  maxGuests?: number;
  availableFrom?: string;
  hostingDurationNights?: number;
  minNights?: number;
  maxNights?: number;
  blockedDates?: string[];
  openEnded?: boolean;
  accepting?: boolean;
};

type Schedule = {
  firstBookable: number;
  lastNight: number;
  minNights: number;
  maxNights: number;
  blocked: Set<number>;
};

const readSchedule = (bnb: BnbLike, today: number): Schedule | null => {
  const firstNight = toDayNumber(bnb.availableFrom);
  const duration = bnb.hostingDurationNights;
  if (firstNight === null || !duration || duration < 1) return null;

  const lastNight =
    bnb.openEnded === true ? Math.max(firstNight, today + 364) : firstNight + duration - 1;
  const minNights = Math.max(1, bnb.minNights ?? 1);
  const maxNights = Math.max(minNights, bnb.maxNights ?? lastNight - firstNight + 1);

  const blocked = new Set<number>();
  for (const date of bnb.blockedDates ?? []) {
    const day = toDayNumber(date);
    if (day !== null) blocked.add(day);
  }

  return {
    firstBookable: Math.max(firstNight, today),
    lastNight,
    minNights,
    maxNights,
    blocked,
  };
};

type RoomLike = BnbLike & {
  id: string;
  name: string;
  unitCount?: number;
};

/** What a guest is booking: the whole BnB, or one of its room types. */
type Bookable = {
  bnb: BnbLike;
  units: number; // identical rooms of this type (1 for a whole BnB)
  roomTypeId?: string;
  roomName?: string;
};

/**
 * The calendar and price a booking uses. Same rules as roomAsBnb() in
 * BnbRoomChooser.tsx: a room type uses its own dates and stay rules when it
 * has them, otherwise the building's.
 */
const bookableFor = (property: Doc<"properties">, roomTypeId?: string): Bookable => {
  const building = property.bnb as unknown as
    | (BnbLike & { unitTypes?: RoomLike[]; buildingAccepting?: boolean })
    | undefined;
  if (!building) throw new ConvexError("This listing is not a BnB.");

  const rooms = building.unitTypes ?? [];
  if (rooms.length === 0) return { bnb: building, units: 1 };

  if (!roomTypeId) throw new ConvexError("Please choose a room type first.");
  const room = rooms.find((r) => r.id === roomTypeId);
  if (!room) throw new ConvexError("That room type is no longer listed. Please choose another.");

  const ownDates = room.availableFrom !== undefined;
  const ownStay = room.minNights !== undefined;
  const buildingOn = building.buildingAccepting ?? building.accepting;
  return {
    bnb: {
      pricePerNight: room.pricePerNight,
      cleaningFee: room.cleaningFee,
      maxGuests: room.maxGuests,
      availableFrom: ownDates ? room.availableFrom : building.availableFrom,
      hostingDurationNights: ownDates ? room.hostingDurationNights : building.hostingDurationNights,
      openEnded: ownDates ? room.openEnded === true : building.openEnded,
      minNights: ownStay ? room.minNights : building.minNights,
      maxNights: ownStay ? room.maxNights : building.maxNights,
      blockedDates: room.blockedDates ?? [],
      accepting: buildingOn !== false && room.accepting !== false,
    },
    units: Math.max(1, room.unitCount ?? 1),
    roomTypeId: room.id,
    roomName: room.name,
  };
};

/** Nights of a stay: check-in night up to the night before check-out. */
const stayNights = (checkIn: number, checkOut: number): number[] => {
  const nights: number[] = [];
  for (let day = checkIn; day < checkOut; day++) nights.push(day);
  return nights;
};

/**
 * How many rooms of this type are taken on each night:
 * confirmed stays, and requests still waiting for an answer (they hold
 * their nights so two guests don't ask for the same room).
 */
const nightUse = async (
  ctx: QueryCtx | MutationCtx,
  propertyId: Id<"properties">,
  roomTypeId: string | undefined,
  skipRequestId?: Id<"requests">
): Promise<{ booked: Map<number, number>; held: Map<number, number> }> => {
  const booked = new Map<number, number>();
  const held = new Map<number, number>();
  const today = kenyaToday();
  for (const status of ["accepted", "pending", "suggested"] as const) {
    const rows = await ctx.db
      .query("requests")
      .withIndex("by_property_status", (q) =>
        q.eq("propertyId", propertyId).eq("status", status)
      )
      .collect();

    for (const request of rows) {
      if (request.kind !== "booking") continue;
      if (skipRequestId && request._id === skipRequestId) continue;
      if ((request.roomTypeId ?? undefined) !== roomTypeId) continue;

      // A suggested request holds the new dates the host offered.
      const checkIn = status === "suggested" ? request.suggested?.checkIn : request.checkIn;
      const checkOut = status === "suggested" ? request.suggested?.checkOut : request.checkOut;
      const from = toDayNumber(checkIn);
      const to = toDayNumber(checkOut);
      if (from === null || to === null || to <= today) continue;
      const counts = status === "accepted" ? booked : held;
      for (const night of stayNights(from, to)) counts.set(night, (counts.get(night) ?? 0) + 1);
    }
  }
  return { booked, held };
};

/**
 * A room's calendar for the host's date pickers: the bookable period and
 * every night a guest can't have (blocked by the host, fully booked, or
 * already requested by someone else).
 */
const roomCalendar = async (
  ctx: QueryCtx | MutationCtx,
  property: Doc<"properties">,
  roomTypeId: string | undefined,
  skipRequestId?: Id<"requests">
) => {
  const { bnb, units } = bookableFor(property, roomTypeId);
  const today = kenyaToday();
  const schedule = readSchedule(bnb, today);
  const unavailable = new Set<number>();
  if (!schedule) return { schedule: null, unavailable };
  for (const night of schedule.blocked) unavailable.add(night);
  const { booked, held } = await nightUse(ctx, property._id, roomTypeId, skipRequestId);
  for (const [night, count] of booked) if (count + (held.get(night) ?? 0) >= units) unavailable.add(night);
  for (const [night, count] of held) if (count + (booked.get(night) ?? 0) >= units) unavailable.add(night);
  return { schedule, unavailable };
};

/** Checks a stay and works out its price. Throws a clear message if it can't be booked. */
const checkStay = async (
  ctx: QueryCtx | MutationCtx,
  property: Doc<"properties">,
  roomTypeId: string | undefined,
  checkInDate: string,
  checkOutDate: string,
  guests: number,
  skipRequestId?: Id<"requests">
) => {
  const { bnb, units } = bookableFor(property, roomTypeId);

  const today = kenyaToday();
  const schedule = readSchedule(bnb, today);
  if (!schedule) throw new ConvexError("The host hasn't set their dates yet.");

  const checkIn = toDayNumber(checkInDate);
  const checkOut = toDayNumber(checkOutDate);
  if (checkIn === null || checkOut === null) throw new ConvexError("Please choose real dates.");

  const nights = checkOut - checkIn;
  if (nights < 1) throw new ConvexError("Check-out must be after check-in.");
  if (nights < schedule.minNights) {
    throw new ConvexError(`The minimum stay is ${schedule.minNights} nights.`);
  }
  if (nights > schedule.maxNights) {
    throw new ConvexError(`The maximum stay is ${schedule.maxNights} nights.`);
  }

  const maxGuests = Math.max(1, bnb.maxGuests ?? 1);
  if (!Number.isInteger(guests) || guests < 1 || guests > maxGuests) {
    throw new ConvexError(`This ${roomTypeId ? "room" : "BnB"} takes up to ${maxGuests} guests.`);
  }

  const { booked, held } = await nightUse(ctx, property._id, roomTypeId, skipRequestId);
  for (const night of stayNights(checkIn, checkOut)) {
    const inPeriod = night >= schedule.firstBookable && night <= schedule.lastNight;
    if (!inPeriod || schedule.blocked.has(night)) {
      throw new ConvexError("Your stay includes a night that is not available.");
    }
    const taken = (booked.get(night) ?? 0) + (held.get(night) ?? 0);
    if (taken >= units) {
      throw new ConvexError(
        (held.get(night) ?? 0) > 0
          ? "Someone else has already requested some of these nights. Try other dates."
          : "Your stay includes a night that is fully booked."
      );
    }
  }

  const pricePerNight = bnb.pricePerNight ?? 0;
  const cleaningFee = bnb.cleaningFee ?? 0;

  return {
    checkIn: toDateString(checkIn),
    checkOut: toDateString(checkOut),
    nights,
    guests,
    pricePerNight,
    cleaningFee,
    estimatedTotal: nights * pricePerNight + cleaningFee,
  };
};

/**
 * After a stay is confirmed: marks nights as booked on the host's calendar.
 * A room type with several identical rooms only closes a night once all of
 * them are booked (the confirmed stay itself must already be "accepted").
 */
const blockNights = async (
  ctx: MutationCtx,
  property: Doc<"properties">,
  roomTypeId: string | undefined,
  checkInDate: string,
  checkOutDate: string
) => {
  const bnb = property.bnb;
  if (!bnb) return;
  const from = toDayNumber(checkInDate);
  const to = toDayNumber(checkOutDate);
  if (from === null || to === null) return;

  const { units } = bookableFor(property, roomTypeId);
  const { booked } = await nightUse(ctx, property._id, roomTypeId);
  const full = (night: number) => units <= 1 || (booked.get(night) ?? 0) >= units;

  const addNights = (dates: string[] | undefined): string[] => {
    const current = (dates ?? []).slice();
    const known = new Set(current);
    for (const night of stayNights(from, to)) {
      const date = toDateString(night);
      if (full(night) && !known.has(date)) {
        current.push(date);
        known.add(date);
      }
    }
    return current.sort();
  };

  const building = bnb as unknown as { blockedDates?: string[]; unitTypes?: RoomLike[] };
  if (roomTypeId && building.unitTypes?.length) {
    const unitTypes = building.unitTypes.map((room) =>
      room.id === roomTypeId ? { ...room, blockedDates: addNights(room.blockedDates) } : room
    );
    await ctx.db.patch(property._id, { bnb: { ...bnb, unitTypes } as typeof bnb });
    return;
  }

  await ctx.db.patch(property._id, {
    bnb: { ...bnb, blockedDates: addNights(building.blockedDates) } as typeof bnb,
  });
};

/** Checks a viewing date is between today and 30 days ahead. */
const checkViewingDate = (date: string): string => {
  const day = toDayNumber(date);
  if (day === null) throw new ConvexError("Please choose a real date.");
  const today = kenyaToday();
  if (day < today) throw new ConvexError("That date has already passed.");
  if (day > today + MAX_VIEWING_DAYS_AHEAD) {
    throw new ConvexError(`Viewings can be requested up to ${MAX_VIEWING_DAYS_AHEAD} days ahead.`);
  }
  return toDateString(day);
};

const checkSlots = (slots: Slot[]): Slot[] => {
  const cleaned = cleanSlots(slots);
  if (cleaned.length === 0) throw new ConvexError("Please choose at least one time of day.");
  return cleaned;
};

// ---- People and permissions ------------------------------------------------

const requireUser = async (ctx: QueryCtx | MutationCtx) => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("You must be signed in.");
  const user = await ctx.db
    .query("users")
    .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
    .first();
  if (!user) throw new ConvexError("User profile not found.");
  return user;
};

const loadRequest = async (ctx: MutationCtx, requestId: Id<"requests">) => {
  const request = await ctx.db.get(requestId);
  if (!request) throw new ConvexError("Request not found.");
  return request;
};

const loadProperty = async (ctx: QueryCtx | MutationCtx, propertyId: Id<"properties">) => {
  const property = await ctx.db.get(propertyId);
  if (!property) throw new ConvexError("Property not found.");
  return property;
};

// ---- Chat, history and phone notifications ---------------------------------

/**
 * Adds a line to the chat between this seeker and lister about this property,
 * creating the chat if it doesn't exist yet. Returns the chat id.
 */
const postToChat = async (
  ctx: MutationCtx,
  args: {
    property: Doc<"properties">;
    seeker: Doc<"users">;
    sender: Doc<"users">;
    senderRole: "seeker" | "lister";
    text: string;
    enquiryId?: Id<"enquiries">;
  }
): Promise<Id<"enquiries">> => {
  const now = new Date().toISOString();
  const encrypted = await encryptMessage(args.text);
  const isLister = args.senderRole === "lister";

  let enquiry = args.enquiryId ? await ctx.db.get(args.enquiryId) : null;
  if (!enquiry) {
    enquiry = await ctx.db
      .query("enquiries")
      .withIndex("by_seeker", (q) => q.eq("seekerId", args.seeker.userId))
      .filter((q) => q.eq(q.field("propertyId"), String(args.property._id)))
      .first();
  }

  const message = {
    id: `msg-${Date.now()}`,
    enquiryId: "",
    senderId: args.sender.userId,
    senderName: args.sender.name,
    senderRole: args.senderRole,
    senderAvatar: args.sender.avatar,
    message: encrypted,
    createdAt: now,
  };

  if (enquiry) {
    await ctx.db.patch(enquiry._id, {
      messages: [...(enquiry.messages ?? []), { ...message, enquiryId: String(enquiry._id) }],
      status: isLister ? "Replied" : "New",
      readByLister: isLister,
      readBySeeker: !isLister,
    });
    return enquiry._id;
  }

  // A new chat is always started by the seeker (a new request).
  const newId = await ctx.db.insert("enquiries", {
    propertyId: String(args.property._id),
    propertyName: args.property.name,
    seekerId: args.seeker.userId,
    seekerName: args.seeker.name,
    seekerPhone: args.seeker.phone,
    seekerEmail: args.seeker.email,
    seekerAvatar: args.seeker.avatar,
    listerId: args.property.lister.id,
    message: encrypted,
    date: now,
    createdAt: now,
    status: "New",
    readByLister: false,
    readBySeeker: true,
    messages: [],
  });
  await ctx.db.patch(newId, { messages: [{ ...message, enquiryId: String(newId) }] });
  return newId;
};

const logEvent = async (
  ctx: MutationCtx,
  requestId: Id<"requests">,
  actorId: string,
  actorRole: Role,
  action: string,
  details?: Doc<"requestEvents">["details"]
) => {
  await ctx.db.insert("requestEvents", {
    requestId,
    at: Date.now(),
    actorId,
    actorRole,
    action,
    ...(details ? { details } : {}),
  });
};

const notify = async (
  ctx: MutationCtx,
  recipientUserId: string,
  title: string,
  message: string,
  enquiryId?: Id<"enquiries">
) => {
  await ctx.scheduler.runAfter(0, internal.pushSender.sendToRecipient, {
    recipientUserId,
    title,
    message,
    url: enquiryId ? `/?enquiryId=${encodeURIComponent(String(enquiryId))}` : "/",
  });
};

// ---- Emails ----------------------------------------------------------------
// Booking and viewing emails back up the phone notification, for people who
// haven't turned notifications on. Only the key moments are emailed:
//   host:  a new request · the guest took the new dates
//   guest: new dates from the host · confirmed (with the booking reference)
// Lines can use **bold**, like the chat. The button opens the chat.

type EmailContent = { subject: string; heading: string; lines: string[]; button: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const emailUser = async (
  ctx: MutationCtx,
  userId: string,
  content: EmailContent,
  enquiryId?: Id<"enquiries">
) => {
  const user = await ctx.db
    .query("users")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .first();
  if (!user || user.isSuspended) return;
  // Hosts can add a contact email in their profile; it wins over the sign-in email.
  const to = (user.contactEmail || user.email || "").trim();
  if (!EMAIL_PATTERN.test(to)) return;
  await ctx.scheduler.runAfter(0, internal.emails.sendActivityEmail, {
    to,
    firstName: user.name.trim().split(/\s+/)[0] || user.name,
    ...content,
    path: enquiryId ? `/?enquiryId=${encodeURIComponent(String(enquiryId))}` : "/",
  });
};

/** "Viwanda, Kcc" (empty if the listing has no area). */
const placeOf = (property: Doc<"properties">): string =>
  [property.location?.estate, property.location?.subCounty].filter(Boolean).join(", ");

/** "**Test Bnb** · Room 2 · Viwanda, Kcc" */
const listingLine = (property: Doc<"properties">, unitName?: string): string =>
  [bold(property.name), unitName, placeOf(property)].filter(Boolean).join(" · ");

/** "**Monday, 18/01/2027** to **Friday, 22/01/2027** · 4 nights" */
const stayLine = (checkIn: string, checkOut: string, nights: number): string =>
  `${bold(formatDate(checkIn))} to ${bold(formatDate(checkOut))} · ${nights} ${nights === 1 ? "night" : "nights"}`;

/** "**Thursday, 24/12/2026** · morning (8am – 12pm)" */
const viewingLine = (date: string, slot: Slot): string => `${bold(formatDate(date))} · ${slot} (${SLOT_HOURS[slot]})`;

/** The confirmation the guest or seeker keeps. */
const confirmedEmail = (
  property: Doc<"properties">,
  done: {
    kind: RequestDoc["kind"];
    unitName?: string;
    viewingDate?: string;
    slot?: Slot;
    checkIn?: string;
    checkOut?: string;
    nights?: number;
    bookingRef?: string;
  }
): EmailContent =>
  done.kind === "viewing"
    ? {
      subject: `Viewing confirmed · ${property.name}`,
      heading: "Your viewing is confirmed",
      lines: [
        listingLine(property, done.unitName),
        done.slot ? viewingLine(done.viewingDate ?? "", done.slot) : bold(formatDate(done.viewingDate ?? "")),
        "Only pay for a house you have seen in person.",
      ],
      button: "Open Rentike",
    }
    : {
      subject: `Booking confirmed · ${done.bookingRef ?? property.name}`,
      heading: "Your stay is confirmed",
      lines: [
        listingLine(property, done.unitName),
        stayLine(done.checkIn ?? "", done.checkOut ?? "", done.nights ?? 0),
        `Booking reference ${bold(done.bookingRef ?? "")}. Show it at check-in.`,
      ],
      button: "Open Rentike",
    };

// Booking references: "RNT-" + 5 characters, without 0/O and 1/I/L so they
// are easy to read out at the gate.
const REF_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newBookingRef = async (ctx: MutationCtx): Promise<string> => {
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = "";
    for (let i = 0; i < 5; i++) code += REF_LETTERS[Math.floor(Math.random() * REF_LETTERS.length)];
    const ref = `RNT-${code}`;
    const taken = await ctx.db
      .query("requests")
      .withIndex("by_booking_ref", (q) => q.eq("bookingRef", ref))
      .first();
    if (!taken) return ref;
  }
  throw new ConvexError("Please try again.");
};

/** "rnt 9e387", "9E387" or "RNT-9E387" -> "RNT-9E387" (or null if it can't be a reference). */
const normalizeRef = (input: string): string | null => {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const code = cleaned.startsWith("RNT") ? cleaned.slice(3) : cleaned;
  return /^[A-Z0-9]{5}$/.test(code) ? `RNT-${code}` : null;
};

const findOpenRequest = async (
  ctx: MutationCtx,
  seekerId: string,
  propertyId: Id<"properties">
) =>
  await ctx.db
    .query("requests")
    .withIndex("by_seeker", (q) => q.eq("seekerId", seekerId))
    .filter((q) =>
      q.and(
        q.eq(q.field("propertyId"), propertyId),
        q.or(q.eq(q.field("status"), "pending"), q.eq(q.field("status"), "suggested"))
      )
    )
    .first();

const cleanNote = (note: string | undefined): string => {
  const trimmed = (note ?? "").trim();
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new ConvexError(`Please keep your note under ${MAX_NOTE_LENGTH} characters.`);
  }
  return trimmed;
};

// ===========================================================================
// Seeker: send a request
// ===========================================================================

export const createViewing = mutation({
  args: {
    propertyId: v.id("properties"),
    viewingDate: v.string(), // "YYYY-MM-DD"
    viewingSlots: v.array(viewingSlot),
    unitTypeId: v.optional(v.id("propertyUnitTypes")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const seeker = await requireUser(ctx);
    const property = await loadProperty(ctx, args.propertyId);

    if (property.status !== "Approved") throw new ConvexError("This listing is not live.");
    if (property.bnb) throw new ConvexError("BnBs use booking requests, not viewings.");
    if (property.lister.id === seeker.userId) throw new ConvexError("You can't request a viewing of your own listing.");

    const viewingDate = checkViewingDate(args.viewingDate);
    const viewingSlots = checkSlots(args.viewingSlots);
    const note = cleanNote(args.note);

    let unitTypeName: string | undefined;
    if (args.unitTypeId) {
      const unitType = await ctx.db.get(args.unitTypeId);
      if (!unitType || unitType.propertyId !== property._id) throw new ConvexError("Invalid unit type.");
      unitTypeName = unitType.type;
    }

    if (await findOpenRequest(ctx, seeker.userId, property._id)) {
      throw new ConvexError("You already have a request waiting for this home.");
    }

    const summary =
      `📅 Viewing request on ${bold(formatDate(viewingDate))} in the ${bold(slotsText(viewingSlots))}` +
      (unitTypeName ? ` · ${unitTypeName}` : "");
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: seeker,
      senderRole: "seeker",
      text: note ? `${summary}\n\n${note}` : summary,
    });

    const now = Date.now();
    const requestId = await ctx.db.insert("requests", {
      kind: "viewing",
      propertyId: property._id,
      propertyName: property.name,
      ...(args.unitTypeId ? { unitTypeId: args.unitTypeId, unitTypeName } : {}),
      listerId: property.lister.id,
      seekerId: seeker.userId,
      seekerName: seeker.name,
      enquiryId,
      viewingDate,
      viewingSlots,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      expiresAt: now + ANSWER_WINDOW_MS,
    });

    await logEvent(ctx, requestId, seeker.userId, "seeker", "created", { viewingDate, viewingSlots });
    await notify(
      ctx,
      property.lister.id,
      `Viewing request · ${property.name}`,
      `${seeker.name} would like to view on ${formatDate(viewingDate)} in the ${slotsText(viewingSlots)}.`,
      enquiryId
    );
    await emailUser(
      ctx,
      property.lister.id,
      {
        subject: `Viewing request · ${property.name}`,
        heading: `${seeker.name} wants to view ${property.name}`,
        lines: [
          `${bold(formatDate(viewingDate))} · ${slotsText(viewingSlots)}${unitTypeName ? ` · ${unitTypeName}` : ""}`,
          "Answer within 48 hours, or the request closes.",
        ],
        button: "Answer in Rentike",
      },
      enquiryId
    );

    return { requestId, enquiryId };
  },
});

export const createBooking = mutation({
  args: {
    propertyId: v.id("properties"),
    roomTypeId: v.optional(v.string()), // BnBs with several room types
    checkIn: v.string(), // "YYYY-MM-DD"
    checkOut: v.string(),
    guests: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const seeker = await requireUser(ctx);
    const property = await loadProperty(ctx, args.propertyId);

    if (property.status !== "Approved") throw new ConvexError("This listing is not live.");
    const bookable = bookableFor(property, args.roomTypeId);
    if (bookable.bnb.accepting === false) {
      throw new ConvexError(
        bookable.roomName ? "This room isn't taking bookings right now." : "This host isn't taking bookings right now."
      );
    }
    if (property.lister.id === seeker.userId) throw new ConvexError("You can't book your own BnB.");

    const note = cleanNote(args.note);
    if (await findOpenRequest(ctx, seeker.userId, property._id)) {
      throw new ConvexError("You already have a request waiting for this BnB.");
    }

    const stay = await checkStay(ctx, property, bookable.roomTypeId, args.checkIn, args.checkOut, args.guests);

    const summary =
      `🏖️ Booking request from ${bold(formatDate(stay.checkIn))} to ${bold(formatDate(stay.checkOut))}` +
      ` · ${stay.nights} ${stay.nights === 1 ? "night" : "nights"}` +
      ` · ${stay.guests} ${stay.guests === 1 ? "guest" : "guests"}` +
      ` · ${ksh(stay.estimatedTotal)}` +
      (bookable.roomName ? ` · ${bookable.roomName}` : "");
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: seeker,
      senderRole: "seeker",
      text: note ? `${summary}\n\n${note}` : summary,
    });

    const now = Date.now();
    const requestId = await ctx.db.insert("requests", {
      kind: "booking",
      propertyId: property._id,
      propertyName: property.name,
      ...(bookable.roomTypeId ? { roomTypeId: bookable.roomTypeId, unitTypeName: bookable.roomName } : {}),
      listerId: property.lister.id,
      seekerId: seeker.userId,
      seekerName: seeker.name,
      enquiryId,
      ...stay,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      expiresAt: now + ANSWER_WINDOW_MS,
    });

    await logEvent(ctx, requestId, seeker.userId, "seeker", "created", {
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      nights: stay.nights,
      guests: stay.guests,
      estimatedTotal: stay.estimatedTotal,
    });
    await notify(
      ctx,
      property.lister.id,
      `Booking request · ${property.name}`,
      `${seeker.name}: ${formatDate(stay.checkIn)} to ${formatDate(stay.checkOut)}, ${stay.guests} ${stay.guests === 1 ? "guest" : "guests"}${bookable.roomName ? `, ${bookable.roomName}` : ""}.`,
      enquiryId
    );
    await emailUser(
      ctx,
      property.lister.id,
      {
        subject: `Booking request · ${property.name}`,
        heading: `${seeker.name} wants to book ${property.name}`,
        lines: [
          stayLine(stay.checkIn, stay.checkOut, stay.nights),
          `${stay.guests} ${stay.guests === 1 ? "guest" : "guests"} · ${ksh(stay.estimatedTotal)}${bookable.roomName ? ` · ${bookable.roomName}` : ""}`,
          "Answer within 48 hours, or the request closes.",
        ],
        button: "Answer in Rentike",
      },
      enquiryId
    );

    return { requestId, enquiryId };
  },
});

// ===========================================================================
// Lister: answer a request
// ===========================================================================

const requireLister = async (ctx: MutationCtx, request: RequestDoc) => {
  const user = await requireUser(ctx);
  if (request.listerId !== user.userId) throw new ConvexError("Only the lister can answer this request.");
  return user;
};

const requireSeeker = async (ctx: MutationCtx, request: RequestDoc) => {
  const user = await requireUser(ctx);
  if (request.seekerId !== user.userId) throw new ConvexError("Only the person who sent this request can do that.");
  return user;
};

const seekerOf = async (ctx: MutationCtx, request: RequestDoc) => {
  const seeker = await ctx.db
    .query("users")
    .withIndex("by_userId", (q) => q.eq("userId", request.seekerId))
    .first();
  if (!seeker) throw new ConvexError("The seeker's profile was not found.");
  return seeker;
};

export const accept = mutation({
  args: {
    requestId: v.id("requests"),
    slot: v.optional(viewingSlot), // viewings: the time the lister picks
  },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const lister = await requireLister(ctx, request);
    if (request.status !== "pending") throw new ConvexError("This request is no longer waiting for an answer.");

    const property = await loadProperty(ctx, request.propertyId);
    const seeker = await seekerOf(ctx, request);
    const now = Date.now();
    let chatText: string;
    let pushText: string;
    const patch: Partial<RequestDoc> = {
      status: "accepted",
      updatedAt: now,
      closedAt: now,
      firstResponseAt: request.firstResponseAt ?? now,
    };

    if (request.kind === "viewing") {
      const slots = (request.viewingSlots ?? []) as Slot[];
      const slot = (args.slot ?? (slots.length === 1 ? slots[0] : undefined)) as Slot | undefined;
      if (!slot || !slots.includes(slot)) throw new ConvexError("Please choose one of the times the seeker gave.");
      patch.confirmedSlot = slot;
      chatText = `✅ Viewing confirmed for ${bold(formatDate(request.viewingDate ?? ""))} in the ${bold(slot)} (${SLOT_HOURS[slot]}). See you then!`;
      pushText = `Your viewing of ${property.name} is confirmed for ${formatDate(request.viewingDate ?? "")} in the ${slot} (${SLOT_HOURS[slot]}).`;
    } else {
      // Make sure the nights are still free (the host may have blocked them meanwhile).
      await checkStay(ctx, property, request.roomTypeId, request.checkIn ?? "", request.checkOut ?? "", request.guests ?? 1, request._id);
      patch.bookingRef = await newBookingRef(ctx);
      chatText =
        `✅ Booking confirmed: ${bold(formatDate(request.checkIn ?? ""))} to ${bold(formatDate(request.checkOut ?? ""))}.` +
        `\nYour booking reference is ${bold(patch.bookingRef ?? "")}. Tap "Get booking confirmation" above to save it. See you then!`;
      pushText = `Your stay at ${property.name} is confirmed: ${formatDate(request.checkIn ?? "")} to ${formatDate(request.checkOut ?? "")}.`;
    }

    await ctx.db.patch(request._id, patch);
    // The stay is now "accepted", so it counts when closing full nights.
    if (request.kind === "booking") {
      await blockNights(ctx, property, request.roomTypeId, request.checkIn ?? "", request.checkOut ?? "");
    }
    await logEvent(ctx, request._id, lister.userId, "lister", "accepted", {
      ...(patch.confirmedSlot ? { confirmedSlot: patch.confirmedSlot } : {}),
    });
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: lister,
      senderRole: "lister",
      text: chatText,
      enquiryId: request.enquiryId,
    });
    await notify(ctx, request.seekerId, request.kind === "viewing" ? "Viewing confirmed" : "Booking confirmed", pushText, enquiryId);
    await emailUser(
      ctx,
      request.seekerId,
      confirmedEmail(property, {
        kind: request.kind,
        unitName: request.unitTypeName,
        viewingDate: request.viewingDate,
        slot: patch.confirmedSlot as Slot | undefined,
        checkIn: request.checkIn,
        checkOut: request.checkOut,
        nights: request.nights,
        bookingRef: patch.bookingRef,
      }),
      enquiryId
    );

    return { status: "accepted" as const, bookingRef: (patch.bookingRef ?? null) as string | null };
  },
});

export const decline = mutation({
  args: {
    requestId: v.id("requests"),
    reason: v.union(
      v.literal("taken"),
      v.literal("available_from"),
      v.literal("dates_booked"),
      v.literal("other")
    ),
    // With "available_from" (viewings), or optional with "dates_booked"
    // (BnBs: the first free night, so the guest can pick new dates).
    availableFrom: v.optional(v.string()),
    note: v.optional(v.string()), // with "other": goes into the chat
  },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const lister = await requireLister(ctx, request);
    if (request.status !== "pending") throw new ConvexError("This request is no longer waiting for an answer.");

    const allowed = request.kind === "viewing" ? ["taken", "available_from", "other"] : ["dates_booked", "other"];
    if (!allowed.includes(args.reason)) throw new ConvexError("That reason doesn't apply to this request.");

    let availableFrom: string | undefined;
    if (args.reason === "available_from") {
      const day = toDayNumber(args.availableFrom);
      const today = kenyaToday();
      if (day === null) throw new ConvexError("Please choose the date it will be ready.");
      if (day <= today) throw new ConvexError("Please choose a date after today.");
      if (day > today + MAX_AVAILABLE_FROM_DAYS) throw new ConvexError("Please choose a date within the next year.");
      availableFrom = toDateString(day);
    }
    const note = cleanNote(args.note);

    const property = await loadProperty(ctx, request.propertyId);

    if (args.reason === "dates_booked" && args.availableFrom) {
      const day = toDayNumber(args.availableFrom);
      if (day === null) throw new ConvexError("Please choose the date it's free again.");
      const { schedule, unavailable } = await roomCalendar(ctx, property, request.roomTypeId, request._id);
      if (!schedule || day < schedule.firstBookable || day > schedule.lastNight || unavailable.has(day)) {
        throw new ConvexError("That night isn't free either. Please choose a free night.");
      }
      availableFrom = toDateString(day);
    }
    const seeker = await seekerOf(ctx, request);
    const now = Date.now();

    await ctx.db.patch(request._id, {
      status: "declined",
      declineReason: args.reason,
      ...(availableFrom ? { availableFrom } : {}),
      updatedAt: now,
      closedAt: now,
      firstResponseAt: request.firstResponseAt ?? now,
    });
    await logEvent(ctx, request._id, lister.userId, "lister", "declined", {
      reason: args.reason,
      ...(availableFrom ? { availableFrom } : {}),
    });

    const when =
      request.kind === "viewing"
        ? bold(formatDate(request.viewingDate ?? ""))
        : `${bold(formatDate(request.checkIn ?? ""))} to ${bold(formatDate(request.checkOut ?? ""))}`;
    const reasonText =
      args.reason === "taken"
        ? "This home has already been taken."
        : args.reason === "available_from"
          ? `Not available on ${when}. Viewings possible from ${bold(formatDate(availableFrom ?? ""))}.`
          : args.reason === "dates_booked"
            ? availableFrom
              ? `Sorry, ${when} is already booked. Free again from ${bold(formatDate(availableFrom))}.`
              : `Sorry, ${when} is already booked.`
            : `Sorry, not available on ${when}.`;

    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: lister,
      senderRole: "lister",
      text: note ? `${reasonText}\n\n${note}` : reasonText,
      enquiryId: request.enquiryId,
    });
    await notify(ctx, request.seekerId, `Update on ${property.name}`, plain(reasonText), enquiryId);

    // For "taken", the screen asks the lister whether to mark the vacancy as filled.
    return { status: "declined" as const, askToMarkFilled: args.reason === "taken" };
  },
});

export const suggestDates = mutation({
  args: {
    requestId: v.id("requests"),
    viewingDate: v.optional(v.string()),
    viewingSlots: v.optional(v.array(viewingSlot)),
    checkIn: v.optional(v.string()),
    checkOut: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const lister = await requireLister(ctx, request);
    if (request.status !== "pending") throw new ConvexError("This request is no longer waiting for an answer.");

    const property = await loadProperty(ctx, request.propertyId);
    const seeker = await seekerOf(ctx, request);
    let suggested: NonNullable<RequestDoc["suggested"]>;
    let text: string;
    let emailLine: string;

    if (request.kind === "viewing") {
      const viewingDate = checkViewingDate(args.viewingDate ?? "");
      const viewingSlots = checkSlots((args.viewingSlots ?? []) as Slot[]);
      suggested = { viewingDate, viewingSlots };
      text = `🗓️ Can you view on ${bold(formatDate(viewingDate))} in the ${bold(slotsText(viewingSlots))} instead?`;
      emailLine = `${bold(formatDate(viewingDate))} · ${slotsText(viewingSlots)}`;
    } else {
      const stay = await checkStay(ctx, property, request.roomTypeId, args.checkIn ?? "", args.checkOut ?? "", request.guests ?? 1, request._id);
      suggested = {
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        nights: stay.nights,
        estimatedTotal: stay.estimatedTotal,
      };
      text = `🗓️ Those dates are taken. How about ${bold(formatDate(stay.checkIn))} to ${bold(formatDate(stay.checkOut))} (${stay.nights} ${stay.nights === 1 ? "night" : "nights"}, ${ksh(stay.estimatedTotal)})?`;
      emailLine = `${stayLine(stay.checkIn, stay.checkOut, stay.nights)} · ${ksh(stay.estimatedTotal)}`;
    }

    const now = Date.now();
    await ctx.db.patch(request._id, {
      status: "suggested",
      suggested,
      updatedAt: now,
      expiresAt: now + ANSWER_WINDOW_MS,
      firstResponseAt: request.firstResponseAt ?? now,
    });
    await logEvent(ctx, request._id, lister.userId, "lister", "suggested", suggested);
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: lister,
      senderRole: "lister",
      text,
      enquiryId: request.enquiryId,
    });
    await notify(ctx, request.seekerId, `New dates from ${property.name}`, plain(text), enquiryId);
    await emailUser(
      ctx,
      request.seekerId,
      {
        subject: `${request.kind === "viewing" ? "New time" : "New dates"} from ${property.name}`,
        heading: `${property.name} suggested ${request.kind === "viewing" ? "a new time" : "new dates"}`,
        lines: [emailLine, "Accept or decline in Rentike within 48 hours."],
        button: "Answer in Rentike",
      },
      enquiryId
    );

    return { status: "suggested" as const };
  },
});

// ===========================================================================
// Seeker: answer suggested dates, cancel, notify me
// ===========================================================================

export const respondToSuggestion = mutation({
  args: {
    requestId: v.id("requests"),
    accept: v.boolean(),
    slot: v.optional(viewingSlot), // if the lister offered more than one time
  },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const seeker = await requireSeeker(ctx, request);
    if (request.status !== "suggested" || !request.suggested) {
      throw new ConvexError("There are no new dates waiting for your answer.");
    }

    const property = await loadProperty(ctx, request.propertyId);
    const now = Date.now();
    const s = request.suggested;

    if (!args.accept) {
      await ctx.db.patch(request._id, {
        status: "declined",
        declineReason: "seeker_declined",
        updatedAt: now,
        closedAt: now,
      });
      await logEvent(ctx, request._id, seeker.userId, "seeker", "suggestion_declined");
      const enquiryId = await postToChat(ctx, {
        property,
        seeker,
        sender: seeker,
        senderRole: "seeker",
        text: "The suggested dates don't work for me, thank you.",
        enquiryId: request.enquiryId,
      });
      await notify(ctx, request.listerId, `${seeker.name} · ${property.name}`, "The suggested dates don't work for them.", enquiryId);
      return { status: "declined" as const, bookingRef: null as string | null };
    }

    const patch: Partial<RequestDoc> = { status: "accepted", updatedAt: now, closedAt: now };
    let text: string;

    if (request.kind === "viewing") {
      const slots = (s.viewingSlots ?? []) as Slot[];
      const slot = (args.slot ?? (slots.length === 1 ? slots[0] : undefined)) as Slot | undefined;
      if (!slot || !slots.includes(slot)) throw new ConvexError("Please choose one of the suggested times.");
      const viewingDate = checkViewingDate(s.viewingDate ?? "");
      patch.viewingDate = viewingDate;
      patch.viewingSlots = slots;
      patch.confirmedSlot = slot;
      text = `👍 Okay, see you on ${bold(formatDate(viewingDate))} in the ${bold(slot)} (${SLOT_HOURS[slot]}).`;
    } else {
      const stay = await checkStay(ctx, property, request.roomTypeId, s.checkIn ?? "", s.checkOut ?? "", request.guests ?? 1, request._id);
      Object.assign(patch, {
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        nights: stay.nights,
        pricePerNight: stay.pricePerNight,
        cleaningFee: stay.cleaningFee,
        estimatedTotal: stay.estimatedTotal,
        bookingRef: await newBookingRef(ctx),
      });
      text = `👍 Great, ${bold(formatDate(stay.checkIn))} to ${bold(formatDate(stay.checkOut))} works for me. Booking reference ${bold(patch.bookingRef ?? "")}.`;
    }

    await ctx.db.patch(request._id, patch);
    // The stay is now "accepted", so it counts when closing full nights.
    if (request.kind === "booking" && patch.checkIn && patch.checkOut) {
      await blockNights(ctx, property, request.roomTypeId, patch.checkIn, patch.checkOut);
    }
    await logEvent(ctx, request._id, seeker.userId, "seeker", "suggestion_accepted", {
      ...(patch.confirmedSlot ? { confirmedSlot: patch.confirmedSlot } : {}),
      ...(patch.checkIn ? { checkIn: patch.checkIn, checkOut: patch.checkOut } : {}),
    });
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: seeker,
      senderRole: "seeker",
      text,
      enquiryId: request.enquiryId,
    });
    await notify(ctx, request.listerId, `${seeker.name} accepted your dates`, plain(text), enquiryId);
    const done = {
      kind: request.kind,
      unitName: request.unitTypeName,
      viewingDate: patch.viewingDate,
      slot: patch.confirmedSlot as Slot | undefined,
      checkIn: patch.checkIn,
      checkOut: patch.checkOut,
      nights: patch.nights,
      bookingRef: patch.bookingRef,
    };
    // Host: the guest took the new dates, so it's confirmed.
    await emailUser(
      ctx,
      request.listerId,
      {
        subject: `${request.kind === "viewing" ? "Viewing" : "Booking"} confirmed · ${property.name}`,
        heading: `${seeker.name} accepted your ${request.kind === "viewing" ? "time" : "dates"}`,
        lines: [
          request.kind === "viewing"
            ? done.slot
              ? viewingLine(done.viewingDate ?? "", done.slot)
              : bold(formatDate(done.viewingDate ?? ""))
            : stayLine(done.checkIn ?? "", done.checkOut ?? "", done.nights ?? 0),
          ...(done.bookingRef ? [`Booking reference ${bold(done.bookingRef)}`] : []),
        ],
        button: "Open Rentike",
      },
      enquiryId
    );
    // Guest: the confirmation to keep.
    await emailUser(ctx, request.seekerId, confirmedEmail(property, done), enquiryId);

    return { status: "accepted" as const, bookingRef: (patch.bookingRef ?? null) as string | null };
  },
});

export const cancel = mutation({
  args: { requestId: v.id("requests") },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const seeker = await requireSeeker(ctx, request);
    if (request.status !== "pending" && request.status !== "suggested") {
      throw new ConvexError("Only requests still waiting for an answer can be cancelled.");
    }

    const property = await loadProperty(ctx, request.propertyId);
    const now = Date.now();
    await ctx.db.patch(request._id, { status: "cancelled", updatedAt: now, closedAt: now });
    await logEvent(ctx, request._id, seeker.userId, "seeker", "cancelled");
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: seeker,
      senderRole: "seeker",
      text: request.kind === "viewing" ? "I've cancelled my viewing request." : "I've cancelled my booking request.",
      enquiryId: request.enquiryId,
    });
    await notify(ctx, request.listerId, `${seeker.name} · ${property.name}`, "They cancelled their request.", enquiryId);
    return { status: "cancelled" as const };
  },
});

export const setNotifyWhenAvailable = mutation({
  args: { requestId: v.id("requests"), on: v.boolean() },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const seeker = await requireSeeker(ctx, request);
    if (request.status !== "declined" || request.declineReason !== "available_from" || !request.availableFrom) {
      throw new ConvexError("There is no date to be notified about.");
    }
    if (request.notifiedAt) throw new ConvexError("You have already been notified.");

    await ctx.db.patch(request._id, { notifyWhenAvailable: args.on, updatedAt: Date.now() });
    await logEvent(ctx, request._id, seeker.userId, "seeker", args.on ? "notify_on" : "notify_off");
    return { on: args.on };
  },
});

// ===========================================================================
// Lists for the inboxes
// ===========================================================================

export const listMine = query({
  args: { as: v.union(v.literal("seeker"), v.literal("lister")) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    if (args.as === "lister") {
      return await ctx.db
        .query("requests")
        .withIndex("by_lister", (q) => q.eq("listerId", identity.subject))
        .order("desc")
        .take(200);
    }
    return await ctx.db
      .query("requests")
      .withIndex("by_seeker", (q) => q.eq("seekerId", identity.subject))
      .order("desc")
      .take(200);
  },
});

/** Requests that belong to one chat, newest first (for the card above the messages). */
export const forEnquiry = query({
  args: { enquiryId: v.id("enquiries") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const enquiry = await ctx.db.get(args.enquiryId);
    if (!enquiry) return [];
    if (enquiry.listerId !== identity.subject && enquiry.seekerId !== identity.subject) return [];

    const rows = await ctx.db
      .query("requests")
      .withIndex("by_enquiry", (q) => q.eq("enquiryId", args.enquiryId))
      .collect();
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/** Nights held by booking requests still waiting, so the calendar can grey them out. No names. */
/**
 * For the host's "Suggest other dates" and "Free again from" pickers: the
 * room's bookable period and the nights that can't be offered (booked,
 * blocked, or requested by another guest). Only the two people on the
 * request can read it.
 */
export const bookingCalendar = query({
  args: { requestId: v.id("requests") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    const request = await ctx.db.get(args.requestId);
    if (!identity || !request || request.kind !== "booking") return null;
    if (identity.subject !== request.listerId && identity.subject !== request.seekerId) return null;
    const property = await ctx.db.get(request.propertyId);
    if (!property?.bnb) return null;
    try {
      const { schedule, unavailable } = await roomCalendar(ctx, property, request.roomTypeId, request._id);
      if (!schedule) return null;
      return {
        firstNight: toDateString(schedule.firstBookable),
        lastNight: toDateString(schedule.lastNight),
        minNights: schedule.minNights,
        maxNights: schedule.maxNights,
        unavailable: [...unavailable].filter((night) => night >= schedule.firstBookable).sort((a, b) => a - b).map(toDateString),
      };
    } catch {
      return null;
    }
  },
});

/**
 * Nights a guest can't pick because other guests have asked for them (or,
 * for identical rooms, because every room is booked or requested). Shown as
 * "Requested" on the booking calendar.
 */
export const heldNights = query({
  args: { propertyId: v.id("properties"), roomTypeId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const property = await ctx.db.get(args.propertyId);
    if (!property?.bnb) return [] as string[];
    let units = 1;
    try {
      units = bookableFor(property, args.roomTypeId).units;
    } catch {
      return [] as string[];
    }
    const { booked, held } = await nightUse(ctx, args.propertyId, args.roomTypeId);
    const nights: number[] = [];
    for (const [night, count] of held) {
      if (count + (booked.get(night) ?? 0) >= units) nights.push(night);
    }
    return nights.sort((a, b) => a - b).map(toDateString);
  },
});

// ===========================================================================
// Timers (see crons.ts)
// ===========================================================================

/** Every hour: requests nobody answered within 48 hours become "expired". */
export const expireStale = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let count = 0;

    for (const status of ["pending", "suggested"] as const) {
      const stale = await ctx.db
        .query("requests")
        .withIndex("by_status_expires", (q) => q.eq("status", status).lt("expiresAt", now))
        .take(100);

      for (const request of stale) {
        await ctx.db.patch(request._id, { status: "expired", updatedAt: now, closedAt: now });
        await logEvent(ctx, request._id, "system", "system", "expired", { reason: status });

        if (status === "pending") {
          await notify(
            ctx,
            request.seekerId,
            `No reply yet · ${request.propertyName}`,
            "The lister didn't answer in time. Have a look at similar listings on Rentike.",
            request.enquiryId
          );
        } else {
          await notify(
            ctx,
            request.listerId,
            `${request.seekerName} · ${request.propertyName}`,
            "They didn't answer your suggested dates in time, so the request has closed.",
            request.enquiryId
          );
        }
        count++;
      }
    }
    return { expired: count };
  },
});

/** Every morning: tell seekers who tapped "Notify me" that a home is ready for viewing. */
export const notifyAvailable = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = toDateString(kenyaToday());
    const due = await ctx.db
      .query("requests")
      .withIndex("by_available_from", (q) =>
        q.eq("declineReason", "available_from").lte("availableFrom", today)
      )
      .take(200);

    let count = 0;
    for (const request of due) {
      if (!request.notifyWhenAvailable || request.notifiedAt) continue;
      const now = Date.now();
      await ctx.db.patch(request._id, { notifiedAt: now, updatedAt: now });
      await logEvent(ctx, request._id, "system", "system", "notified", { availableFrom: request.availableFrom });
      const title = `🔔 ${request.propertyName} is ready for viewing`;
      const message = "You asked us to remind you. Viewings are open from today, so you can request one now.";
      // Pop-up on the phone...
      await notify(ctx, request.seekerId, title, message, request.enquiryId);
      // ...and a reminder in Messages > System, in case notifications are off.
      await ctx.db.insert("notifications", {
        recipientUserId: request.seekerId,
        userId: request.seekerId,
        title,
        message,
        time: new Date(now).toISOString(),
        read: false,
        type: "system",
        targetPropertyId: String(request.propertyId),
        ...(request.enquiryId ? { targetEnquiryId: String(request.enquiryId) } : {}),
      });
      count++;
    }
    return { notified: count };
  },
});

// ===========================================================================
// Bookings: details, search by reference, check-in
// ===========================================================================

const DAY_MS_LOCAL = 24 * 60 * 60 * 1000;

/** Everything the booking details sheet shows. Only the host and the guest can read it. */
export const bookingDetails = query({
  args: { requestId: v.id("requests") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    const request = await ctx.db.get(args.requestId);
    if (!identity || !request || request.kind !== "booking") return null;
    const isHost = identity.subject === request.listerId;
    if (!isHost && identity.subject !== request.seekerId) return null;

    const property = await ctx.db.get(request.propertyId);
    const bnb = property?.bnb as unknown as { checkInTime?: string; checkOutTime?: string } | undefined;
    const today = kenyaToday();
    const from = toDayNumber(request.checkIn);
    const to = toDayNumber(request.checkOut);
    // The host can mark the guest as arrived from the check-in day until check-out.
    const canCheckIn =
      isHost && request.status === "accepted" && from !== null && to !== null && today >= from && today <= to;

    return {
      requestId: String(request._id),
      viewer: isHost ? ("host" as const) : ("guest" as const),
      bookingRef: request.bookingRef ?? null,
      status: request.status,
      guestName: request.seekerName,
      hostName: property?.lister?.name ?? "",
      propertyName: request.propertyName,
      roomName: request.unitTypeName ?? null,
      checkIn: request.checkIn ?? "",
      checkOut: request.checkOut ?? "",
      checkInTime: bnb?.checkInTime ?? null,
      checkOutTime: bnb?.checkOutTime ?? null,
      nights: request.nights ?? 0,
      guests: request.guests ?? 1,
      estimatedTotal: request.estimatedTotal ?? 0,
      requestedAt: request.createdAt,
      confirmedAt: request.status === "accepted" ? request.closedAt ?? request.updatedAt : null,
      checkedInAt: request.checkedInAt ?? null,
      canCheckIn,
      checkInOpensOn: from !== null && today < from ? toDateString(from) : null,
      enquiryId: request.enquiryId ? String(request.enquiryId) : null,
    };
  },
});

/**
 * The host's search box: a booking reference ("RNT-9E387", "9e387") or part
 * of a guest's name. Only finds this host's own bookings.
 */
export const findBookings = query({
  args: { search: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    const text = args.search.trim();
    if (!identity || text.length < 2) return [];

    const row = (r: Doc<"requests">) => ({
      requestId: String(r._id),
      bookingRef: r.bookingRef ?? null,
      seekerName: r.seekerName,
      propertyName: r.propertyName,
      roomName: r.unitTypeName ?? null,
      checkIn: (r.status === "suggested" ? r.suggested?.checkIn : r.checkIn) ?? "",
      checkOut: (r.status === "suggested" ? r.suggested?.checkOut : r.checkOut) ?? "",
      nights: (r.status === "suggested" ? r.suggested?.nights : r.nights) ?? 0,
      guests: r.guests ?? 1,
      status: r.status,
      checkedInAt: r.checkedInAt ?? null,
      enquiryId: r.enquiryId ? String(r.enquiryId) : null,
    });

    const ref = normalizeRef(text);
    if (ref) {
      const byRef = await ctx.db
        .query("requests")
        .withIndex("by_booking_ref", (q) => q.eq("bookingRef", ref))
        .collect();
      const mine = byRef.filter((r) => r.listerId === identity.subject && r.kind === "booking");
      if (mine.length > 0) return mine.map(row);
    }

    // Guest name: this host's bookings from the last year, newest first.
    const since = Date.now() - 366 * DAY_MS_LOCAL;
    const needle = text.toLowerCase();
    const recent = await ctx.db
      .query("requests")
      .withIndex("by_lister", (q) => q.eq("listerId", identity.subject).gte("createdAt", since))
      .order("desc")
      .take(500);
    return recent
      .filter((r) => r.kind === "booking" && ["accepted", "pending", "suggested"].includes(r.status))
      .filter((r) => r.seekerName.toLowerCase().includes(needle) || (r.bookingRef ?? "").toLowerCase().includes(needle))
      .slice(0, 20)
      .map(row);
  },
});

/** Host: the guest has arrived (or undo, if tapped by mistake). */
export const setCheckedIn = mutation({
  args: { requestId: v.id("requests"), checkedIn: v.boolean() },
  handler: async (ctx, args) => {
    const request = await loadRequest(ctx, args.requestId);
    const host = await requireLister(ctx, request);
    if (request.kind !== "booking" || request.status !== "accepted") {
      throw new ConvexError("Only a confirmed booking can be checked in.");
    }
    const from = toDayNumber(request.checkIn);
    const to = toDayNumber(request.checkOut);
    const today = kenyaToday();
    if (from === null || to === null) throw new ConvexError("This booking has no dates.");

    if (!args.checkedIn) {
      if (!request.checkedInAt) return { checkedIn: false };
      if (today > to) throw new ConvexError("This stay has ended, so the check-in can't be undone.");
      if (request.reviewId) throw new ConvexError("The guest has already reviewed this stay, so the check-in can't be undone.");
      await ctx.db.patch(request._id, { checkedInAt: undefined, updatedAt: Date.now() });
      await logEvent(ctx, request._id, host.userId, "lister", "check_in_undone");
      return { checkedIn: false };
    }

    if (request.checkedInAt) return { checkedIn: true };
    if (today < from) throw new ConvexError(`Check-in opens on ${formatDate(request.checkIn ?? "")}.`);
    if (today > to) throw new ConvexError("This stay has already ended.");

    const now = Date.now();
    await ctx.db.patch(request._id, { checkedInAt: now, updatedAt: now });
    await logEvent(ctx, request._id, host.userId, "lister", "checked_in");

    // A friendly line in the chat, and a pop-up for the guest.
    const property = await loadProperty(ctx, request.propertyId);
    const seeker = await seekerOf(ctx, request);
    const text = `🏡 Welcome! You're checked in (${bold(request.bookingRef ?? "")}). Enjoy your stay.`;
    const enquiryId = await postToChat(ctx, {
      property,
      seeker,
      sender: host,
      senderRole: "lister",
      text,
      enquiryId: request.enquiryId,
    });
    await notify(ctx, request.seekerId, `Welcome to ${property.name}`, plain(text), enquiryId);
    return { checkedIn: true };
  },
});

// ===========================================================================
// Reviews: a nudge on check-out morning, and a check-in reminder for hosts
// ===========================================================================

const hostOf = async (ctx: MutationCtx, request: RequestDoc) => {
  const host = await ctx.db
    .query("users")
    .withIndex("by_userId", (q) => q.eq("userId", request.listerId))
    .first();
  if (!host) throw new ConvexError("The host's profile was not found.");
  return host;
};

const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

/**
 * Every morning: ask guests who check out today, and people who viewed a
 * place yesterday, how it went. Only once per stay or viewing.
 */
export const sendReviewPrompts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = kenyaToday();
    const stays = await ctx.db
      .query("requests")
      .withIndex("by_status_checkout", (q) =>
        q.eq("status", "accepted").eq("checkOut", toDateString(today))
      )
      .take(200);
    const viewings = await ctx.db
      .query("requests")
      .withIndex("by_status_viewing", (q) =>
        q.eq("status", "accepted").eq("viewingDate", toDateString(today - 1))
      )
      .take(200);

    let count = 0;
    for (const request of [...stays, ...viewings]) {
      if (request.reviewId || request.reviewPromptedAt) continue;
      const isStay = request.kind === "booking";
      // A guest the host never checked in can't review, so don't ask.
      if (isStay && !request.checkedInAt) continue;
      try {
        const now = Date.now();
        await ctx.db.patch(request._id, { reviewPromptedAt: now });
        const property = await loadProperty(ctx, request.propertyId);
        const seeker = await seekerOf(ctx, request);
        const host = await hostOf(ctx, request);
        const text = isStay
          ? "Thanks for staying! Rate your stay."
          : "Thanks for viewing! Rate the place.";
        const enquiryId = await postToChat(ctx, {
          property,
          seeker,
          sender: host,
          senderRole: "lister",
          text,
          enquiryId: request.enquiryId,
        });
        await notify(ctx, request.seekerId, `How was ${property.name}?`, "Leave a review.", enquiryId);
        await logEvent(ctx, request._id, "system", "system", "review_prompted");
        count++;
      } catch (error) {
        console.warn("Review prompt skipped for", String(request._id), error);
      }
    }
    return { prompted: count };
  },
});

/** Every evening: remind hosts whose guest was due today but isn't checked in yet. */
export const remindCheckIns = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = toDateString(kenyaToday());
    const due = await ctx.db
      .query("requests")
      .withIndex("by_status_checkin", (q) =>
        q.eq("status", "accepted").eq("checkIn", today)
      )
      .take(200);

    let count = 0;
    for (const request of due) {
      if (request.kind !== "booking" || request.checkedInAt || request.checkInRemindedAt) continue;
      const now = Date.now();
      await ctx.db.patch(request._id, { checkInRemindedAt: now });
      const title = `${firstName(request.seekerName)} arrived? Check them in.`;
      const message = `${request.propertyName}${request.bookingRef ? ` · ${request.bookingRef}` : ""}`;
      // Pop-up on the host's phone...
      await notify(ctx, request.listerId, title, message, request.enquiryId);
      // ...and in Messages > System, in case notifications are off.
      await ctx.db.insert("notifications", {
        recipientUserId: request.listerId,
        userId: request.listerId,
        title,
        message,
        time: new Date(now).toISOString(),
        read: false,
        type: "system",
        targetPropertyId: String(request.propertyId),
        ...(request.enquiryId ? { targetEnquiryId: String(request.enquiryId) } : {}),
      });
      count++;
    }
    return { reminded: count };
  },
});