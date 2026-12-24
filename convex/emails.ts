"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { Resend } from "resend";

export const notifyAdminNewProperty = internalAction({
    args: {
        propertyName: v.string(),
        propertyType: v.string(),
        monthlyRent: v.number(),
        county: v.string(),
        subCounty: v.string(),
        estate: v.string(),
    },

    handler: async (_ctx, args) => {
        const apiKey = process.env.RESEND_API_KEY;
        const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL;

        if (!apiKey) {
            throw new Error("RESEND_API_KEY is not configured");
        }

        if (!adminEmail) {
            throw new Error("ADMIN_NOTIFICATION_EMAIL is not configured");
        }

        const resend = new Resend(apiKey);

        const { error } = await resend.emails.send({
            from: "Rentike <hello@rentike.co.ke>",
            to: adminEmail,
            subject: `New property awaiting approval — ${args.propertyName}`,
            html: `
        <h2>New Property Awaiting Approval</h2>

        <p>A new property has been submitted on Rentike.</p>

        <p><strong>Property:</strong> ${args.propertyName}</p>
        <p><strong>Type:</strong> ${args.propertyType}</p>
        <p><strong>Monthly Rent:</strong> KES ${args.monthlyRent.toLocaleString()}</p>
        <p><strong>Location:</strong> ${args.estate}, ${args.subCounty}, ${args.county}</p>

        <p>Please open the Rentike Admin Dashboard to review and approve or reject the listing.</p>
      `,
        });

        if (error) {
            throw new Error(error.message);
        }

        return { success: true };
    },
});
// Welcome emails are turned off. Kept so the sign-up code that schedules it
// still works; it just doesn't send anything.
export const notifyNewUserWelcome = internalAction({
    args: {
        userId: v.string(),
        name: v.string(),
        email: v.string(),
        phone: v.string(),
        role: v.string(),
        joinedAt: v.string(),
    },

    handler: async () => {
        return { success: true, skipped: true };
    },
});

export const sendContactEmailVerificationCode = internalAction({
    args: {
        email: v.string(),
        code: v.string(),
    },

    handler: async (_ctx, args) => {
        // Same Resend account as every other Rentike email (rentike.co.ke is verified there).
        const apiKey = process.env.RESEND_API_KEY;

        if (!apiKey) {
            throw new Error("RESEND_API_KEY is not configured.");
        }

        if (!/^\d{6}$/.test(args.code)) {
            throw new Error("Invalid verification code format.");
        }

        const resend = new Resend(apiKey);

        const { error } = await resend.emails.send({
            from: "Rentike <notifications@rentike.co.ke>",
            to: args.email,
            subject: "Verify your Rentike contact email",
            text: `Your Rentike contact email verification code is ${args.code}.

This code expires in 10 minutes.

If you did not request this change, you can ignore this email.

— The Rentike Team`,
        });

        if (error) {
            throw new Error(error.message);
        }

        return { success: true };
    },
});

// ---------------------------------------------------------------------------
// Booking and viewing emails (requests.ts decides when to send them).
// Written like a normal email: short lines and a link, no design. Plain
// emails like this usually land in Gmail's Primary tab, not Promotions.
// ---------------------------------------------------------------------------

const SITE_URL = "https://rentike.co.ke";
const SAFETY_LINE = "Rentike never asks you to send money to a personal number.";

const escapeHtml = (text: string): string =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

/** **bold** (as in the chat) becomes <b>, after escaping. */
const htmlLine = (line: string): string =>
    escapeHtml(line).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

const textLine = (line: string): string => line.replace(/\*\*/g, "");

/** "Your stay is confirmed" -> "Your stay is confirmed." */
const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

type ActivityEmail = {
    firstName: string;
    heading: string;
    lines: string[];
    button: string;
};

const activityHtml = (email: ActivityEmail, link: string): string =>
    [
        `<div dir="ltr">`,
        `<p>Hi ${escapeHtml(email.firstName)},</p>`,
        `<p>${escapeHtml(sentence(email.heading))}</p>`,
        `<p>${email.lines.map(htmlLine).join("<br>")}</p>`,
        `<p><a href="${escapeHtml(link)}">${escapeHtml(email.button)}</a></p>`,
        `<p>${SAFETY_LINE}</p>`,
        `<p>Rentike<br><a href="${SITE_URL}">rentike.co.ke</a></p>`,
        `</div>`,
    ].join("\n");

const activityText = (email: ActivityEmail, link: string): string =>
    [
        `Hi ${email.firstName},`,
        "",
        sentence(email.heading),
        "",
        ...email.lines.map(textLine),
        "",
        `${email.button}: ${link}`,
        "",
        SAFETY_LINE,
        "",
        "Rentike",
        "rentike.co.ke",
    ].join("\n");

export const sendActivityEmail = internalAction({
    args: {
        to: v.string(),
        firstName: v.string(),
        subject: v.string(),
        heading: v.string(),
        lines: v.array(v.string()),
        button: v.string(),
        path: v.string(), // "/?enquiryId=..." opens that chat
    },

    handler: async (_ctx, args) => {
        const apiKey = process.env.RESEND_API_KEY;

        if (!apiKey) {
            throw new Error("RESEND_API_KEY is not configured");
        }

        const link = `${SITE_URL}${args.path.startsWith("/") ? args.path : `/${args.path}`}`;
        const resend = new Resend(apiKey);

        const { error } = await resend.emails.send({
            from: "Rentike <hello@rentike.co.ke>",
            to: args.to,
            subject: args.subject,
            html: activityHtml(args, link),
            text: activityText(args, link),
        });

        if (error) {
            throw new Error(error.message);
        }

        return { success: true };
    },
});